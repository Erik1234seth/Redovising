# Apps Script

Filerna ligger i **samma** Apps Script-projekt på script.google.com, inloggat som
erik@enklabokslut.se. Projektet äger både Gmail-inkorgen och utskicken.

| Fil | Riktning | Vad den gör |
| --- | --- | --- |
| `check-inbox.gs` | Gmail → oss | Tidsstyrd trigger läser kundens mejl från senaste två dygnen som servern inte har som behandlade (`/api/inmail/behandlade`, tabellen `inmail_behandlade`), lästa som olästa, och postar till `/api/inmail` respektive `/api/inmail/reply`. Sedan 2026-10-10 blir AI-svaret ett utkast i adminpanelens inkorg, inte i Gmail. Utlösaren ställs in för hand under Utlösare (rekommenderat: var 5:e minut). Äger `doGet`. |
| `send-mail.gs` | oss → Gmail | Webbapp som tar emot `doPost`: välkomstmejlet till nya leads, och svar (`action: reply`) och nya mejl (`action: compose`) från inkorgen i adminpanelen, med bilagor som scriptet hämtar via korta länkar till lagringen (`mejlbilagor/`). Äger `doPost`. |
| `save-attachments.gs` | Gmail → oss | Anropas från `checkInbox` innan mail-AI:n. Laddar upp varje bilaga direkt till lagringen (via `/api/inmail/underlag`) och sparar den som underlag på avsändarens adress. Alla filtyper, ingen tolkning. Sedan 2026-12-13 även bilder kunden klistrat in i mejltexten (`getPastedImages`): bara de i kundens egen text, inte i citat eller signatur, över 10 kB och inte redan sedda i tråden. `sparaInklistradeBilderBakat()` hämtar dem ur äldre mejl (kör tills den säger KLART). Varken `doGet` eller `doPost`. |
| `drive-lankar.gs` | Drive → oss | Anropas från `checkInbox` efter bilagorna. Länkar kunden till en mapp eller fil på Google Drive hämtas filerna, även i undermappar, och sparas som underlag. Google-dokument blir PDF och kalkylark Excel. Bara kunder med konto, och samma Drive-fil sparas en gång. Går länken inte att öppna på tre försök får AI:n veta att den ska be kunden ändra delningen. Kör `testaDrive()` direkt efter inklistring och godkänn behörigheten till Drive, annars står alla utlösare stilla. Varken `doGet` eller `doPost`. |
| `sync-mail.gs` | Gmail → oss | Tidsstyrd trigger varje timme speglar alla konversationer, åt båda hållen, till `/api/inmail/messages/import` (tabellen `mail_messages`). Syns under fliken Mejl på personsidan. Varken `doGet` eller `doPost`. |
| `export-sent.gs` | Gmail → oss | Tidsstyrd trigger skickar nattligen upp dina skickade svar till `/api/inmail/examples/import`, så AI:n kan härma din ton. Varken `doGet` eller `doPost`. |
| `fragemejl.gs` | oss → inkorgen | Tidsstyrd trigger kl 18 ber `/api/inmail/fragemejl` fråga igen om fakturor kunden för en månad sedan sa inte var betalda. Blir förslag i Flöde → Granska. Kör `setUpFragemejl()` en gång. Varken `doGet` eller `doPost`. |
| `kampanj.gs` | oss → Resend | Tidsstyrd trigger varje minut anropar `/api/kampanj/skicka-nasta`, som skickar nästa mejl i utskicket om det är dags. Takt, tidsfönster och paus ställs in på `/admin/kampanj`. Kör `setUpKampanj()` en gång, `removeKampanj()` när utskicket är klart. Varken `doGet` eller `doPost`. |

Ett Apps Script-projekt får ha **en** `doGet` och **en** `doPost`. `check-inbox`
äger den ena och `send-mail` den andra, så lägg inte till fler av dem.
`export-sent.gs` har ingen av delarna och krockar därför inte — den återanvänder
`getConfig()`, `callApi()` och `extractEmail()` ur `check-inbox.gs`, eftersom
filerna i ett Apps Script-projekt delar globalt scope.

## Mailbanken

`export-sent.gs` har två ingångar med olika sökstrategi:

- **`exportSentDaily()`** — trigger-målet. Söker på datum (`in:sent newer_than:2d`)
  och tar med marginal bakåt. Importen gör upsert på `message_id`, så överlappet
  ger inga dubbletter.
- **`exportSentBackfill()`** — engångsimport av historiken, körs för hand om och
  om igen tills den säger KLART. Söker på offset och minns var den slutade i
  `EXPORT_OFFSET`. `resetExport()` nollställer.

Offset används medvetet *inte* i dagsjobbet: varje nytt skickat mejl knuffar ner
träfflistan, så en sparad offset pekar på fel tråd nästa dag.

