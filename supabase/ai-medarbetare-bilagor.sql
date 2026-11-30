-- Filer som bifogas i chatten med AI-medarbetaren (/api/admin/agent/fil).
-- OpenAIs Agents API tar bara text och bilder, så filen sparas här som text
-- och bilder (data-URL:er) tills meddelandet skickas.
create table if not exists agent_bilagor (
  id uuid primary key default gen_random_uuid(),
  namn text not null,
  typ text not null check (typ in ('bild', 'dokument')),
  text text,
  bilder jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

alter table agent_bilagor enable row level security;
