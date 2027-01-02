# Regelverket

Det Flöde bokför efter ändras på **/admin/regelverk**: reglerna, kontona och leverantörerna. De ligger i databasen (`supabase/regelverk.sql`) och gäller från nästa körning, för alla kunder. Där finns också historiken, med ångra, och en nedladdning som Excel. I Flöde går det att klicka på en regel eller ett konto och ändra direkt, och knapparna till höger öppnar regler, konton, leverantörer, kundens anteckningar och prompten.

### Google Sheets

Öppna arket via **Öppna i Google Sheets** på Regelverk. Flikarna Regler, Konton och Leverantörer synkas en gång per minut. Vänta tills admin visar en körning efter ändringen och kontrollera eventuella fel innan du kör Flöde. Excel-nedladdningen är en ögonblicksbild.

- Ändra text direkt på en befintlig rad. Låt ID, kontonummer, rubriker och den dolda kolumnen Synk-ID vara kvar. Sortera med filtret så att hela raden följer med. Använd ren text.
- Lägg till en post på en tom rad och skriv **NY** i Synkstatus när den är klar. Lämna Regel-ID tomt för en ny regel. Ange kontonummer för ett nytt konto. Nya regler får nummer en i taget.
- Vid konflikt sparas båda versionerna på var sitt ställe. Jämför dem. Skriv **HÄMTA** i Synkstatus för att ersätta radens innehåll med versionen från admin. För att behålla texten från arket, spara den i admin.
- Ta bort och ångra i admin. Borttagna poster markeras i arket. En rad som försvinner ur arket läggs tillbaka om den finns i databasen.

Vercel anropar `/api/cron/regelverk` med `CRON_SECRET`. Tabellen i `supabase/regelverk_synk.sql` håller låset och senaste körstatus. Arket i `src/lib/regelark-id.ts` måste delas med tjänstekontot i `GOOGLE_CALENDAR_CLIENT_EMAIL`. Samma nyckel som för kalendern används med separat Sheets-behörighet. Ge bara betrodda administratörer redigeringsrätt. Ändringar påverkar alla kunder.

### Prompter

**Prompterna** ändras också i Flöde, med knappen Prompt. Har en prompt ändrats där gäller texten i tabellen `ai_prompt` (`del` = `flode` eller `kundsvar`), inte filen här. Kolla det innan du ändrar i filen.

I den här mappen ligger resten:

| Fil | Vad den gör |
|---|---|
| `las.ts` | Läser regelverket ur databasen och bygger texten AI:n får |
| `prompt-flode.md` | Läser underlag, bokför och skriver frågor till kunden |
| `prompt-kundsvar.md` | Bokför klart ett köp när kunden svarat |
| `konton.ts` | Konton koden själv använder: betalning, moms, momsrutor, periodisk sammanställning och NE. De går inte att ta bort på sidan |
| `kontrollfall/` | Kollegans fall med facit, för `npm run kontrollfall` |
| `regler-bokslut.xlsx` | Reglerna för bokslut och NE (används inte än) |
| `gransvarden.xlsx` | Årets belopp. Skickas inte till AI:n, beloppen står i reglerna |

Efter större ändringar i reglerna: kör `npm run kontrollfall`, som läser det som gäller nu.

Redovisningsregler skrivs på sidan, aldrig i prompterna eller koden. Ett nytt konto med omvänd moms eller egen momsruta behöver också läggas in i `konton.ts`.

Till och med 22 december 2026 låg reglerna, kontona och leverantörerna som Excelfiler här. De finns i git (`b83d94e`), och första versionen i databasen är en exakt kopia av dem.
