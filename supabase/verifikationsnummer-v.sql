-- Flödes verifikationer (kalla 'ai') får serie V och nästa nummer i kundens
-- V-serie för året, i stället för serien "AI" utan nummer. Numret sätts här,
-- i samma transaktion som insättningen, så att två delar av en körning som
-- bokförs samtidigt aldrig får samma nummer.

create or replace function public.verifikation_nasta_nummer()
returns trigger
language plpgsql
as $$
declare
  ar int := extract(year from new.datum)::int;
begin
  -- Bara Flödes egna (de hör till en transaktion) — Plocka verif behåller dokumentets nummer
  if new.kalla = 'ai' and new.transaktion_id is not null and coalesce(new.nummer, '') = '' and new.datum is not null then
    new.serie := 'V';
    -- En kund och ett år åt gången: nästa insättning väntar tills den här är sparad
    perform pg_advisory_xact_lock(hashtext('vernr|' || new.user_id::text || '|' || ar));
    select coalesce(max(case when nummer ~ '^\d{1,9}$' then nummer::int end), 0) + 1 into new.nummer
      from public.verifikationer
     where user_id = new.user_id
       and serie = 'V'
       and nummer ~ '^\d{1,9}$'
       and datum >= make_date(ar, 1, 1) and datum < make_date(ar + 1, 1, 1);
  end if;
  return new;
end;
$$;

drop trigger if exists verifikation_nasta_nummer on public.verifikationer;
create trigger verifikation_nasta_nummer
  before insert on public.verifikationer
  for each row execute function public.verifikation_nasta_nummer();

-- De som redan finns: numreras efter kundens högsta V-nummer det året,
-- i datumordning (fakturan före betalningen samma dag).
with sist as (
  select user_id, extract(year from datum)::int ar, max(case when nummer ~ '^\d{1,9}$' then nummer::int end) n
    from public.verifikationer
   where serie = 'V' and nummer ~ '^\d{1,9}$'
   group by 1, 2
), nya as (
  select v.id,
         coalesce(s.n, 0) + row_number() over (
           partition by v.user_id, extract(year from v.datum)::int
           order by v.datum, v.created_at, v.betalning, v.id) nr
    from public.verifikationer v
    left join sist s on s.user_id = v.user_id and s.ar = extract(year from v.datum)::int
   where v.kalla = 'ai' and v.serie = 'AI' and v.transaktion_id is not null and coalesce(v.nummer, '') = '' and v.datum is not null
)
update public.verifikationer v
   set serie = 'V', nummer = nya.nr::text
  from nya
 where v.id = nya.id;
