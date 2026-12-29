-- Körd mot databasen 2026-12-29.
-- När en månadsbetalning nekas sparas tidpunkten här. Kunden ser en notis i
-- appen och har en månad på sig innan den låses (src/lib/obetald.ts).
-- Skrivs bara av Stripe-webhooken; kunden kan läsa men inte ändra fältet,
-- eftersom det inte står i listan i las-profiles.sql.
alter table public.profiles add column if not exists obetald_sedan timestamptz;
comment on column public.profiles.obetald_sedan is 'När månadsbetalningen först nekades. Sätts och töms av Stripe-webhooken. Appen låses en månad senare.';
