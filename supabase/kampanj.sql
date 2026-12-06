-- Mejlutskicket till potentiella kunder (2026-12-06).
--
-- Ett mejl per mottagare, ett i taget i takt med inställningarna. Mejlen går
-- via Resend från erik@seth.enklabokslut.se, och svaren kommer till
-- erik+kampanj@enklabokslut.se, som synkas in som vanligt och hamnar i
-- Inkorgens mapp Kampanj. Se src/lib/kampanj.ts.

create table if not exists public.kampanj_mottagare (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  namn text,
  telefon text,
  bransch text,
  ort text,
  -- vantar → skickar → skickad. Annars studsad, anmald (skräppost), avregistrerad eller fel.
  status text not null default 'vantar'
    check (status in ('vantar', 'skickar', 'skickad', 'studsad', 'anmald', 'avregistrerad', 'fel')),
  -- Avregistreringslänken i mejlet
  token uuid not null default gen_random_uuid(),
  resend_id text,
  fel text,
  skickad_at timestamptz,
  levererad_at timestamptz,
  oppnad_at timestamptz,
  klickad_at timestamptz,
  svarat_at timestamptz,
  avregistrerad_at timestamptz,
  till_ringlistan_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists kampanj_mottagare_email on public.kampanj_mottagare (lower(email));
create unique index if not exists kampanj_mottagare_token on public.kampanj_mottagare (token);
create index if not exists kampanj_mottagare_resend on public.kampanj_mottagare (resend_id);
create index if not exists kampanj_mottagare_ko on public.kampanj_mottagare (status, created_at);

alter table public.kampanj_mottagare enable row level security;

-- En enda rad med inställningarna. Apps Script frågar varje minut, och servern
-- avgör om det är dags enligt intervallet och tidsfönstret.
create table if not exists public.kampanj_installningar (
  id int primary key default 1 check (id = 1),
  aktiv boolean not null default false,
  intervall_minuter int not null default 5 check (intervall_minuter between 1 and 120),
  start_tid time not null default '08:00',
  slut_tid time not null default '18:00',
  bara_vardagar boolean not null default true,
  amne text not null default '',
  text text not null default '',
  -- Satt när utskicket pausats av sig självt (för många studsar eller anmälningar)
  paus_orsak text,
  senast_skickad_at timestamptz,
  updated_at timestamptz not null default now()
);

insert into public.kampanj_installningar (id) values (1) on conflict (id) do nothing;

alter table public.kampanj_installningar enable row level security;

-- Vilken brevlåda ett mejl kom till: 'kampanj' när det skickades till svarsadressen
alter table public.mail_messages add column if not exists inkorg text not null default 'vanlig';
-- Frånvaromeddelanden och andra automatiska svar
alter table public.mail_messages add column if not exists autosvar boolean not null default false;

-- Erik kan ta bort en mottagare ur kön för hand (2026-12-06). Raden står kvar
-- så att den inte läses in igen, och kan läggas tillbaka i kön.
alter table public.kampanj_mottagare drop constraint if exists kampanj_mottagare_status_check;
alter table public.kampanj_mottagare add constraint kampanj_mottagare_status_check
  check (status in ('vantar', 'skickar', 'skickad', 'studsad', 'anmald', 'avregistrerad', 'fel', 'borttagen'));
alter table public.kampanj_mottagare add column if not exists borttagen_at timestamptz;
