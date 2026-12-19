-- Frågor till kunden (@/lib/kundfragor), 2026-12-19. Ersätter frågemejlen.
--
-- Efter Flöde skriver AI:n frågor med svarsalternativ om det som saknas.
-- Byrån granskar dem i Flöde och skickar; kunden svarar på
-- app.enklabokslut.se/fragor, och köpen konteras om av sig själva.
--
-- status:
--   forslag    skriven, inte skickad
--   skickad    kunden ser den och kan svara
--   besvarad   kunden har svarat (behandlad_at: köpen är omkonterade)
--   hoppad     AI:n valde att inte fråga om köpet, bakgrund säger varför
--   borttagen  byrån tog bort förslaget
--   inaktuell  köpet löstes på annat sätt innan kunden svarade
--
-- transaktion_ids och underlag_ids saknar främmande nyckel: Flöde ersätter
-- transaktionerna när en fil körs om, och frågan ska finnas kvar.

create table if not exists public.kundfragor (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'forslag'
    check (status in ('forslag', 'skickad', 'besvarad', 'hoppad', 'borttagen', 'inaktuell')),
  kalla text not null default 'flode' check (kalla in ('flode', 'betalning')),
  typ text not null default 'text' check (typ in ('val', 'text', 'datum', 'fil')),
  fraga text not null,
  forklaring text,
  -- [{ "text": "Ja, en kundmiddag", "folj": "Vilka var med?" }]
  alternativ jsonb not null default '[]'::jsonb,
  -- Svaret gäller kunden framöver, inte bara köpen i frågan
  generell boolean not null default false,
  transaktion_ids uuid[] not null default '{}',
  underlag_ids uuid[] not null default '{}',
  -- Till byrån: varför vi frågar, eller varför vi inte gör det. Visas aldrig för kunden.
  bakgrund text,
  -- { "typ": "val|text|datum|fil|vet_ej|ej_betald", "text", "datum", "filer": [underlagets id] }
  svar jsonb,
  ordning integer not null default 0,
  skickad_at timestamptz,
  besvarad_at timestamptz,
  behandlad_at timestamptz,
  behandling_fel text,
  forsok integer not null default 0,
  -- Svaret är sparat som kontext till konterings-AI:n (flodes_instruktioner)
  kontext_sparad_at timestamptz,
  -- Körningen i Flöde när svaret är en ny fil
  korning uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists kundfragor_kund on public.kundfragor (user_id, status);
create index if not exists kundfragor_att_behandla on public.kundfragor (besvarad_at)
  where status = 'besvarad' and behandlad_at is null;

-- En rad per kund: spärren mot att frågorna skrivs två gånger samtidigt, och
-- när mejlet och påminnelserna gick ut.
create table if not exists public.kundfrage_utskick (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  forbereds_at timestamptz,
  behandlas_at timestamptz,
  skickad_at timestamptz,
  till_email text,
  paminnelser integer not null default 0,
  paminnelse_at timestamptz,
  fel text
);

-- Appen läser och skriver bara genom servern (/api/fragor)
alter table public.kundfragor enable row level security;
alter table public.kundfrage_utskick enable row level security;

-- Vyn transaktion_status (AI-medarbetaren) räknar även frågorna här som
-- att kunden är tillfrågad. Definitionen läses och skrivs tillbaka ändrad.
do $$
declare d text := pg_get_viewdef('public.transaktion_status'::regclass, true);
begin
  if d not like '%kundfragor%' then
    -- security_invoker måste med: utan den kan vem som helst läsa allas rader
    execute 'create or replace view public.transaktion_status with (security_invoker = on) as ' || replace(d,
      't.fraga_utkast_id IS NOT NULL AS fragat_kunden',
      '(t.fraga_utkast_id IS NOT NULL OR EXISTS (SELECT 1 FROM kundfragor q WHERE t.id = ANY (q.transaktion_ids) AND q.status IN (''skickad'', ''besvarad''))) AS fragat_kunden');
  end if;
end $$;
