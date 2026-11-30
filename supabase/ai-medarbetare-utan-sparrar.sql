-- AI-medarbetaren (Derek) utan spärrar (Erik 2026-11-30: "vi har backup dag
-- på vad som var i databasen så det är lugnt"). Körs efter ai-medarbetare.sql
-- och ai-medarbetare-skriv.sql.
--
-- - agent_lasare får läsa alla tabeller, även ringlistan och tabellerna med
--   inloggningsnycklar.
-- - agent_skrivare får även radera (DELETE).
-- - agent_sql_skriv tar valfri sats (INSERT, UPDATE, DELETE m.m.), utan krav
--   på WHERE och utan gräns för hur många rader som ändras.
-- Tabeller som skapas framöver får samma rättigheter automatiskt.

grant select on all tables in schema public to agent_lasare;
alter default privileges for role postgres in schema public grant select on tables to agent_lasare;

grant select, insert, update, delete on all tables in schema public to agent_skrivare;
grant usage on all sequences in schema public to agent_skrivare;
alter default privileges for role postgres in schema public grant select, insert, update, delete on tables to agent_skrivare;
alter default privileges for role postgres in schema public grant usage on sequences to agent_skrivare;

-- Ägaren (agent_skrivare) behöver create medan funktionen byts ut
grant create on schema public to agent_skrivare;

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
    raise exception 'En sats i taget, utan semikolon.';
  end if;
  set local statement_timeout = '60s';
  execute q;
  get diagnostics n = row_count;
  return jsonb_build_object('rader', n);
end;
$$;
alter function public.agent_sql_skriv(text) owner to agent_skrivare;
revoke create on schema public from agent_skrivare;
revoke execute on function public.agent_sql_skriv(text) from public, anon, authenticated;
grant execute on function public.agent_sql_skriv(text) to service_role;
