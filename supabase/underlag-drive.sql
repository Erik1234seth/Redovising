-- Filer som hämtats från Google Drive-länkar i kundens mejl
-- (apps-script/drive-lankar.gs). Drive-filens id gör att samma fil bara sparas
-- en gång per kund, även när mappen länkas igen. Kört 2026-12-23.

alter table public.bokforing_underlag add column if not exists drive_fil_id text;
create unique index if not exists bokforing_underlag_drive_dedupe
  on public.bokforing_underlag (user_id, drive_fil_id) where drive_fil_id is not null;
