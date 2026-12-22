-- Körd mot databasen 2026-12-22.
-- Kunden får bara ändra sina egna uppgifter i profiles, inte det som avgör
-- betalning, pris eller vems profilen är. Regeln "Users can update own profile"
-- begränsar raden men inte fälten, så kunden kunde sätta subscription_status
-- till active eller tidigare_pris till true själv.
--
-- Listan är det webbläsaren skriver i dag: Mitt konto, onboarding, välkommen,
-- ny faktura (bankgiro) och inloggning (last_login). Allt annat skriver servern
-- med service-nyckeln, som inte påverkas.
--
-- Ett nytt fält i profiles är låst för kunden tills det läggs till här.
begin;

-- Tar även bort rättigheter per fält, så filen går att köra om
revoke insert, update, delete, truncate, references, trigger on public.profiles from anon, authenticated;

grant update (
  full_name, phone, company_name, org_nr, momsnr, adress, postnummer, ort,
  bankgiro, verksamhet, start_ar, moms_period, bokforing_metod,
  har_foretagskonto, skicka_in_metod, onboarding_done, last_login
) on public.profiles to authenticated;

commit;

-- Kontroll: ska ge exakt fälten ovan.
--   select column_name from information_schema.columns
--   where table_schema = 'public' and table_name = 'profiles'
--     and has_column_privilege('authenticated', 'public.profiles', column_name, 'UPDATE');
--
-- Ångra: grant insert, update on public.profiles to authenticated;
