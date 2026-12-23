-- Prompten till AI-medarbetaren, när den ändrats i inkorgen (Ändra prompt vid
-- utkasten). Läses av src/lib/agent/instruktioner.ts när en körning startar.
--
-- Varje sparning blir en ny rad och den senaste per del gäller, så tidigare
-- versioner finns kvar. Saknas en del gäller texten i koden.

create table if not exists public.ai_prompt (
  id bigint generated always as identity primary key,
  del text not null check (del in ('instruktioner', 'fakta', 'lankar')),
  text text not null check (length(btrim(text)) > 0),
  created_at timestamptz not null default now()
);
create index if not exists ai_prompt_del on public.ai_prompt (del, id desc);

-- Bara servern läser och skriver. AI-medarbetaren läser kundernas mejl och ska
-- inte kunna skriva om sina egna instruktioner.
alter table public.ai_prompt enable row level security;
revoke all on public.ai_prompt from anon, authenticated;
revoke insert, update, delete on public.ai_prompt from agent_skrivare;
