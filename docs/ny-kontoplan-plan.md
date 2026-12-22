# Nya regler i Flöde

> Sedan 22 december 2026 ändras reglerna, kontona och leverantörerna på /admin/regelverk i stället för i Excelfiler, se [regelverk/README.md](../regelverk/README.md). Det nedan beskriver bygget dagen före.

Gäller enskilda firmor med förenklat årsbokslut (K1). Byggt 21 december 2026, inte pushat.

## Så fungerar det
Alla regler ligger i mappen [regelverk/](../regelverk/README.md). Flöde i adminpanelen ser ut som förut.

| Vem | Bestämmer |
|---|---|
| Kollegans Excelfiler | Vilket konto, vilken moms och när något ska granskas |
| `prompt-flode.md`, `prompt-kundsvar.md` | Hur AI:n arbetar och svarar |
| `konton.ts` | Momsruta, periodisk sammanställning och NE per konto, momskonton och betalkonton |

Två AI-steg:
- **Flöde** läser underlagen, bokför och skriver frågorna till kunden.
- **Kundsvar** bokför klart ett köp när kunden svarat.

Godkänd bokförs direkt. Granskning och Komplettering väntar i Granska. Utanför stoppas.

## Verifikationerna
- Inget som redan är bokfört ändras av bytet.
- Körs en fil om ligger bokförda köp kvar. Bara det obokförda i filen läses in på nytt. Ett bokfört köp ändras med Redigera.
- Gamla konton fungerar som förut i momsfilen, periodisk sammanställning och NE.

## När det pushas
1. Kör om det som väntar i Granska. Förslagen där har gamla konton.
2. Byt konto på tre godkända fakturor som väntar på betalning (6000 med EU-moms).
3. När allt fungerat en vecka: spara de gamla tabellerna som fil och radera dem (`k1_konto_andringar`, `kontoplan_*`, `gransvarden`, `kundbilder`, `flodesschema_*`, `test_*`).

## Inte gjort
- Zettle och Shopify har kvar sina gamla konton (`src/lib/dagskassa.ts`).
- Bokslut och NE med de 103 bokslutsreglerna.

## Behövs från kollegan
Ta först med våra ändringar i nästa version av filerna, annars försvinner de (listan finns i [regelverk/README.md](../regelverk/README.md)).

1. Nya regler och belopp för 2027. Tills de kommer gäller 2026 års regler, med rätt prisbasbelopp för 2027.
2. ROT/RUT, böter och trängselskatt, påminnelseavgifter, dröjsmålsränta och dricks.
3. Eget konto för vinstmarginalmoms, och konto för varor med omvänd moms i Sverige (ruta 23).
4. Ruta och NE-rad för 3900, och NE-rad för 3970, 3980, 7700, 7970, 8330 och 8430.
