-- Flöde kan ange betalkontot för en enskild betalning (t.ex. 2017 när ett
-- företagsköp betalats privat). Tomt = kundens vanliga betalkonto.
alter table public.konteringar add column if not exists motkonto text;
alter table public.test_konteringar add column if not exists motkonto text;
comment on column public.konteringar.motkonto is
  'Betalkontot (1930, 2013, 2017 eller 2890) när just den här betalningen gått en annan väg än kunden brukar betala. Null = kundens vanliga betalkonto.';
