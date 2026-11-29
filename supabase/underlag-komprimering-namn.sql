-- Underlagen görs kompakta när de kommer in (@/lib/underlag/komprimera):
-- PDF-sidor skalas till en fjärdedels A4 och stora bilder krymps. Den
-- kompakta filen ligger på file_path, som allt annat läser. Originalet, precis
-- som kunden skickade det, sparas på original_path (null när filen inte
-- ändrades). file_size är fortfarande originalets storlek: dubblettkollen för
-- mejlbilagor jämför den. komprimerad_at säger att filen prövats, även när
-- inget behövde göras.
--
-- namn: ett beskrivande namn som Flöde sätter när filen lästs, datum först
-- ("2026-08-28 McDonald's Alingsås 348 kr"). file_name är kundens filnamn och
-- står kvar — Flöde håller ihop sidor efter det.

alter table bokforing_underlag add column if not exists original_path text;
alter table bokforing_underlag add column if not exists komprimerad_at timestamptz;
alter table bokforing_underlag add column if not exists namn text;
