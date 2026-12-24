import { BETALKONTON } from '@regelverk/konton';
import { prompt } from '@regelverk/las';
import { sokverktyg } from '../leverantorsdatabas';

/**
 * Flödes anrop: AI:n får alla kundens nya underlag och gör allt på en gång —
 * sorterar filerna, läser ut affärerna, letar dubbletter, bokför och skriver
 * frågorna till kunden.
 *
 * Instruktionen, reglerna och kontoplanen ligger i mappen regelverk/. Här finns
 * bara formatet på svaret. AI:n väljer konto, belopp, momssats och betalkonto;
 * momskonton och omvänd moms bokför koden (../kontera).
 *
 * Ordningen i anropet: instruktionen med regler och kontoplan först (lika för
 * alla kunder, så att den cachas), sedan kunden, sist underlagen.
 */

export const MODELL = 'gpt-6.2-sol';
/** Svarets tak hos gpt-6.2-sol. Tänkandet räknas in. */
const MAX_UTDATA = 128_000;

export const instruktion = () => prompt('flode');

const text = { type: 'string' };
const textEllerNull = { type: ['string', 'null'] };
const talEllerNull = { type: ['number', 'null'] };
const objekt = (properties: Record<string, object>) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
const lista = (items: object, description?: string) => ({ type: 'array', ...(description ? { description } : {}), items });

/** Vad ett steg i beslutsloggen gäller, och var uppgiften som avgjorde står. */
export const LOGGSTEG = ['Konto', 'Moms', 'Avdrag', 'Tidpunkt', 'Betalning', 'Övrigt'] as const;
export const LOGGKALLOR = ['Underlaget', 'Kundens uppgifter', 'Kundens svar', 'Byråns anteckning', 'Banken', 'Tidigare bokföring'] as const;
/** Står bland reglerna i ett steg som bygger på byråns instruktion för leverantören. */
export const LEVERANTORSSTOD = 'Leverantörsdatabasen';

/** Ett beslut: uppgiften som avgjorde, vad den ledde till, och kontot och reglerna det bygger på. */
export interface Loggsteg {
  steg: (typeof LOGGSTEG)[number];
  kalla: (typeof LOGGKALLOR)[number];
  uppgift: string;
  beslut: string;
  konto: string;
  regler: string[];
}

export type Status = 'Godkänd' | 'Granskning' | 'Komplettering' | 'Utanför';

/** Bokföringen av en affär. Samma i Flöde och i Kundsvar (../kundsvar). */
export const KONTERING = objekt({
  status: {
    type: 'string', enum: ['Godkänd', 'Granskning', 'Komplettering', 'Utanför'],
    description: 'Godkänd: bedömningen är entydig. Granskning: byrån måste avgöra något, en regel saknas eller uppgifter krockar. Komplettering: en känd regel kräver en uppgift som bara kunden kan ge. Utanför: kunden hör inte hit.',
  },
  delar: { minItems: 1, ...lista(objekt({
    konto: { type: 'string', description: 'Fyrsiffrigt konto ur kontoplanen. Aldrig betalkonto eller momskonto, utom när affären själv är en betalning av skatt, moms, lån eller skuld' },
    momssats: { type: 'integer', enum: [0, 6, 12, 25], description: 'Momssatsen i procent. Vid omvänd moms den svenska satsen, fast ingen moms ingår i beloppet. 0 när ingen moms ska bokföras' },
    belopp: { type: 'number', description: 'Delens belopp inklusive moms, i underlagets valuta. Negativt när delen drar av, t.ex. pant eller en avgift som dragits från en utbetalning' },
    moms: { type: ['number', 'null'], description: 'Momsen som ska bokföras: på köp den del som får dras av, på försäljning den utgående momsen. Står den inte på underlaget är den belopp × sats / (100 + sats), t.ex. 25 av 125 vid 25 %. null vid omvänd moms och när momssatsen är 0' },
  }), 'En rad per konto och momssats. Delarna ska tillsammans bli affärens belopp') },
  moms_ej_bokford: {
    type: 'number',
    description: 'Moms som ingår i beloppet men inte ska bokföras som moms: den del av ett köps moms som inte får dras av, eller vid vinstmarginalmoms skillnaden mot vanlig moms på hela priset. Annars 0',
  },
  betalkonto: {
    type: 'string', enum: ['', ...Object.keys(BETALKONTON)],
    description: 'Kontot affären betalas från eller pengarna kommer in på. Skrivs alltid, också ett antagande. En obetald faktura får kontot den troligen betalas från, aldrig 1500 eller 2440 för att den är obetald. Tom sträng bara när inget betalas, t.ex. importmoms',
  },
  kopt_som: {
    type: 'string', enum: ['inte', 'eu-vara', 'eu-tjanst', 'utanfor-eu-tjanst', 'sverige-tjanst', 'sverige-vara'],
    description: 'Bara när köpet läggs på ett tillgångskonto och har omvänd moms eller är ett EU-förvärv: vad som köpts och varifrån. Annars "inte" — för andra konton följer det av kontot',
  },
  motivering: { type: 'string', description: 'En mening på svenska till byrån: vad affären är och hur den bokförs' },
  logg: { minItems: 1, ...lista(objekt({
    steg: { type: 'string', enum: [...LOGGSTEG], description: 'Vad beslutet gäller' },
    kalla: { type: 'string', enum: [...LOGGKALLOR], description: 'Var uppgiften i "uppgift" står. Det byrån skrivit under BYRÅNS KONTEXT är "Byråns anteckning"' },
    uppgift: { type: 'string', description: 'Uppgiften som avgjorde, högst 15 ord: så som den står i källan, med belopp när det finns, t.ex. "Klarna - transaction fee 62,90 kr" eller "Moms 25 %: 49,75 kr". Saknas uppgiften skriver du att den saknas' },
    beslut: { type: 'string', description: 'Vad det betyder för bokföringen, i en kort mening. Räkna inte upp regel-ID eller kontonummer här' },
    konto: { type: 'string', description: 'Kontot i "delar" som beslutet ledde till, annars tom sträng' },
    regler: lista(text, 'Regel-ID för reglerna beslutet bygger på, t.ex. LÖP-034. Bara de som avgjorde just det här. Byråns instruktion för leverantören anges som "Leverantörsdatabasen"'),
  }), 'Beslutsloggen till byrån, i den ordning besluten togs: ett steg per beslut, oftast två till fem. Varje konto i "delar" har ett steg, och momsen har ett. Ta inte med självklarheter som inte påverkade bokföringen') },
  att_avgora: { type: 'string', description: 'Vid Granskning: exakt vad byrån behöver avgöra, i en mening. Annars tom sträng' },
});

