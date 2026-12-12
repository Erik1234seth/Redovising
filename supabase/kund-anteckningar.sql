-- Byråns anteckningar om en kund, skrivna i kundvyn under Kundkontext (2026-12-12).
-- Bara för byrån: AI:n läser dem inte. Instruktioner till AI:n finns i
-- ai_anteckningar och skrivs i inkorgen.
--
-- person_key är panelens nyckel ("e:adress" eller "p:+46..."). Kundvyn läser
-- på alla personens nycklar, så en anteckning följer med när personer slås ihop.

create table if not exists public.kund_anteckningar (
  id uuid primary key default gen_random_uuid(),
  person_key text not null,
  text text not null,
  created_at timestamptz not null default now()
);

create index if not exists kund_anteckningar_person on public.kund_anteckningar (person_key, created_at);

alter table public.kund_anteckningar enable row level security;
