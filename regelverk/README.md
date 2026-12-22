# Regelverket

Allt som styr hur Flöde bokför ligger i den här mappen.

| Fil | Vad den gör |
|---|---|
| `kontoplan.xlsx` | Kontona AI:n får välja bland |
| `regler-lopande.xlsx` | Reglerna för löpande bokföring |
| `regler-bokslut.xlsx` | Reglerna för bokslut och NE (används inte än) |
| `leverantorer.xlsx` | Leverantörsdatabasen: hur en viss leverantörs fakturor bokförs. AI:n söker i den. En rad per leverantör |
| `gransvarden.xlsx` | Årets belopp. Skickas inte till AI:n, beloppen står i reglerna |
| `kontrollfall/` | Kollegans fall med facit, för `npm run kontrollfall` |
| `prompt-flode.md` | Läser underlag, bokför och skriver frågor till kunden |
| `prompt-kundsvar.md` | Bokför klart ett köp när kunden svarat |
| `konton.ts` | Konton koden själv använder: betalning, moms, momsrutor, periodisk sammanställning och NE |
| `las.ts` | Läser filerna |

**Ny version från kollegan:** ersätt filen med samma namn, kör `npm run kontrollfall` och pusha.

**Ny leverantör:** lägg till en rad i `leverantorer.xlsx` och pusha. Reglerna i kolumnen Kopplade regler måste finnas i `regler-lopande.xlsx`.

Redovisningsregler skrivs i Excelfilerna, aldrig i prompterna eller koden.

## Ändringar vi gjort i kollegans filer

Gjorda 21 december 2026. De måste med i kollegans nästa version, annars försvinner de när filen byts.

- **Kontoplan:** 2890 Kreditkortsskulder är tillagt.
- **LÖP-002:** reglerna gäller även andra år än 2026 tills nya finns.
- **LÖP-041:** halva prisbasbeloppet för 2025, 2026 och 2027.
- **LÖP-052 och LÖP-054:** årtal på momssatserna för livsmedel och dansentré.
- **LÖP-020:** kreditkort på 2890.
- **LÖP-095 (ny, med hänvisning i LÖP-045 och LÖP-047):** kvitton över 4 000 kr stoppas inte när en formell uppgift saknas.
- **LÖP-096 (ny):** pant följer varorna.
- **LÖP-018:** förskott på högst 5 000 kr exkl. moms bokförs direkt på kostnads- eller intäktskontot (BFN K1 6.59 och 6.72).
- **Kontrollfall F92–F101:** ett eller flera för varje ändring. **F102–F104:** Stripe i leverantörsdatabasen.