export const SAKNAS = lista(objekt({ vad: text, varfor: text }),
  'Vid Komplettering: uppgifterna som saknas, "vad" kort och "varfor" en mening till byrån. Annars tom lista');

const UPPGIFTER = objekt({
  org_nummer: textEllerNull,
  motpart_land: { type: ['string', 'null'], description: 'Landskod: SE, DE, IE, US …' },
  kopare: textEllerNull,
  kopare_vat_nummer: textEllerNull,
  dokumenttyp: { type: ['string', 'null'], description: 'kvitto, faktura, kontantfaktura, kreditfaktura, kreditkortsfaktura, tullräkning …' },
  fakturanummer: textEllerNull,
  kvittonummer: textEllerNull,
  ordernummer: textEllerNull,
  ocr: textEllerNull,
  fakturadatum: textEllerNull,
  forfallodatum: textEllerNull,
  betaldatum: textEllerNull,
  leveransdatum: { type: ['string', 'null'], description: 'ÅÅÅÅ-MM-DD när varan levererades eller tjänsten var utförd' },
  betalsatt: { type: ['string', 'null'], description: 'kort, swish, faktura, kontant, autogiro …' },
  belopp_exkl_moms: talEllerNull,
  momsrader: lista(objekt({ sats: { type: 'number' }, underlag: { type: 'number' }, moms: { type: 'number' } })),
  valutakurs: talEllerNull,
  belopp_sek: talEllerNull,
  period: textEllerNull,
  kreditkort: { type: ['boolean', 'null'], description: 'true när köpet betalades med ett kreditkort som faktureras i efterhand' },
});

const TRANSAKTION = objekt({
  datum: text,
  beskrivning: text,
  motpart: text,
  belopp: { type: 'number' },
  moms: { type: 'number' },
  valuta: text,
  riktning: { type: 'string', enum: ['in', 'ut'] },
  vat_nummer: text,
  anteckning: text,
  uppgifter: UPPGIFTER,
  dublett: objekt({ status: { type: 'string', enum: ['unik', 'tveksam', 'dublett'] }, ref: text, motivering: text }),
  kontering: KONTERING,
  saknas: SAKNAS,
});

const KUNDFRAGA = objekt({
  kop: lista(text, 'Affärerna frågan gäller, t.ex. "F3.1" för den första affären i F3'),
  typ: { type: 'string', enum: ['val', 'text', 'datum', 'fil', 'betaldatum'], description: 'betaldatum: när en faktura betalades (kontantmetoden)' },
  fraga: text,
  forklaring: text,
  alternativ: lista(objekt({ text, folj: text, folj_fil: { type: 'boolean' } })),
  generell: { type: 'boolean' },
  bakgrund: text,
});

export const SCHEMA = objekt({
  filer: lista(objekt({
    fil: { type: 'string', description: 'F-numret, t.ex. F1' },
    sort: { type: 'string', enum: ['underlag', 'komplement', 'verifikationer', 'ovrigt'] },
    vad: { type: 'string', description: 'Kort vad filen är, t.ex. "Faktura Telia oktober"' },
    titel: {
      type: 'string',
      description: 'Filens namn i byråns lista, högst 50 tecken, utan datum: motparten och vad det är. T.ex. "Telinet Energi, 10 elfakturor", "Kontoutdrag Swedbank". En sida av ett dokument i en annan fil: tom sträng.',
    },
    del_av: { type: 'string', description: 'Numret på filen med dokumentets första sida, annars tom sträng' },
    transaktioner: lista(TRANSAKTION),
  })),
  kundfragor: lista(KUNDFRAGA),
  anteckningar: lista(text),
});

