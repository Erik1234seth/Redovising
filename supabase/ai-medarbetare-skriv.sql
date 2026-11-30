-- AI-medarbetaren får lägga till och ändra i databasen (Erik 2026-11-30).
-- Körs efter ai-medarbetare.sql. Rollen agent_skrivare får INSERT och UPDATE i
-- alla tabeller, aldrig DELETE. Känsliga tabeller (konteringar, verifikationer,
-- transaktioner, underlag, inlämningar, ringlistan, nycklar, agentens egna) är
-- öppna men kräver att Erik eller pappa sagt ja i chatten: koden i
-- src/lib/agent/verktyg/skriva.ts (sqlSkriv) kräver då bekraftat: true.
-- agent_sql_skriv kör en INSERT eller UPDATE åt gången och stoppar allt som
-- skulle ändra fler än 25 rader.

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'agent_skrivare') then
    create role agent_skrivare nologin;
  end if;
end $$;
grant agent_skrivare to postgres;
alter role agent_skrivare bypassrls; -- tabellerna har RLS utan policies; rättigheterna nedan avgör
grant usage, create on schema public to agent_skrivare;
grant select, insert, update on all tables in schema public to agent_skrivare;
grant usage on all sequences in schema public to agent_skrivare;

create or replace function public.agent_sql_skriv(fraga text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  q text := regexp_replace(btrim(fraga), ';\s*$', '');
  n bigint;
begin
  if q ~ ';' then
    raise exception 'Bara en sats i taget, utan semikolon.';
  end if;
  if q !~* '^(insert\s+into|update)\s' then
    raise exception 'Bara INSERT eller UPDATE. Att radera går inte.';
  end if;
  if q ~* '^update' and q !~* '\swhere\s' then
    raise exception 'En UPDATE måste ha WHERE.';
  end if;
  set local statement_timeout = '10s';
  execute q;
  get diagnostics n = row_count;
  if n > 25 then
    raise exception 'Skulle ändra % rader, max 25 åt gången. Inget ändrades.', n;
  end if;
  return jsonb_build_object('rader', n);
end;
$$;
alter function public.agent_sql_skriv(text) owner to agent_skrivare;
revoke create on schema public from agent_skrivare;
revoke execute on function public.agent_sql_skriv(text) from public, anon, authenticated;
grant execute on function public.agent_sql_skriv(text) to service_role;
-- (testflode_kopiera och increment_order_count kör som postgres men får bara anropas av service_role, så de nås inte härifrån)
