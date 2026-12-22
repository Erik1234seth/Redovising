-- Körd mot databasen 2026-12-22.
-- Stänger tabeller som gick att nå för vem som helst med den publika nyckeln
-- (den ligger öppet i hemsidans kod). Reglerna hette "Service role ..." men
-- gällde rollen public, alltså alla: leads och abonnemang gick att läsa,
-- ändra och radera utan att vara inloggad.
--
-- Webbläsaren använder ingen av tabellerna. Servern går via service-nyckeln,
-- som går förbi RLS, så inget i appen påverkas. Kräver ingen ny kod.
begin;

drop policy if exists "Service role full access" on public.contact_requests;
drop policy if exists "Service role full access" on public.subscriptions;
drop policy if exists "Allow read for service role" on public.funnel_events;

alter table public.contact_requests enable row level security;
alter table public.subscriptions    enable row level security;
alter table public.funnel_events    enable row level security;

revoke all on public.contact_requests from anon, authenticated;
revoke all on public.subscriptions    from anon, authenticated;
-- Besöksmätningen får fortfarande lägga till rader, men inget mer
revoke select, update, delete, truncate, references, trigger on public.funnel_events from anon, authenticated;

commit;

-- Ångra (öppnar hålet igen, bara om något slutar fungera):
--   grant all on public.contact_requests, public.subscriptions to anon, authenticated;
--   create policy "Service role full access" on public.contact_requests for all using (true) with check (true);
--   create policy "Service role full access" on public.subscriptions for all using (true) with check (true);