// ---------- svaret som det tolkas ----------

export interface Konteringssvar {
  status: Status;
  delar: { konto: string; momssats: 0 | 6 | 12 | 25; belopp: number; moms: number | null }[];
  moms_ej_bokford: number;
  betalkonto: string;
  kopt_som: string;
  motivering: string;
  logg: Loggsteg[];
  att_avgora: string;
}

export interface SvarTransaktion {
  datum: string;
  beskrivning: string;
  motpart: string;
  belopp: number;
  moms: number;
  valuta: string;
  riktning: 'in' | 'ut';
  vat_nummer: string;
  anteckning: string;
  uppgifter: Record<string, unknown>;
  dublett: { status: 'unik' | 'tveksam' | 'dublett'; ref: string; motivering: string };
  kontering: Konteringssvar;
  saknas: { vad: string; varfor: string }[];
}

export interface SvarFil {
  fil: string;
  sort: 'underlag' | 'komplement' | 'verifikationer' | 'ovrigt';
  vad: string;
  titel: string;
  del_av: string;
  transaktioner: SvarTransaktion[];
}

export interface SvarFraga {
  kop: string[];
  typ: string;
  fraga: string;
  forklaring: string;
  alternativ: unknown;
  generell: boolean;
  bakgrund: string;
}

export interface Svar {
  filer: SvarFil[];
  kundfragor: SvarFraga[];
  anteckningar: string[];
}

// ---------- indata ----------

/** En fil som den skickas: raden före den och själva filen. */
export interface Indatafil {
  fil: string;
  rubrik: string;
  /** En grannsida ur delen före eller efter (G1, G2 …). */
  granne?: 'fore' | 'efter';
  innehall:
    | { typ: 'bild'; fileId: string }
    | { typ: 'dokument'; fileId: string; namn: string }
    | { typ: 'text'; text: string };
}

/** Texterna och filerna i den ordning de skickas. Samma hos båda leverantörerna. */
export function ordna(kund: string, alla: Indatafil[]): (string | Indatafil)[] {
  const fore = alla.filter((f) => f.granne === 'fore');
  const filer = alla.filter((f) => !f.granne);
  const efter = alla.filter((f) => f.granne === 'efter');
  const med = (rubrik: string, l: Indatafil[]) => (l.length ? [rubrik, ...l] : []);
  return [
    kund,
    ...med(`SIDOR FÖRE (${fore.length} filer närmast före dina, läses i ett annat anrop — svara inte för dem):`, fore),
    `UNDERLAGEN (${filer.length} filer):`, ...filer,
    ...med(`SIDOR EFTER (${efter.length} filer närmast efter dina, läses i ett annat anrop — svara inte för dem):`, efter),
    `Gå igenom alla ${filer.length} filerna (${filer.map((f) => f.fil).join(', ')}) och svara i formatet.`,
  ];
}

/**
 * Instruktionen som första meddelande, med en cachepunkt efter. Den får inte ligga
 * i fältet `instructions`: från GPT-6.2 cachas det aldrig, och reglerna betalades
 * till fullt pris i varje anrop (developers.openai.com/api/docs/guides/prompt-caching).
 */
export const regelmeddelande = (text: string) => ({
  role: 'developer', content: [{ type: 'input_text', text, prompt_cache_breakpoint: { mode: 'explicit' } }],
});

/** Det som är lika i alla vändor av samma anrop. */
const grund = () => ({
  model: MODELL,
  reasoning: { effort: 'high' },
  text: { format: { type: 'json_schema', name: 'omgang', strict: true, schema: SCHEMA } },
  tools: [sokverktyg()],
  max_output_tokens: MAX_UTDATA,
  prompt_cache_key: 'kontering-omgang',
});

/** Nästa vända: svaren på sökningarna. AI:n har kvar reglerna, filerna och tänkandet från förra. `sista`: inga fler sökningar. */
export const byggFortsattning = (forra: string, svar: { id: string; svar: string }[], sista: boolean): object => ({
  ...grund(),
  previous_response_id: forra,
  ...(sista ? { tool_choice: 'none' } : {}),
  input: svar.map((s) => ({ type: 'function_call_output', call_id: s.id, output: s.svar })),
});

/** Anropets kropp. */
export function byggKropp(kund: string, alla: Indatafil[]): object {
  const content = ordna(kund, alla).flatMap((d): unknown[] => {
    if (typeof d === 'string') return [{ type: 'input_text', text: d }];
    const i = d.innehall;
    return [
      { type: 'input_text', text: d.rubrik },
      i.typ === 'bild' ? { type: 'input_image', file_id: i.fileId, detail: 'high' }
        : i.typ === 'dokument' ? { type: 'input_file', file_id: i.fileId }
        : { type: 'input_text', text: i.text },
    ];
  });
  return { ...grund(), input: [regelmeddelande(instruktion()), { role: 'user', content }] };
}

/** Ungefär så många tokens instruktionen med regler och kontoplan är. */
export const instruktionensTokens = () => Math.ceil(instruktion().length / 3.5);
