-- Språk på fakturan/offerten som kunden får (körd 2026-12-22)
alter table public.fakturor add column if not exists sprak text not null default 'sv' check (sprak in ('sv', 'en'));
