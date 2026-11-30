-- Steg 3 i städningen 2026-11-30: tydligare namn, och Granska utan JSON.
-- Namnbytena slår igenom direkt — körs i samma veva som koden med de nya
-- namnen går ut, annars läser produktionen kolumner som inte finns.

-- ── Namnbyten (och samma i Testflödets kopior) ──
alter table public.transaktioner rename column preliminar_at to konterad_at;
alter table public.transaktioner rename column vald_kontering to byrans_kontering;
alter table public.test_transaktioner rename column preliminar_at to konterad_at;
alter table public.test_transaktioner rename column vald_kontering to byrans_kontering;
alter table public.bokforing_underlag rename column transaktioner_notering to ai_beskrivning;
alter table public.test_bokforing_underlag rename column transaktioner_notering to ai_beskrivning;
alter index if exists public.transaktioner_preliminar_at_idx rename to transaktioner_konterad_at_idx;
alter index if exists public.test_transaktioner_preliminar_at_idx rename to test_transaktioner_konterad_at_idx;

comment on column public.transaktioner.konterad_at is
  'När Flöde konterade transaktionen. Null = inte konterad.';
comment on column public.transaktioner.byrans_kontering is
  'Kontot byrån valt eller godkänt i Granska: { konto, momssats, motkonto, momsdelar, omvand, at }. Null = byrån har inte rört den.';
comment on column public.bokforing_underlag.ai_beskrivning is
  'Vad AI:n tyckte filen var när den lästes, t.ex. "Sida i Faktura 123" eller varför den inte gav några transaktioner.';

-- ── Var står transaktionen? ──
-- Räknas fram varje gång, så den kan aldrig bli inaktuell. Granska i Flöde
-- visar i_granska och vantar_pa_kund ("Väntar på information").
create or replace view public.transaktion_status
with (security_invoker = on) as
select
  t.id as transaktion_id,
  t.user_id,
  coalesce(p.email, t.customer_email) as kund_email,
  coalesce(nullif(p.company_name, ''), p.full_name) as kund_namn,
  t.underlag_id,
  coalesce(u.namn, u.file_name) as fil,
  t.datum,
  t.beskrivning,
  t.motpart,
  t.belopp,
  t.valuta,
  t.riktning,
  t.kalla,
  case
    when t.dublett_av is not null or t.dublett_orsak is not null then 'dublett'
    when v.id is not null then 'bokford'
    when t.tillrackligt->>'status' = 'saknar' and t.byrans_kontering is null then 'vantar_pa_kund'
    when k.id is not null then 'i_granska'
    else 'ej_konterad'
  end as status,
  v.serie || v.nummer as verifikation,
  v.datum as verifikation_datum,
  coalesce(t.byrans_kontering->>'konto', k.konto) as konto,
  coalesce((t.byrans_kontering->>'momssats')::numeric, k.momssats) as momssats,
  coalesce(t.byrans_kontering->>'motkonto', k.motkonto) as motkonto,
  k.omdome,
  -- Det som behöver kollas, i en mening — samma ordning som korten i Granska
  case
    when v.id is not null or t.dublett_av is not null or t.dublett_orsak is not null then null
    when t.tillrackligt->>'status' = 'saknar' then
      'Saknas: ' || (select string_agg(s->>'vad', ', ') from jsonb_array_elements(t.tillrackligt->'saknas') s)
    else coalesce(
      (select f->>'text' from jsonb_array_elements(coalesce(k.flaggor, '[]'::jsonb)) f limit 1),
      case when t.dublettkoll->>'status' = 'tveksam' then 'Kanske dubblett: ' || coalesce(t.dublettkoll->>'motivering', '') end
    )
  end as fraga,
  t.fraga_utkast_id is not null as fragat_kunden,
  t.dublett_orsak,
  t.konterad_at
from public.transaktioner t
left join public.profiles p on p.id = t.user_id
left join public.bokforing_underlag u on u.id = t.underlag_id
left join lateral (
  select k.* from public.konteringar k where k.transaktion_id = t.id order by k.created_at desc limit 1
) k on true
left join lateral (
  select v.* from public.verifikationer v where v.transaktion_id = t.id order by v.created_at desc limit 1
) v on true;

comment on view public.transaktion_status is
  'En rad per transaktion med var den står: bokford (har verifikation), i_granska (konterad, väntar på byrån), vantar_pa_kund (uppgifter saknas från kunden), dublett (bokförs inte) eller ej_konterad. Granska i Flöde = i_granska + vantar_pa_kund. fraga = det som behöver kollas.';
