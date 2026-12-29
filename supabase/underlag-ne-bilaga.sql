-- Förra årets NE-bilaga, avläst ur PDF:en när den laddats upp i bokslutsfliken
-- (src/lib/ne/las.ts): ingående balanser, underskott och avdrag för egenavgifter.
-- Null = inte läst än, {"olasbar": true} = gick inte att läsa.

-- Körd 2026-12-29.
alter table public.bokforing_underlag add column if not exists ne_bilaga jsonb;
