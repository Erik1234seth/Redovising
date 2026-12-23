-- Den snabba avläsningen när kunden skannat i mobilappen (@/lib/underlag/avlas):
-- butik, datum, belopp och moms som kunden godkänner direkt efter skanningen.
-- Flöde läser filen själv och bokför utifrån sin egen läsning.

-- Körd 2026-12-23.
alter table bokforing_underlag add column if not exists avlasning jsonb;
