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

-- 2026-12-29: tabellen byggd ut till allt som krävs för bokslutet. Förra årets
-- NE-bilaga, lagerlistan och det byrån fyllt i låg förut på profiles
-- (bokslut_checklista och ne_uppgifter), utan år. Skrivs av src/lib/bokslut/rad.ts.
-- ingaende_balans, ib_kalla, underskott och aterfort_avdrag räknas fram där.
alter table public.bokslut
  add column if not exists ingaende_balans jsonb,
  add column if not exists ib_kalla text check (ib_kalla in ('ne', 'sie', 'manuell')),
  add column if not exists underskott integer,
  add column if not exists aterfort_avdrag integer,
  add column if not exists forra_ne_underlag_id uuid references public.bokforing_underlag(id) on delete set null,
  add column if not exists forra_ne_behovs_ej boolean not null default false,
  add column if not exists lager_underlag_id uuid references public.bokforing_underlag(id) on delete set null,
  add column if not exists lager_behovs_ej boolean not null default false,
  add column if not exists ne_uppgifter jsonb not null default '{}'::jsonb,
  add column if not exists raknad_at timestamptz;

create index if not exists bokslut_forra_ne on public.bokslut (forra_ne_underlag_id) where forra_ne_underlag_id is not null;
create index if not exists bokslut_lager on public.bokslut (lager_underlag_id) where lager_underlag_id is not null;

-- Uppgifterna är kopierade från profiles. När den nya koden är ute, och
-- kopian är gjord en sista gång, kan de gamla kolumnerna tas bort:
-- alter table public.profiles drop column bokslut_checklista, drop column ne_uppgifter;
