-- Städning 2026-11-30: kolumner och tabeller som inget längre skriver eller läser.
-- Körs EFTER att koden som slutat använda dem är pushad — produktionen läser
-- annars fortfarande några av dem.

-- Stegen före Flöde (Komplettera, Dublettcheck, Tillräckligt?, underlagskontrollen
-- via mejl). Flöde sparar dublettkoll och tillrackligt per transaktion i stället.
alter table public.bokforing_underlag
  drop column if exists kompletterad_at,
  drop column if exists komplettering_fel,
  drop column if exists dublettkollad_at,
  drop column if exists dublettkoll_fel,
  drop column if exists tillrackligt_at,
  drop column if exists tillrackligt_fel,
  drop column if exists kontroll_status,
  drop column if exists kontroll_saknas,
  drop column if exists kontroll_at,
  drop column if exists status; -- alltid "inkommet", ingen satte något annat

alter table public.transaktioner
  drop column if exists komplettering,
  drop column if exists kompletterad_at;

-- Testflödets kopior har samma kolumner
alter table public.test_bokforing_underlag
  drop column if exists kompletterad_at,
  drop column if exists komplettering_fel,
  drop column if exists dublettkollad_at,
  drop column if exists dublettkoll_fel,
  drop column if exists tillrackligt_at,
  drop column if exists tillrackligt_fel,
  drop column if exists kontroll_status,
  drop column if exists kontroll_saknas,
  drop column if exists kontroll_at,
  drop column if exists status;

alter table public.test_transaktioner
  drop column if exists komplettering,
  drop column if exists kompletterad_at;

-- Det gamla beställningsflödet (orders 0 rader, senaste fil 2026-03-04).
-- Filerna i lagringen ligger kvar; bara tabellerna tas bort.
drop view if exists public.order_files_view;
drop view if exists public.transaction_summary_view;
alter table public.user_accounting_documents drop column if exists order_id;
drop table if exists public.files;
drop table if exists public.parsed_transactions;
drop table if exists public.manual_transactions;
drop table if exists public.orders;
drop function if exists public.update_parsed_transactions_updated_at();

-- AI-testets kunskapsbank, används inte i koden
drop function if exists public.match_ai_test_knowledge;
drop table if exists public.ai_test_knowledge_chunks;
