-- Städning av databasen 2026-12-29 (Erik). Kopia av allt som togs bort finns
-- på Eriks dator i C:\Users\erijo\enklabokslut-databaskopia-2026-12-29.

-- DEL 1: kördes 2026-12-29. Ingen kod använde det här längre.
drop policy if exists order_files_all_access on storage.objects;
update storage.buckets set public = false where id = 'order-files';

drop function if exists public.testflode_kopiera(uuid);
drop function if exists public.liknande_verifikationer(text, vector, uuid, text, boolean, integer);
drop function if exists public.saknade_verifikationstexter(integer);
drop function if exists public.increment_order_count(uuid);

drop table if exists public.test_betalningskopplingar, public.test_bokforing_underlag, public.test_flodes_instruktioner,
  public.test_kontering_prov, public.test_konteringar, public.test_kundbilder, public.test_transaktioner,
  public.test_underlag_kopplingar, public.test_verifikation_rader, public.test_verifikationer;
drop table if exists public.k1_konto_andringar, public.gransvarden, public.kontoplan_ai_regler, public.kontoplan_historik,
  public.kontoplan_principer, public.kontoplan_regelmaster, public.flodesschema_texter,
  public.flodesschema_anteckningar, public.kundbilder, public.verifikationstext_vektorer;

alter table public.qr_visits drop column if exists funnel_step, drop column if exists contact_progress,
  drop column if exists submit_attempts, drop column if exists viewport_h;
alter table public.bokforing_underlag drop column if exists sidor_fraga_utkast_id;

-- DEL 2: kördes 2026-12-29, när koden som slutat använda tabellerna var ute i drift.
drop table if exists public.claude_korningar, public.contact_files, public.user_accounting_documents;
-- sie_files är kvar: där ligger en SIE-fil för 2025 som inte är inläst hos kunden.
