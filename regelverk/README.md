# Regelverket

Det Flöde bokför efter ändras på **/admin/regelverk**: reglerna, kontona och leverantörerna. De ligger i databasen (`supabase/regelverk.sql`) och gäller från nästa körning, för alla kunder. Där finns också historiken, med ångra, och en nedladdning som Excel. I Flöde går det att klicka på en regel eller ett konto och ändra direkt, och knapparna till höger öppnar regler, konton, leverantörer, kundens anteckningar och prompten.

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
