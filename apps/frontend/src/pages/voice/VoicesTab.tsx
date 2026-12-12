import { useRef, useState } from 'react';
import { Pause, Play, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { VOICE_PROVIDER_LABELS, type Voice, type VoiceProviderKey } from '@shivanshconnect/shared';
import { useAuth } from '../../hooks/useAuth';
import {
  useBulkDeleteVoices,
  useBulkUpdateVoices,
  voiceFilterBody,
  type VoiceSelection,
  useDeleteVoice,
  useImportVoicesById,
  usePreviewVoice,
  useSyncVoices,
  useUpdateVoice,
  useVoices,
  type VoiceFilters,
} from '../../hooks/useVoices';
import { useVoiceProviders } from '../../hooks/useVoiceProviders';
import { Alert, Badge, Button, Card, Label } from '../../components/ui';
import { ApiClientError } from '../../lib/apiClient';
import { FilterBar, FilterSearch, FilterSelect, hasActiveFilters } from '../../components/FilterBar';
import { RowCheckbox, SelectPageCheckbox, SelectionBar } from '../../components/SelectionBar';
import { useRowSelection } from '../../hooks/useRowSelection';

const API_ORIGIN = (import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:4000/api/v1').replace(/\/api\/v1\/?$/, '');

function ProviderBadge({ provider }: { provider: VoiceProviderKey }): JSX.Element {
  const hosted = provider === 'omnivoice' || provider === 'voxcpm';
  return <Badge tone={hosted ? 'warning' : 'success'}>{hosted ? 'Self-hosted' : 'Managed'}</Badge>;
}

function PlayPreviewButton({ voice }: { voice: Voice }): JSX.Element {
  const preview = usePreviewVoice();
  const [error, setError] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  async function handlePlayPause() {
    setError(null);
    const audio = audioRef.current;
    if (!audio) return;

    if (!audio.paused) {
      audio.pause();
      return;
    }

    // Resume the already-generated preview instead of requesting it again.
    if (audio.src && audio.currentTime > 0 && !audio.ended) {
      try {
        await audio.play();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not play the preview.');
      }
      return;
    }

    try {
      const result = await preview.mutateAsync({ id: voice.id });
      const url = result.url.startsWith('http') ? result.url : `${API_ORIGIN}${result.url}`;
      audio.src = url;
      audio.currentTime = 0;
      await audio.play();
    } catch (err) {
      setIsPlaying(false);
      setError(err instanceof ApiClientError || err instanceof Error ? err.message : 'Could not generate a preview.');
    }
  }

  return (
    <div>
      <Button variant="secondary" onClick={handlePlayPause} disabled={preview.isPending}>
        {preview.isPending ? <Play className="h-3.5 w-3.5" /> : isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        {preview.isPending ? 'Generating...' : isPlaying ? 'Pause' : 'Play'}
      </Button>
      <audio
        ref={audioRef}
        className="hidden"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
      />
      {error && <p className="mt-1 max-w-xs text-xs text-red-600">{error}</p>}
    </div>
  );
}

function DeleteVoiceButton({ voice }: { voice: Voice }): JSX.Element {
  const deleteVoice = useDeleteVoice();
  const [confirming, setConfirming] = useState(false);

  if (confirming) {
    return (
      <div className="flex items-center gap-1">
        <Button variant="danger" disabled={deleteVoice.isPending} onClick={() => deleteVoice.mutate(voice.id)}>
          Confirm
        </Button>
        <Button variant="ghost" onClick={() => setConfirming(false)}>
          Cancel
        </Button>
      </div>
    );
  }
  return (
    <Button variant="ghost" onClick={() => setConfirming(true)} aria-label="Delete voice">
      <Trash2 className="h-4 w-4 text-red-600" />
    </Button>
  );
}

function SyncButton({ providerKey }: { providerKey: VoiceProviderKey }): JSX.Element {
  const sync = useSyncVoices();
  const [message, setMessage] = useState<string | null>(null);

  return (
    <div className="flex items-center gap-2">
      <Button
        variant="secondary"
        disabled={sync.isPending}
        onClick={async () => {
          setMessage(null);
          try {
            const result = await sync.mutateAsync(providerKey);
            setMessage(`Synced: ${result.created} new, ${result.updated} updated.`);
          } catch (err) {
            setMessage(err instanceof ApiClientError ? err.message : 'Sync failed.');
          }
        }}
      >
        <RefreshCw className="h-3.5 w-3.5" /> Sync {VOICE_PROVIDER_LABELS[providerKey]}
      </Button>
      {message && <span className="text-xs text-ink-500">{message}</span>}
    </div>
  );
}

/** Parses lines like "dI1NUXhJknE1XUw1Jsws - christopher" (also tolerates
 * "id, name", "id: name" or just whitespace) into { provider_voice_id,
 * name } pairs - the exact shape a caller pastes an id/name list in as. */
function parseVoiceLines(text: string): { provider_voice_id: string; name: string }[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const match = line.match(/^(\S+)\s*[-,:]\s*(.+)$/);
      if (match) return { provider_voice_id: match[1], name: match[2].trim() };
      const parts = line.split(/\s+/);
      return { provider_voice_id: parts[0], name: parts.slice(1).join(' ').trim() };
    })
    .filter((v) => v.provider_voice_id && v.name);
}

function ClonedToggleButton({ voice }: { voice: Voice }): JSX.Element {
  const updateVoice = useUpdateVoice();
  return (
    <button
      type="button"
      className="whitespace-nowrap text-xs text-ink-500 hover:text-ink-900 hover:underline disabled:opacity-50"
      disabled={updateVoice.isPending}
      onClick={() => updateVoice.mutate({ id: voice.id, is_cloned: !voice.is_cloned })}
      title={voice.is_cloned ? 'Remove the Cloned tag' : 'Tag this voice as a cloned voice'}
    >
      {voice.is_cloned ? 'Unmark cloned' : 'Mark cloned'}
    </button>
  );
}

function ImportByIdModal({ providerKeys, onClose }: { providerKeys: VoiceProviderKey[]; onClose: () => void }): JSX.Element {
  const importVoices = useImportVoicesById();
  const [providerKey, setProviderKey] = useState<VoiceProviderKey>(providerKeys[0]);
  const [text, setText] = useState('');
  const [isCloned, setIsCloned] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ created: number; updated: number; failed: { provider_voice_id: string; name: string; error: string }[] } | null>(null);

  const parsed = parseVoiceLines(text);

  async function handleImport() {
    setError(null);
    setResult(null);
    try {
      const res = await importVoices.mutateAsync({ provider_key: providerKey, voices: parsed, is_cloned: isCloned || undefined });
      setResult(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Import failed.');
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/30 p-4">
      <Card className="w-full max-w-lg">
        <h2 className="text-sm font-semibold text-ink-900">Import voices by ID</h2>
        <p className="mt-1 text-xs text-ink-500">
          Paste one voice per line as <code>voice_id - name</code>. Real metadata (gender, language) is fetched
          from the provider; the name you give here is what's kept, not the provider's own name.
        </p>

        <div className="mt-3">
          <Label htmlFor="import_provider">Provider</Label>
          <select
            id="import_provider"
            className="w-full rounded-md border border-ink-300 bg-white px-3 py-2 text-sm"
            value={providerKey}
            onChange={(e) => setProviderKey(e.target.value as VoiceProviderKey)}
          >
            {providerKeys.map((k) => (
              <option key={k} value={k}>
                {VOICE_PROVIDER_LABELS[k]}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-3">
          <Label htmlFor="import_text">Voices</Label>
          <textarea
            id="import_text"
            className="w-full rounded-md border border-ink-300 bg-white px-3 py-2 font-mono text-xs"
            rows={8}
            placeholder={'dI1NUXhJknE1XUw1Jsws - christopher\nB5k6pLxsuVvKdakZjLSv - ella'}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <p className="mt-1 text-xs text-ink-500">{parsed.length} voice(s) parsed.</p>
        </div>

        <label className="mt-3 flex items-center gap-2 text-sm text-ink-700">
          <input type="checkbox" checked={isCloned} onChange={(e) => setIsCloned(e.target.checked)} />
          These are cloned voices (tag them "Cloned")
        </label>

        {error && <Alert>{error}</Alert>}
        {result && (
          <Alert variant={result.failed.length > 0 ? 'error' : 'success'}>
            {result.created} added, {result.updated} updated
            {result.failed.length > 0 && (
              <>
                , {result.failed.length} failed:
                <ul className="mt-1 list-disc pl-4">
                  {result.failed.map((f) => (
                    <li key={f.provider_voice_id}>
                      {f.name} ({f.provider_voice_id}): {f.error}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Alert>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {result ? 'Done' : 'Cancel'}
          </Button>
          <Button onClick={handleImport} disabled={importVoices.isPending || parsed.length === 0}>
            {importVoices.isPending ? 'Importing...' : `Import ${parsed.length || ''}`}
          </Button>
        </div>
      </Card>
    </div>
  );
}

export function VoicesTab(): JSX.Element {
  const { hasPermission } = useAuth();
  const canManage = hasPermission('voices.manage');
  const [filters, setFiltersState] = useState<VoiceFilters>({});
  const [page, setPage] = useState(1);
  const [confirmingBulkDelete, setConfirmingBulkDelete] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [showImportById, setShowImportById] = useState(false);

  const voicesQuery = useVoices(filters, page);
  const pagination = voicesQuery.data?.pagination;
  // A filter change starts from page 1 (the selection hook drops any
  // selection made under the previous filters).
  function setFilters(change: (f: VoiceFilters) => VoiceFilters) {
    setFiltersState(change);
    setPage(1);
  }
  const providersQuery = useVoiceProviders();
  const bulkDelete = useBulkDeleteVoices();
  const bulkUpdate = useBulkUpdateVoices();
  const voices = voicesQuery.data?.data ?? [];
  const connectedProviders = (providersQuery.data ?? []).filter((p) => p.status === 'connected');
  const selection = useRowSelection(voices.map((v) => v.id), filters);
  const selectedCount = selection.allMatching ? pagination?.total ?? 0 : selection.selected.size;
  const selectionBody = (): VoiceSelection =>
    selection.allMatching ? { filter: voiceFilterBody(filters) } : { voice_ids: Array.from(selection.selected) };

  async function handleBulkDelete() {
    setBulkError(null);
    try {
      await bulkDelete.mutateAsync(selectionBody());
      selection.clear();
      setConfirmingBulkDelete(false);
    } catch (err) {
      setBulkError(err instanceof ApiClientError ? err.message : 'Could not delete the selected voices.');
    }
  }

  async function handleBulkCloned(isCloned: boolean) {
    setBulkError(null);
    try {
      await bulkUpdate.mutateAsync({ ...selectionBody(), is_cloned: isCloned });
      selection.clear();
    } catch (err) {
      setBulkError(err instanceof ApiClientError ? err.message : 'Could not update the selected voices.');
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-500">
          Voices registered for this organization - synced from a connected provider, or created by cloning. Attach one
          to an AI agent under its Configuration tab.
        </p>
        {canManage && connectedProviders.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {connectedProviders.map((p) => (
              <SyncButton key={p.key} providerKey={p.key} />
            ))}
            <Button variant="secondary" onClick={() => setShowImportById(true)}>
              <Plus className="h-3.5 w-3.5" /> Import by ID
            </Button>
          </div>
        )}
      </div>

      {showImportById && (
        <ImportByIdModal providerKeys={connectedProviders.map((p) => p.key)} onClose={() => setShowImportById(false)} />
      )}

      {canManage && connectedProviders.length === 0 && !providersQuery.isLoading && (
        <Alert variant="info">
          No voice provider is connected yet. Go to the "Provider Connections" tab to add credentials, then sync.
        </Alert>
      )}

      <FilterBar active={hasActiveFilters(filters)} onClear={() => setFilters(() => ({}))}>
        <FilterSearch label="Search" placeholder="Voice name or ID..." value={filters.search} onChange={(v) => setFilters((f) => ({ ...f, search: v }))} />
        <FilterSelect
          label="Provider"
          allLabel="All providers"
          value={filters.provider_key}
          onChange={(v) => setFilters((f) => ({ ...f, provider_key: v as VoiceProviderKey | undefined }))}
          options={Object.entries(VOICE_PROVIDER_LABELS).map(([key, label]) => ({ value: key, label }))}
        />
        <FilterSelect
          label="Type"
          allLabel="All voices"
          value={filters.is_cloned}
          onChange={(v) => setFilters((f) => ({ ...f, is_cloned: v as VoiceFilters['is_cloned'] }))}
          options={[{ value: 'true', label: 'Cloned only' }, { value: 'false', label: 'Not cloned' }]}
        />
        <FilterSelect
          label="Gender"
          allLabel="Any gender"
          value={filters.gender}
          onChange={(v) => setFilters((f) => ({ ...f, gender: v }))}
          options={[{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }, { value: 'neutral', label: 'Neutral' }, { value: 'unknown', label: 'Unknown' }]}
        />
        <FilterSelect
          label="Status"
          allLabel="Active"
          value={filters.status}
          onChange={(v) => setFilters((f) => ({ ...f, status: v }))}
          options={[{ value: 'inactive', label: 'Hidden' }]}
        />
      </FilterBar>

      {canManage && (
        <SelectionBar selection={selection} pageCount={voices.length} total={pagination?.total ?? voices.length} noun="voices">
          <Button variant="secondary" disabled={bulkUpdate.isPending} onClick={() => handleBulkCloned(true)}>
            Mark cloned
          </Button>
          <Button variant="secondary" disabled={bulkUpdate.isPending} onClick={() => handleBulkCloned(false)}>
            Unmark cloned
          </Button>
          {confirmingBulkDelete ? (
            <>
              <span className="text-xs text-ink-600">Delete {selectedCount} voice(s)?</span>
              <Button variant="danger" disabled={bulkDelete.isPending} onClick={handleBulkDelete}>
                {bulkDelete.isPending ? 'Deleting...' : 'Confirm'}
              </Button>
              <Button variant="ghost" onClick={() => setConfirmingBulkDelete(false)}>
                Cancel
              </Button>
            </>
          ) : (
            <Button variant="danger" onClick={() => setConfirmingBulkDelete(true)}>
              <Trash2 className="h-4 w-4" /> Delete selected
            </Button>
          )}
        </SelectionBar>
      )}
      {bulkError && (
        <div className="mt-3">
          <Alert>{bulkError}</Alert>
        </div>
      )}

      {voicesQuery.isLoading && <p className="mt-6 text-sm text-ink-500">Loading voices...</p>}

      {!voicesQuery.isLoading && voices.length === 0 && (
        <Card className="mt-6 py-12 text-center text-sm text-ink-500">
          {hasActiveFilters(filters)
            ? 'No voices match these filters.'
            : "No voices registered yet. Sync a connected provider's catalog, or clone a voice, to get started."}
        </Card>
      )}

      {voices.length > 0 && (
        <div className="mt-4 overflow-x-auto rounded-lg border border-ink-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-ink-200 bg-ink-50 text-xs uppercase text-ink-500">
              <tr>
                {canManage && (
                  <th className="px-4 py-2">
                    <SelectPageCheckbox selection={selection} label="Select all voices on this page" />
                  </th>
                )}
                <th className="px-4 py-2">Provider</th>
                <th className="px-4 py-2">Voice name</th>
                <th className="px-4 py-2">Gender</th>
                <th className="px-4 py-2">Language</th>
                <th className="px-4 py-2">Accent</th>
                <th className="px-4 py-2">Voice ID</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {voices.map((voice) => (
                <tr key={voice.id}>
                  {canManage && (
                    <td className="px-4 py-3">
                      <RowCheckbox selection={selection} id={voice.id} label={`Select ${voice.name}`} />
                    </td>
                  )}
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-ink-800">{VOICE_PROVIDER_LABELS[voice.provider_key]}</span>
                      <ProviderBadge provider={voice.provider_key} />
                      {voice.is_cloned && <Badge tone="warning">Cloned</Badge>}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {voice.name}
                  </td>
                  <td className="px-4 py-3 capitalize text-ink-600">{voice.gender ?? 'unknown'}</td>
                  <td className="px-4 py-3 text-ink-600">{voice.language ?? '-'}</td>
                  <td className="px-4 py-3 text-ink-600">{voice.accent ?? '-'}</td>
                  <td className="px-4 py-3 font-mono text-xs text-ink-500">{voice.provider_voice_id.slice(0, 24)}</td>
                  <td className="px-4 py-3">
                    {voice.is_cloned && voice.clone_status && voice.clone_status !== 'ready' && voice.clone_status !== 'n/a' ? (
                      <span title={voice.clone_status === 'failed' && voice.clone_error ? voice.clone_error : undefined}>
                        <Badge tone={voice.clone_status === 'failed' ? 'danger' : 'warning'}>{voice.clone_status}</Badge>
                      </span>
                    ) : (
                      <Badge tone={voice.status === 'active' ? 'success' : 'neutral'}>{voice.status}</Badge>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <PlayPreviewButton voice={voice} />
                      {canManage && <ClonedToggleButton voice={voice} />}
                      {canManage && <DeleteVoiceButton voice={voice} />}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pagination && pagination.total_pages > 1 && (
        <div className="mt-4 flex items-center justify-between text-sm text-ink-600">
          <span>
            Page {pagination.page} of {pagination.total_pages} ({pagination.total} voices)
          </span>
          <div className="flex gap-2">
            <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </Button>
            <Button variant="secondary" disabled={page >= pagination.total_pages} onClick={() => setPage((p) => p + 1)}>
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
