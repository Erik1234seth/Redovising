-- Regelverket som Flöde bokför efter (2026-12-22): reglerna, kontona och
-- leverantörsdatabasen. Ändras på /admin/regelverk och i Flöde, och läses av
-- regelverk/las.ts. Ersatte Excelfilerna i regelverk/.
--
-- slag 'regel':       nyckel = Regel-ID (LÖP-001), data = { kategori, villkor, regel, typ }
-- slag 'konto':       nyckel = kontonumret,        data = { namn, beskrivning, falt, ne, ps }
-- slag 'leverantor':  nyckel = ett uuid,           data = { namn, nummer, land, instruktion, regler }

create table if not exists public.regelverk (
  slag text not null check (slag in ('regel', 'konto', 'leverantor')),
  nyckel text not null,
  data jsonb not null,
  andrad_at timestamptz not null default now(),
  primary key (slag, nyckel)
);

-- Allt som ändras: texten före (null = tillagd) och efter (null = borttagen).
create table if not exists public.regelverk_historik (
  id bigint generated always as identity primary key,
  slag text not null,
  nyckel text not null,
  fore jsonb,
  efter jsonb,
  created_at timestamptz not null default now()
);
create index if not exists regelverk_historik_tid on public.regelverk_historik (created_at desc);

-- Bara servern läser och skriver
alter table public.regelverk enable row level security;
alter table public.regelverk_historik enable row level security;

create or replace function public.regelverk_logga() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    insert into regelverk_historik (slag, nyckel, fore) values (old.slag, old.nyckel, old.data);
    return old;
  end if;
  if tg_op = 'INSERT' then
    insert into regelverk_historik (slag, nyckel, efter) values (new.slag, new.nyckel, new.data);
  elsif new.data is distinct from old.data then
    insert into regelverk_historik (slag, nyckel, fore, efter) values (new.slag, new.nyckel, old.data, new.data);
  end if;
  return new;
end $$;

-- Skapas efter att tabellen fyllts första gången, så att starten inte står som ändringar.
drop trigger if exists regelverk_logga on public.regelverk;
create trigger regelverk_logga after insert or update or delete on public.regelverk
  for each row execute function public.regelverk_logga();
revoke execute on function public.regelverk_logga() from public, anon, authenticated;
