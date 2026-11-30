-- AI-medarbetaren (Claude Managed Agents). Körs en gång.
-- Kö, verktygslogg, förslag som väntar på godkännande och chattar.
-- RLS på utan policies: bara service role (appen) når tabellerna.

-- 1. Jobb i kön. Ett jobb = en körning (session) av agenten.
create table if not exists public.agent_jobb (
  id uuid primary key default gen_random_uuid(),
  typ text not null check (typ in ('mejl', 'sms', 'underlag', 'morgon', 'chatt', 'manuell')),
  person_key text,
  user_id uuid,
  refs jsonb not null default '[]'::jsonb,
  status text not null default 'vantar' check (status in ('vantar', 'kor', 'klar', 'fel')),
  session_id text,
  fel text,
  sammanfattning text,
  kostnad_usd numeric,
  created_at timestamptz not null default now(),
  startad_at timestamptz,
  klar_at timestamptz
);
create index if not exists agent_jobb_status_idx on public.agent_jobb (status, created_at);
create index if not exists agent_jobb_session_idx on public.agent_jobb (session_id);
alter table public.agent_jobb enable row level security;
comment on table public.agent_jobb is 'AI-medarbetarens kö. mejl/sms/underlag/morgon läggs av triggers, chatt av adminchatten. Max en körande session per person_key. refs = det som hänt (gmail_message_id, twilio_sid, underlag_id).';

-- 2. Varje verktygsanrop agenten gjort. event_id är unikt så att samma anrop aldrig körs två gånger.
create table if not exists public.agent_verktygsanrop (
  event_id text primary key,
  session_id text not null,
  jobb_id uuid references public.agent_jobb(id) on delete set null,
  namn text not null,
  indata jsonb,
  resultat text,
  fel boolean not null default false,
  created_at timestamptz not null default now(),
  klar_at timestamptz
);
create index if not exists agent_verktygsanrop_session_idx on public.agent_verktygsanrop (session_id, created_at);
alter table public.agent_verktygsanrop enable row level security;
comment on table public.agent_verktygsanrop is 'Logg över AI-medarbetarens verktygsanrop. event_id = sessionens agent.custom_tool_use-id.';

-- 3. Förslag som kräver godkännande i /admin/medarbetare.
create table if not exists public.agent_forslag (
  id uuid primary key default gen_random_uuid(),
  typ text not null default 'andra_underlag',
  underlag_id uuid,
  atgard text not null check (atgard in ('till_ovrigt', 'till_underlag', 'byt_fil', 'andra_ar', 'ta_bort')),
  data jsonb not null default '{}'::jsonb,
  motivering text,
  person_key text,
  person_namn text,
  session_id text,
  status text not null default 'vantar' check (status in ('vantar', 'godkand', 'avslagen', 'fel')),
  fel text,
  created_at timestamptz not null default now(),
  beslutad_at timestamptz
);
create index if not exists agent_forslag_status_idx on public.agent_forslag (status, created_at);
alter table public.agent_forslag enable row level security;
comment on table public.agent_forslag is 'AI-medarbetarens förslag om ändrade underlag. Utförs först när någon godkänner i /admin/medarbetare.';

-- 4. Chattar med agenten i adminpanelen. Meddelandena ligger i sessionen hos Anthropic.
create table if not exists public.agent_chattar (
  id uuid primary key default gen_random_uuid(),
  session_id text not null unique,
  titel text,
  created_at timestamptz not null default now(),
  senast_at timestamptz not null default now()
);
alter table public.agent_chattar enable row level security;

-- 5. Agenten får skapa ärenden och mejlutkast med kalla 'agent'.
alter table public.arenden drop constraint if exists arenden_kalla_check;
alter table public.arenden add constraint arenden_kalla_check
  check (kalla = any (array['manuell', 'mejl', 'sms', 'agent']));
alter table public.mejl_utkast drop constraint if exists mejl_utkast_kalla_check;
alter table public.mejl_utkast add constraint mejl_utkast_kalla_check
  check (kalla = any (array['ai', 'manuell', 'arende', 'egen', 'agent']));

-- 6. Läsfrågor från agenten. Körs som rollen agent_lasare, som bara får läsa,
--    och aldrig når ringlistan (personnummer) eller tabeller med inloggningsnycklar.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'agent_lasare') then
    create role agent_lasare nologin;
  end if;
end $$;
grant agent_lasare to postgres;
alter role agent_lasare bypassrls; -- tabellerna har RLS utan policies; rollen får ändå bara SELECT
-- create behövs bara medan funktionen byter ägare, och tas bort direkt efteråt (se nedan)
grant usage, create on schema public to agent_lasare;
grant select on all tables in schema public to agent_lasare;
revoke all on public.ringlista,
  public.bank_kopplingar, public.bank_oauth_states,
  public.zettle_kopplingar, public.zettle_oauth_states,
  public.shopify_butiker, public.shopify_oauth_states, public.shopify_kopplingskoder,
  public.woocommerce_butiker, public.woocommerce_states,
  public.pending_registrations
from agent_lasare;

create or replace function public.agent_sql_las(fraga text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  q text := regexp_replace(btrim(fraga), ';\s*$', '');
  res jsonb;
begin
  if q ~ ';' then
    raise exception 'Bara en fråga i taget, utan semikolon.';
  end if;
  set local statement_timeout = '10s';
  execute format('select coalesce(jsonb_agg(t), ''[]''::jsonb) from (select * from (%s) q limit 200) t', q) into res;
  return res;
end;
$$;
alter function public.agent_sql_las(text) owner to agent_lasare;
revoke create on schema public from agent_lasare;
revoke execute on function public.agent_sql_las(text) from public, anon, authenticated;
grant execute on function public.agent_sql_las(text) to service_role;
