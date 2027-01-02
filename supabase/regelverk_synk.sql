-- Ett tidsbegränsat lås för hela arket, även vid dubbla cron-anrop.
create table public.regelverk_synk (
  id boolean primary key default true check (id),
  last_till timestamptz not null default '-infinity',
  klar_at timestamptz,
  fel text
);
alter table public.regelverk_synk enable row level security;
revoke all on public.regelverk_synk from public, anon, authenticated;
grant select, update on public.regelverk_synk to service_role;
insert into public.regelverk_synk default values;
