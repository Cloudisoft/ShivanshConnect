import {
  type EmbedTextOptions,
  type EmbedTextResult,
  LlmNotConfiguredError,
  LlmProviderError,
} from './types.js';

const VOYAGE_API_URL = 'https://api.voyageai.com/v1/embeddings';
const DEFAULT_MODEL = process.env.VOYAGE_EMBEDDING_MODEL?.trim() || 'voyage-4-lite';
const DEFAULT_DIMENSIONS = 1024;

/** Voyage AI RAG embeddings, independent of the configured chat-completion LLM. */
export class VoyageEmbeddingProvider {
  readonly name = 'voyage';
  private readonly apiKey: string | undefined;

  constructor(apiKey: string | undefined = process.env.VOYAGE_API_KEY) {
    this.apiKey = apiKey?.trim() || undefined;
  }

  get isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async embedText(texts: string[], options: EmbedTextOptions = {}): Promise<EmbedTextResult> {
    if (!this.apiKey) {
      throw new LlmNotConfiguredError(
        'VOYAGE_API_KEY is not configured in the backend environment. Add it to enable knowledge-base embeddings.',
      );
    }
    const model = options.model ?? DEFAULT_MODEL;
    if (texts.length === 0) return { embeddings: [], model, dimensions: DEFAULT_DIMENSIONS };

    let response: Response;
    try {
      response = await fetch(VOYAGE_API_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          input: texts,
          input_type: options.inputType ?? 'document',
          output_dimension: DEFAULT_DIMENSIONS,
          output_dtype: 'float',
        }),
      });
    } catch (err) {
      throw new LlmProviderError('Failed to reach the Voyage AI embeddings API.', err);
    }

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new LlmProviderError(`Voyage AI embeddings request failed (${response.status}): ${body.slice(0, 500)}`);
    }

    const json = (await response.json()) as {
      data?: { embedding: number[]; index: number }[];
      model?: string;
    };
    if (!Array.isArray(json.data) || json.data.length !== texts.length) {
      throw new LlmProviderError('Voyage AI returned an invalid embeddings response.');
    }
    const sorted = [...json.data].sort((a, b) => a.index - b.index);
    const embeddings = sorted.map((item) => item.embedding);
    if (embeddings.some((vector) => !Array.isArray(vector) || vector.length !== DEFAULT_DIMENSIONS)) {
      throw new LlmProviderError(`Voyage AI returned embeddings with an unexpected dimension; expected ${DEFAULT_DIMENSIONS}.`);
    }
    return { embeddings, model: json.model ?? model, dimensions: DEFAULT_DIMENSIONS };
  }
}
