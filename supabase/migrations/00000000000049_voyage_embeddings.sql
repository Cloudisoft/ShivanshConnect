-- Switch knowledge-base vectors to Voyage AI voyage-4-lite (1024 dimensions).
-- Embeddings from different models are not comparable; existing documents
-- must be uploaded again because original file bytes are not retained.
drop function if exists public.match_knowledge_chunks(public.vector, uuid, uuid, integer);
drop index if exists public.knowledge_chunks_embedding_idx;
alter table public.knowledge_chunks
  alter column embedding type public.vector(1024)
  using null::public.vector(1024);

update public.knowledge_documents
set status = 'failed',
    processed_at = null,
    error_message = 'Embedding model changed to Voyage AI. Please re-upload this document to rebuild its search vectors.'
where status = 'ready';

create index if not exists knowledge_chunks_embedding_idx
  on public.knowledge_chunks using ivfflat (embedding vector_cosine_ops) with (lists = 100);

create or replace function public.match_knowledge_chunks(
  query_embedding public.vector(1024),
  match_organization_id uuid,
  match_agent_id uuid default null,
  match_count int default 5
)
returns table (
  id uuid,
  document_id uuid,
  chunk_index int,
  content text,
  similarity float8
)
language sql
stable
as $$
  select
    kc.id,
    kc.document_id,
    kc.chunk_index,
    kc.content,
    1 - (kc.embedding <=> query_embedding) as similarity
  from public.knowledge_chunks kc
  join public.knowledge_documents kd on kd.id = kc.document_id
  join public.knowledge_bases kb on kb.id = kd.knowledge_base_id
  where kc.organization_id = match_organization_id
    and kd.organization_id = match_organization_id
    and kb.organization_id = match_organization_id
    and (match_agent_id is null or kb.agent_id = match_agent_id)
    and kc.embedding is not null
  order by kc.embedding <=> query_embedding
  limit greatest(match_count, 0);
$$;
