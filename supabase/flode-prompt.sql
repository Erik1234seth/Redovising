-- Flödes två prompter kan ändras på Flöde-sidan (2026-12-23). De ligger i
-- samma tabell som AI-medarbetarens (ai-prompt.sql): varje sparning är en ny
-- rad och den senaste per del gäller. Saknas en del gäller filen i regelverk/.
alter table public.ai_prompt drop constraint ai_prompt_del_check;
alter table public.ai_prompt add constraint ai_prompt_del_check check (del in ('instruktioner', 'fakta', 'lankar', 'flode', 'kundsvar'));