**Sätt igång:** kör `setUpDailyExport()` en gång från redigeraren. Den tar bort
en eventuell tidigare trigger för samma funktion först, så den går att köra om.
`removeDailyExport()` stänger av.

## Mejlarkivet

`sync-mail.gs` fungerar som mailbanken:

- **`syncMailRecent()`** — trigger-målet. Söker `newer_than:2d` varje timme.
  Importen gör upsert på meddelandets id, så överlappet ger inga dubbletter.
- **`syncMailBackfill()`** — engångsimport av två års historik. Kör för hand
  om och om igen tills den säger KLART. Minns var den slutade i
  `MAIL_SYNC_OFFSET`; `resetMailSync()` börjar om.

Kunden är avsändaren på inkommande mejl och första mottagaren som inte är vi
på utgående. Skräppost, papperskorgen, Kampanjer, Socialt, utkast och
no-reply-adresser tas inte med.

**Sätt igång:** kör `setUpMailSync()` en gång, sedan `syncMailBackfill()` tills
den säger KLART. `removeMailSync()` stänger av.

## Mejlutskicket (från 2026-12-06)

Utskicket går inte via Gmail utan via Resend, från `erik@seth.enklabokslut.se`.
Svaren går till `erik+kampanj@enklabokslut.se`, alltså Eriks vanliga brevlåda.
Ett filter i Gmail (Till: `erik+kampanj@enklabokslut.se` → etiketten Kampanj,
hoppa över inkorgen) håller dem borta från den vanliga inkorgen. `sync-mail.gs`
och `check-inbox.gs` söker utan `in:inbox`, så de hittar svaren ändå, och
servern lägger dem i Inkorgens mapp Kampanj. `sync-mail.gs` flaggar
frånvaromeddelanden (rubriken `Auto-Submitted`) så att de inte blir leads.

## Inkorgen (från 2026-10-10)

Mail-AI:ns svar blir inte längre Gmail-utkast. `/api/inmail` och `/api/inmail/reply` svarar utan `replyBody`, så `check-inbox.gs` skapar inget utkast, och texten sparas i `mejl_utkast`. När någon trycker Skicka i `/admin/inkorg` postar servern `action: reply` med Gmail-id:t för kundens mejl, och `send-mail.gs` svarar i samma tråd med signaturen från `check-inbox.gs`. Ingen ändring behövs i `check-inbox.gs`.

## Script Properties

Inga hemligheter står i koden. Sätts under Project Settings → Script Properties:

| Nyckel | Värde |
| --- | --- |
| `NEXT_URL` | `https://app.enklabokslut.se` |
| `INMAIL_SECRET` | samma som i `.env.local` och Vercel |
| `GMAIL_SCRIPT_SECRET` | samma som i `.env.local` och Vercel |

## Tappade svar i send-mail.gs

Google lämnar scriptets svar på en engångsadress som ibland svarar 404, trots
att mejlet redan gått iväg. Servern skickar därför med ett `ref`, scriptet
sparar utfallet i CacheService (6 h), och servern frågar `action: 'lookup'`
när svaret tappats. Inget skickas om. Kör webbappen en äldre version utan
lookup loggas utskicket som "okänt om mejlet gick iväg".

## Efter en ändring

Distribuera → Hantera distributioner → pennan → Version: **Ny version** →
Distribuera. Samma URL fortsätter gälla. Redigerad kod som inte distribuerats om
påverkar bara triggern, inte webbappen.

## Behandlade mejl (från 2026-10-25)

`check-inbox.gs` bryr sig inte längre om läst/oläst i Gmail. Förr hoppades ett
mejl över för alltid om någon öppnat det innan skriptet hann köra, och då
sparades inte heller bilagorna. Nu tar skriptet kundens mejl från de senaste
två dygnen och frågar `/api/inmail/behandlade` vilka som inte är behandlade
(tabellen `inmail_behandlade`). Flödet körs på kundens senaste obehandlade mejl
i tråden, och bilagorna sparas från alla obehandlade. Därefter markeras de som
behandlade (och som lästa i Gmail, som förut).

**Övergången, i den här ordningen:**

1. Klistra in nya `check-inbox.gs` och `save-attachments.gs`.
2. Kör `seedInboxProcessed()` en gång. Den markerar alla redan lästa mejl från
   de senaste 30 dygnen som behandlade, så att de inte tas om. `checkInbox`
   vägrar köra tills det är gjort (Script Property `INBOX_PROCESSED_SEEDED`).
3. Ta bort de mejl ur `inmail_behandlade` som missats och ska tas om, och kör
   `checkInboxBackfill()` en gång. Den tittar 14 dygn bakåt.

`doGet` kör `checkInbox` som förut, så ingen ny distribution behövs för det.
