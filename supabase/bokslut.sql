-- Bokslutet och kundens svar inför det (@/lib/bokslut), 2026-12-29.
--
-- Ett bokslut per kund och räkenskapsår. Raden skapas när frågorna skickas
-- eller när byrån tar bort en fråga. Frågorna sparas inte: de räknas fram ur
-- det vi vet varje gång (src/lib/bokslut/fragor.ts).

create table if not exists public.bokslut (
  user_id uuid not null references public.profiles(id) on delete cascade,
  ar smallint not null,
  -- Frågor byrån valt att inte ställa, efter id i fragor.ts
  dolda text[] not null default '{}',
  skickad_at timestamptz,
  till_email text,
  paminnelser integer not null default 0,
  paminnelse_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (user_id, ar)
);

-- Ett svar per rad, och ett ändrat svar är en ny rad: det senaste gäller och
-- de tidigare finns kvar. `fraga` är frågan som kunden såg den.
create table if not exists public.bokslut_svar (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  ar smallint not null,
  fraga_id text not null,
  fraga text not null,
  svar jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists bokslut_svar_kund on public.bokslut_svar (user_id, ar, created_at);

-- Kunden läser och skriver bara genom servern (/api/fragor/bokslut)
alter table public.bokslut enable row level security;
alter table public.bokslut_svar enable row level security;
revoke all on public.bokslut, public.bokslut_svar from anon, authenticated;
