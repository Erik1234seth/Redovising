'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { felText, laddaUppUnderlag } from '@/lib/underlag/uppladdning';
import Link from 'next/link';
import { angivenOmvand, avdragsprocent, momsI, momsText, redigerbaraRader, utanMomsbelopp, type Momsdel, type Omvand } from '@/lib/kontering/momsdelar';
import { kr } from './_verifikationer';
import { BETALKONTON, harUtgaendeMoms } from '@regelverk/konton';
import { LADDA_OM_FLODE, RegelverkRuta } from './_regelverk';
import type { Slag } from '@/lib/regelverk';
import { FONSTER, fonstretI, type Fonster } from '@/lib/kontering/omgang/svarstid';
import type { Banktransaktion } from '@/lib/betalningar/bankrader';

/**
 * Flöde — konteringen sedan 2026-11-07: en modell får kundens underlag och
 * sorterar, läser ut, letar dubbletter, säger vad som saknas och konterar
 * (@/lib/kontering/omgang). Svaret skrivs till bokföringen: gröna blir
 * verifikationer direkt och gula när byrån godkänt dem.
 *
 * Sedan 2026-11-22 visas resultatet i fyra flikar i stället för körning för
 * körning:
 *   Transaktioner — klart: gröna, godkända, ändrade och de som fanns förut,
 *                   och det gamla flödets transaktioner i filer som aldrig
 *                   körts i Flöde (märkta "Gamla flödet")
 *   Granska       — det som behöver kollas
 *   Övrigt        — filer som inte blev transaktioner
 *   Underlag      — alla filer, där enskilda kan köras om
 *
 * Varje transaktion och fil är en rad som fälls ut när man klickar på den.
 * Ihopfälld visar den bara det man behöver för att hitta rätt (Radhuvud), så att
 * sidan är lugn att sitta i länge. I det utfällda ligger resten:
 * AI:ns resonemang, verifikationen och åtgärderna (anteckna och kör om,
 * redigera, radera) ligger där. Servern skickar bara det senaste svaret för
 * varje fil (`utanOmkorda`), så korten kan slås ihop över körningarna.
 */

interface Underlag {
  id: string;
  file_name: string;
  /** Beskrivande namn som Flöde satt (@/lib/underlag/namn). Null tills filen lästs. */
  namn: string | null;
  mime_type: string | null;
  created_at: string;
  sortering: string | null;
  sortering_orsak: string | null;
  del_av: string | null;
  transaktioner: number;
  flode_at: string | null;
  /** Kunden har mejlat om filen, eller skickat en sida till den. */
  kund_svar_at: string | null;
}

/** Filens namn i listorna: Flödes beskrivande namn, annars kundens filnamn. */
const visningsnamn = (u: Pick<Underlag, 'namn' | 'file_name'>) => u.namn?.trim() || u.file_name;

/** Kunden har skickat något nytt om filen sedan den lästes i Flöde. */
const nyttFranKunden = (u: Underlag) => !!u.kund_svar_at && (!u.flode_at || u.kund_svar_at > u.flode_at);

interface Flagga { typ: string; allvar: 'stopp' | 'granskning'; text: string }

/** Ett beslut i AI:ns logg: uppgiften som avgjorde, vad den ledde till, och kontot och reglerna det bygger på. */
interface Loggsteg { steg: string; kalla: string; uppgift: string; beslut: string; konto: string; regler: string[] }

interface Tx {
  nr: number;
  datum: string | null;
  beskrivning: string;
  motpart: string;
  belopp: number;
  moms: number;
  valuta: string;
  riktning: 'in' | 'ut';
  vat_nummer: string;
  anteckning: string;
  uppgifter: Record<string, unknown>;
  kronor: { belopp: number; moms: number | null; kurs: number } | null;
  /** transaktionId: den befintliga transaktionen raden pekar på, när den gick att slå upp. */
  dublett: {
    status: 'unik' | 'tveksam' | 'dublett'; ref: string; refText?: string; motivering: string; transaktionId?: string | null;
    /** Transaktionen i en annan fil i omgången som AI:n pekade ut ("F3.2"). */
    refUnderlag?: string | null; refNr?: number | null;
  };
  saknas: { vad: string; varfor: string }[];
  /** Bara i körningar från före 2026-12-21. */
  preliminara?: { konto: string; kontonamn: string; nar: string }[];
  /** Kunden har svarat, och köpet bokfördes eller försöktes bokföras igen (@/lib/kontering/kundsvar). */
  omkord?: { at: string; antal: number; lost: boolean };
  antaganden: string;
  kontering: {
    konto: string | null;
    kontonamn: string;
    /** Betalkontot när just den här betalningen gått en annan väg än kunden brukar. */
    motkonto?: string | null;
    momssats: number | null;
    momsdelar: Momsdel[] | null;
    omvand: Omvand | null;
    motivering: string;
    /** Saknas i körningar från före 2026-12-23. */
    logg?: Loggsteg[];
    regler: string[];
    flaggor: Flagga[];
    omdome: 'gron' | 'gul' | 'rod';
    /** Saknas i körningar från före 2026-12-21. */
    status?: string;
  } | null;
  verifikation: { konto: string; kontonamn: string; belopp: number }[] | null;
  /** Faktureringsmetoden: fakturans datum och betalningen som egen verifikation. */
  faktura?: { datum: string; betalning: { datum: string; rader: { konto: string; kontonamn: string; belopp: number }[] } } | null;
  fel: string | null;
  godkand?: { at: string } | null;
  /** Byrån har ändrat transaktionen här och bokfört den med sitt val. */
  andrad?: { at: string } | null;
  transaktionId?: string;
  /** Samma affär som något som redan fanns: filen kopplades dit i stället för att bli en egen transaktion. */
  kopplad?: string;
}

interface Gammal {
  id: string;
  datum: string | null;
  belopp: number;
  valuta: string | null;
  riktning: 'in' | 'ut';
  motpart: string | null;
  beskrivning: string | null;
  dublett: boolean;
  forslag: { modell: string; konto: string | null; momssats: number | null; omdome: string }[];
  vald: string | null;
  bokfort: string[];
}

/** En transaktion från det gamla flödet, ur en fil som aldrig körts i Flöde (se `gamlaFlodet` i API:t). */
interface GammalFlodesTx extends Gammal {
  underlagId: string;
  valuta: string;
  beskrivning: string;
  motpart: string;
  moms: number | null;
}

/** Den gamla transaktionen med sina filer: sin egen först, sedan de som Flöde kopplat dit. */
interface GammalPost { g: GammalFlodesTx; filer: { id: string; namn: string }[] }

interface Fil {
  fil: string;
  underlagId: string;
  namn: string;
  sort: string | null;
  vad: string;
  delAv: string;
  transaktioner: Tx[];
  gammalt: Gammal[];
  skrivet?: string;
}

interface Hoppad { underlagId: string; namn: string; orsak: string; varning: boolean; delvis?: boolean }

interface Resultat {
  filer: Fil[];
  anteckningar: string[];
  kontroller: string[];
  hoppade: Hoppad[];
}

interface Provrad {
  id: string;
  created_at: string;
  korning: string;
  del: number;
  delar: number;
  status: 'forbereder' | 'skickad' | 'tar-emot' | 'klar' | 'fel';
  modell: string;
  /** Jämförelse med den körningen: inte bokförd, och visas inte längre. */
  jamfor_med: string | null;
  underlag_ids: string[];
  varningar: Hoppad[];
  resultat: Resultat | null;
  /** Medan svaret väntas: fönstret det skickades med, och när (svarstid.ts). */
  usage: Record<string, unknown> | null;
  fel: string | null;
  klar_at: string | null;
}

/** Modellen som kör om filer härifrån. Valet av modell togs bort ur vyn 2026-11-22. */
const MODELLVAL = { modell: 'gpt-6.2-sol', jamfor: false } as const;

const VANTANDE = new Set(['forbereder', 'skickad', 'tar-emot']);
/** Valen bredvid Kör om: direkt till fullpris, eller billigare inom ett fönster. */
const SVARSTIDER: { id: Fonster | null; namn: string; rabatt?: string; title: string }[] = [
  { id: null, namn: 'Direkt', title: 'Svar på några minuter, fullpris' },
  ...(Object.entries(FONSTER) as [Fonster, (typeof FONSTER)[Fonster]][]).map(([id, f]) => ({
    id, namn: f.namn, rabatt: `−${Math.round(f.rabatt * 100)} %`, title: `Svar inom ungefär ${f.namn}, ${Math.round(f.rabatt * 100)} % billigare`,
  })),
];
/** En lista: en vit ruta med rader i, i stället för en ram runt varje. */
const LISTA = 'bg-white border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-200';
const KNAPP = 'border border-slate-300 bg-white hover:border-slate-400 text-slate-800 text-sm font-medium px-3.5 py-2 rounded-lg disabled:opacity-40';
const RUBRIK = 'text-sm font-semibold text-slate-900 mb-1.5';
const TID = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const MODELL_NAMN: Record<string, string> = { 'gpt-6.2-sol': 'GPT-6.2 Sol', 'gpt-6.1-sol': 'GPT-6.1 Sol', 'gpt-6-astra': 'GPT-6 Astra', 'claude-opus-5-5': 'Claude Opus 5.5' };
const SORT: Record<string, string> = { underlag: 'Underlag', kontoutdrag: 'Kontoutdrag', verifikationer: 'Redan bokfört', ovrigt: 'Övrigt', komplement: 'Komplement' };
const OMDOME: Record<string, { prick: string; text: string }> = {
  gron: { prick: 'bg-emerald-400', text: 'Klar' },
  gul: { prick: 'bg-amber-400', text: 'Granska' },
  rod: { prick: 'bg-red-500', text: 'Stopp' },
};

function filLank(id: string) {
  return `/api/admin/underlag/${id}/ladda-ner?visa`;
}

/** Transaktionen i ord, så att AI:n vet vilken i filen anteckningen gäller. */
function vilken(t: Tx): string {
  return `${t.datum ?? 'utan datum'} ${t.riktning === 'in' ? '+' : '−'}${t.belopp} ${t.valuta} ${t.motpart || t.beskrivning || ''}`.trim();
}

/** Var transaktionen står: körningens rad, filen och numret i filen. */
interface Plats { id: string; fil: string; nr: number }

/** Det som går att ändra på en transaktion i Flöde. */
interface Redigering {
  datum: string; beskrivning: string; motpart: string; belopp: number;
  /** Ett eller flera konton. moms null = räknas ur satsen. */
  rader: { konto: string; momssats: number; belopp: number; moms: number | null }[];
  /** Null när kunden betalat som vanligt. */
  motkonto: string | null;
}

/** Perioderna att välja bland: kvartal och helår för åren som finns bland transaktionerna, nyast först. */
function periodval(ar: number[]): { namn: string; fran: string; tom: string }[] {
  return ar.flatMap((a) => [
    ...[4, 3, 2, 1].map((q) => ({
      namn: `Q${q} ${a}`,
      fran: `${a}-${String(q * 3 - 2).padStart(2, '0')}-01`,
      tom: `${a}-${String(q * 3).padStart(2, '0')}-${q === 1 || q === 4 ? '31' : '30'}`,
    })),
    { namn: `Helår ${a}`, fran: `${a}-01-01`, tom: `${a}-12-31` },
  ]);
}

/** Den gamla transaktionen som är samma affär: samma riktning och nästan samma belopp. */
function sammaGamla(t: Tx, gamla: Gammal[]): Gammal | null {
  return gamla.find((g) => g.riktning === t.riktning && Math.abs(Number(g.belopp) - t.belopp) <= 1) ?? null;
}

/** Kontona den gamla konteringen landade på: bokfört, byråns val, annars förslagen. */
function gamlaKonton(g: Gammal): string[] {
  if (g.bokfort.length) return g.bokfort;
  if (g.vald) return [g.vald];
  return [...new Set(g.forslag.map((f) => f.konto).filter((k): k is string => !!k))];
}

/** En transaktion ur någon körning, med det som behövs för att visa och ändra den. */
interface Post {
  nyckel: string;
  plats: Plats;
  underlagId: string;
  filnamn: string;
  /** Alla filer transaktionen bygger på: sin egen först, sedan de som kopplats dit. */
  filer: { id: string; namn: string }[];
  t: Tx;
  gammal: Gammal | null;
  /** Med i den senaste körningen: står i fet stil. */
  ny: boolean;
}

/**
 * En rad i listan: en transaktion, eller flera som kan vara samma affär.
 * En möjlig dubblett visas direkt under transaktionen den pekar på.
 */
type Rad = Post[];

interface Koppling { underlag_id: string; transaktion_id: string }

/** En transaktion som väntar på mer information (@/lib/kontering/kundsvar). */
interface PendingInfo { fragaSkickad: string | null; utkast: boolean; provadAt: string | null; omkorningar: number; /** Kundens svar på frågan i appen. */ svar: string | null }

/** Pending-transaktionerna, efter transaktionens id. */
const Pending = createContext<Record<string, PendingInfo>>({});

const DAGEN = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'short' });
const dagar = (d: string) => Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000);

/** En fil under Utan transaktioner: ett underlag som inte gav några transaktioner, eller som inte kördes. */
interface OvrigFil { id: string; namn: string; typ: string; orsak: string; varning: boolean; ny?: boolean; /** Falskt när AI:n inte kan läsa filen — då är Kör om meningslöst. */ kanKoras?: boolean }

/** Betalkontot Flöde valt för en enskild betalning, i ord. */
const motkontoText = (konto: string) => BETALKONTON[konto] ?? 'Betalt';

const arKopplad = (t: Tx) => !!t.kopplad?.startsWith('Kopplad');
/** Klar: grön, godkänd, ändrad av byrån, eller kopplad till det som redan fanns. */
const arKlar = (t: Tx) => arKopplad(t) || !!t.godkand || !!t.andrad || t.kontering?.omdome === 'gron';

/** Vad som behöver kollas, i en mening — visas på kortet i Granska. */
function fragan(t: Tx): string | null {
  if (t.fel) return t.fel;
  if (!t.kontering) return 'Inte konterad';
  if (t.dublett.status === 'dublett') return `Dubblett av ${t.dublett.refText || 'en annan rad'}`;
  const flagga = t.kontering.flaggor.find((f) => f.typ !== 'saknas');
  if (t.saknas.length) return `Saknas: ${t.saknas.map((s) => s.vad).join(', ')}`;
  if (flagga) return flagga.text;
  if (t.dublett.status === 'tveksam') return `Kanske dubblett av ${t.dublett.refText || 'en annan rad'}`;
  return null;
}

type Flik = 'verifikationer' | 'granska' | 'ovrigt' | 'underlag' | 'bank';

/** En verifikation i bokföringen — Flödes egen, SIE-filens eller annan (GET /api/admin/verifikationer). */
interface Verif {
  id: string;
  kalla: string;
  underlagId: string | null;
  transaktionId: string | null;
  betalning: boolean;
  /** Transaktionens betaldag nu. Den kan ha kommit efter körningen, från kundens svar. */
  betaldatum?: string | null;
  serie: string;
  nummer: string;
  datum: string;
  text: string;
  summa: number;
  balanserad: boolean;
  filnamn: string | null;
  rader: { konto: string; kontonamn: string; belopp: number; text: string }[];
}

/** En faktura vid kontantmetoden som väntar på betalningen (GET /api/admin/verifikationer). */
interface VantarBetalning {
  transaktionId: string;
  forfallodatum: string | null;
  /** Kunden har fått frågan. */
  fragad: boolean;
}

/**
 * Verifikationens belopp: debetsidan, räknad ur raderna. Kolumnen summa går inte
 * att lita på — SIE-importen sparar skillnaden mellan debet och kredit (0 när den
 * går jämnt ut), Flöde debetsumman.
 */
const omslutning = (v: Pick<Verif, 'rader'>) => Math.round(v.rader.reduce((s, r) => s + (r.belopp > 0 ? r.belopp : 0), 0) * 100) / 100;

const KALLA: Record<string, string> = { ai: 'Flöde', sie: 'SIE', manuell: 'Manuell', zettle: 'Zettle', shopify: 'Shopify' };
const VER_SIDA = 100;

/** Granska: det byrån själv ska avgöra, det som väntar på information, och fakturor som väntar på betalningen. */
type GranskaVy = 'avgora' | 'pending' | 'betalning';

/** Byråns egna anteckningar, efter transaktionens id. Bara för byrån — AI:n läser dem inte. */
const Egna = createContext<Record<string, string>>({});

/** Bankraderna som är kopplade till transaktionerna, efter transaktionens id. Null när kunden inte har någon bank. */
const Bankrader = createContext<Record<string, Banktransaktion[]> | null>(null);

/** Kontona att välja bland, konto → namn. */
const Kontoplan = createContext<Record<string, string>>({});
interface Regeltext { slag: Slag; nyckel: string; villkor: string; regel: string }
/** Reglerna i regelverket, efter regel-ID, och leverantörsdatabasens instruktioner efter VAT-nummer. */
const Regler = createContext<Record<string, Regeltext>>({});
/** Öppnar en regel, ett konto eller en leverantör för ändring. underlagId är filen som kan köras om med ändringen. */
const OppnaRegelverk = createContext<(slag: Slag, nyckel: string, underlagId?: string) => void>(() => {});

const Atgarder = createContext<{
  sparaAnteckning: (transaktionId: string, text: string) => Promise<void>;
  godkann: (plats: Plats, val: boolean) => Promise<void>;
  korOm: (text: string, underlagId: string, vilken: string) => Promise<void>;
  korOmFil: (underlagId: string) => Promise<void>;
  tillArkivet: (underlagId: string) => Promise<void>;
  redigera: (plats: Plats, r: Redigering) => Promise<void>;
  radera: (plats: Plats) => Promise<void>;
} | null>(null);

export function Flode({ userId, personKey, onLaddad }: {
  userId: string;
  /** Personkortets nyckel, för länken till arkivet. */
  personKey?: string | null;
  /** När flödet laddats om: då kan AI:n ha skrivit nya frågor till kunden. */
  onLaddad?: () => void;
}) {
  const [underlag, setUnderlag] = useState<Underlag[] | null>(null);
  const [attKora, setAttKora] = useState<string[]>([]);
  const [rader, setRader] = useState<Provrad[]>([]);
  const [kopplingar, setKopplingar] = useState<Koppling[]>([]);
  const [pending, setPending] = useState<Record<string, PendingInfo>>({});
  const [gamla, setGamla] = useState<GammalFlodesTx[]>([]);
  const [egnaAnteckningar, setAnteckningar] = useState<Record<string, string>>({});
  const [kontoplan, setKontoplan] = useState<Record<string, string>>({});
  const [regler, setRegler] = useState<Record<string, Regeltext>>({});
  /** Det i regelverket som är öppet för ändring. */
  const [regelverk, setRegelverk] = useState<{ slag: Slag; nyckel: string; underlagId?: string } | null>(null);
  const oppnaRegelverk = useCallback((slag: Slag, nyckel: string, underlagId?: string) => setRegelverk({ slag, nyckel, underlagId }), []);
  const [granskaVy, setGranskaVy] = useState<GranskaVy | null>(null);
  const [laddfel, setLaddfel] = useState('');
  const [flik, setFlik] = useState<Flik | null>(null);
  const [sok, setSok] = useState('');
  const [period, setPeriod] = useState({ fran: '', tom: '' });
  const [valda, setValda] = useState<string[]>([]);
  const [filsok, setFilsok] = useState('');
  const [startar, setStartar] = useState(false);
  /** Svarstiden för Kör om valda. Börjar alltid på Direkt. */
  const [svarstid, setSvarstid] = useState<Fonster | null>(null);
  const [avbryter, setAvbryter] = useState('');
  const [startfel, setStartfel] = useState('');
  /** Underlag AI:n inte kan läsa — visas i Granska. */
  const [olasbara, setOlasbara] = useState<{ id: string; orsak: string }[]>([]);
  /** Kundens verifikationer, nyast först. Null tills de hämtats. */
  const [verifs, setVerifs] = useState<Verif[] | null>(null);
  /** Kontantmetodens fakturor som väntar på betalningen (@/lib/kontering/kontantfaktura), per transaktion. */
  const [vantarBetalning, setVantarBetalning] = useState<Map<string, VantarBetalning>>(new Map());
  const [bankrader, setBankrader] = useState<Record<string, Banktransaktion[]> | null>(null);
  /** Kundens bank (GET /api/admin/bank). Hämtas en gång — banken synkas bara på morgonen. */
  const [bank, setBank] = useState<Bankdata | null>(null);
  useEffect(() => {
    let aktuell = true;
    setBank(null);
    fetch(`/api/admin/bank?userId=${encodeURIComponent(userId)}`).then((r) => r.json())
      .then((d) => { if (aktuell) setBank(d.error ? { kopplad: false, kopplingar: [], konton: [], transaktioner: [], fel: d.error } : d); })
      .catch((err) => { if (aktuell) setBank({ kopplad: false, kopplingar: [], konton: [], transaktioner: [], fel: err instanceof Error ? err.message : String(err) }); });
    return () => { aktuell = false; };
  }, [userId]);
  const [nyVer, setNyVer] = useState(false);

  const ladda = useCallback(async () => {
    try {
      const [res, vRes] = await Promise.all([
        fetch(`/api/admin/kontering-prov?userId=${encodeURIComponent(userId)}`),
        fetch(`/api/admin/verifikationer?userId=${encodeURIComponent(userId)}`),
      ]);
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      const vData = await vRes.json().catch(() => ({}));
      if (vData.error) throw new Error(vData.error);
      setVerifs(vData.verifikationer ?? []);
      setVantarBetalning(new Map(((vData.vantarBetalning ?? []) as VantarBetalning[]).map((v) => [v.transaktionId, v])));
      setBankrader(vData.banktransaktioner ?? null);
      setUnderlag(data.underlag);
      setAttKora(data.attKora ?? []);
      setRader(data.korningar);
      setKopplingar(data.kopplingar ?? []);
      setPending(data.pending ?? {});
      setGamla(data.gamla ?? []);
      setAnteckningar(data.anteckningar ?? {});
      setKontoplan(Object.fromEntries(((data.kontoplan ?? []) as { konto: string; namn: string }[]).map((k) => [k.konto, k.namn])));
      setRegler(Object.fromEntries([
        ...((data.regler ?? []) as { id: string; villkor: string; regel: string }[]).map((r) => [r.id, { ...r, slag: 'regel', nyckel: r.id }]),
        ...((data.leverantorer ?? []) as { nyckel: string; namn: string; nummer: string; instruktion: string }[]).map((l) => [l.nummer.replace(/\s/g, ''), { slag: 'leverantor', nyckel: l.nyckel, villkor: l.namn, regel: l.instruktion }]),
      ]));
      setOlasbara(data.olasbara ?? []);
      setLaddfel('');
    } catch (err) {
      setLaddfel(err instanceof Error ? err.message : String(err));
    }
    onLaddad?.();
  }, [userId, onLaddad]);

  useEffect(() => { ladda(); }, [ladda]);
  // Regler, konton och kundens svar kan ändra flödet från knapparna till höger
  useEffect(() => {
    window.addEventListener(LADDA_OM_FLODE, ladda);
    return () => window.removeEventListener(LADDA_OM_FLODE, ladda);
  }, [ladda]);

  // Så länge något väntar frågar sidan efter svaret
  const vantar = rader.some((r) => VANTANDE.has(r.status));
  // Ett billigare svar tar timmar: då räcker det att fråga en gång i minuten
  const vantarDirekt = rader.some((r) => VANTANDE.has(r.status) && !fonstretI(r.usage));
  useEffect(() => {
    if (!vantar) return;
    const t = setInterval(ladda, vantarDirekt ? 15000 : 60000);
    return () => clearInterval(t);
  }, [vantar, vantarDirekt, ladda]);
  // Svaret skrivs medan verifikationerna hämtas, så de hämtas en gång till när körningen är klar
  const vantade = useRef(false);
  useEffect(() => {
    if (vantade.current && !vantar) ladda();
    vantade.current = vantar;
  }, [vantar, ladda]);

  // Jämförelser bokförs inte och visas inte
  const egna = useMemo(() => rader.filter((r) => !r.jamfor_med), [rader]);

  /** Körningarna som väntar på ett billigare svar. Kan avbrytas så länge ingen del är klar. */
  const billiga = useMemo(() => [...new Set(egna.filter((r) => VANTANDE.has(r.status) && fonstretI(r.usage)).map((r) => r.korning))].map((korning) => {
    const delar = egna.filter((r) => r.korning === korning);
    const kvar = delar.filter((r) => VANTANDE.has(r.status) && fonstretI(r.usage));
    const { fonster } = fonstretI(kvar[0].usage)!;
    const senast = Math.max(...kvar.map((r) => Date.parse(fonstretI(r.usage)!.skickad_at))) + FONSTER[fonster].timmar * 3_600_000;
    return { korning, fonster, senast: new Date(senast), ids: kvar.flatMap((r) => r.underlag_ids), kanAvbrytas: delar.every((r) => r.status === 'skickad') };
  }), [egna]);
  const vantarSvar = useMemo(() => new Set(billiga.flatMap((k) => k.ids)), [billiga]);

  /** Den senaste klara körningen: det som var med i den står i fet stil, som olästa mejl. Raderna kommer nyast först. */
  const senaste = useMemo(() => egna.find((r) => r.status === 'klar')?.korning ?? null, [egna]);
  const senastesUnderlag = useMemo(
    () => new Set(egna.filter((r) => r.korning === senaste).flatMap((r) => r.underlag_ids ?? [])),
    [egna, senaste],
  );

  /**
   * Transaktionerna, en gång var. En fil som kopplats till en befintlig
   * transaktion blir ingen egen rad: den listas bland transaktionens filer
   * (underlag_kopplingar). Kopplades den till något utanför Flöde, som en
   * bankrad, syns filen bara i fliken Underlag.
   */
  const poster = useMemo<Post[]>(() => {
    const namn = new Map((underlag ?? []).map((u) => [u.id, visningsnamn(u)]));
    const alla: Post[] = [];
    for (const r of egna) for (const f of r.resultat?.filer ?? []) for (const t of f.transaktioner) {
      alla.push({
        nyckel: `${r.id}|${f.fil}|${t.nr}`,
        plats: { id: r.id, fil: f.fil, nr: t.nr },
        underlagId: f.underlagId,
        filnamn: namn.get(f.underlagId) ?? f.namn,
        filer: [{ id: f.underlagId, namn: namn.get(f.underlagId) ?? f.namn }],
        t,
        gammal: sammaGamla(t, f.gammalt),
        ny: r.korning === senaste,
      });
    }
    const perTx = new Map(alla.filter((p) => p.t.transaktionId).map((p) => [p.t.transaktionId!, p]));
    const laggTill = (mal: Post, id: string) => {
      if (!mal.filer.some((x) => x.id === id)) mal.filer.push({ id, namn: namn.get(id) ?? 'Fil' });
    };
    for (const k of kopplingar) {
      const mal = perTx.get(k.transaktion_id);
      if (mal) laggTill(mal, k.underlag_id);
    }
    // En kopplad rad är ingen egen transaktion: filen syns bland underlagen på den den kopplades till
    return alla.filter((p) => !arKopplad(p.t)).sort((a, b) => (b.t.datum ?? '').localeCompare(a.t.datum ?? ''));
  }, [egna, kopplingar, underlag, senaste]);

  /**
   * Möjliga dubbletter läggs ihop med transaktionen de pekar på: den
   * befintliga transaktionen, eller raden AI:n pekade ut i en annan fil.
   * Gruppen hamnar i Granska om någon i den behöver granskas.
   */
  const { klaraRader, granskaRader } = useMemo(() => {
    const perTx = new Map(poster.filter((p) => p.t.transaktionId).map((p) => [p.t.transaktionId!, p]));
    const grupp = new Map<string, Post[]>();
    const iGrupp = new Set<string>();
    for (const p of poster) {
      if (p.t.dublett.status === 'unik' || arKopplad(p.t)) continue;
      const { transaktionId, refUnderlag, refNr } = p.t.dublett;
      const mal = (transaktionId ? perTx.get(transaktionId) : undefined)
        ?? (refUnderlag ? poster.find((x) => x !== p && x.underlagId === refUnderlag && x.t.nr === refNr) : undefined);
      if (!mal || mal === p || iGrupp.has(p.nyckel)) continue;
      // Pekar målet själv på en annan, går gruppen dit
      const rot = [...grupp.entries()].find(([, g]) => g.includes(mal))?.[0] ?? mal.nyckel;
      const g = grupp.get(rot) ?? [mal];
      if (!g.includes(p)) g.push(p);
      grupp.set(rot, g);
      for (const x of g) iGrupp.add(x.nyckel);
    }
    const klaraRader: Rad[] = [];
    const granskaRader: Rad[] = [];
    for (const p of poster) {
      const g = grupp.get(p.nyckel);
      if (!g && iGrupp.has(p.nyckel)) continue;
      const rad = g ?? [p];
      (rad.every((x) => arKlar(x.t)) ? klaraRader : granskaRader).push(rad);
    }
    return { klaraRader, granskaRader };
  }, [poster]);

  /** Det gamla flödets transaktioner, med filerna som Flöde kopplat till dem. */
  const gamlaPoster = useMemo<GammalPost[]>(() => {
    const namn = new Map((underlag ?? []).map((u) => [u.id, visningsnamn(u)]));
    return gamla.map((g) => {
      const filer = [{ id: g.underlagId, namn: namn.get(g.underlagId) ?? 'Fil' }];
      for (const k of kopplingar) {
        if (k.transaktion_id === g.id && !filer.some((f) => f.id === k.underlag_id)) filer.push({ id: k.underlag_id, namn: namn.get(k.underlag_id) ?? 'Fil' });
      }
      return { g, filer };
    });
  }, [gamla, kopplingar, underlag]);

  const ovriga = useMemo<OvrigFil[]>(() => {
    const m = new Map<string, OvrigFil>();
    for (const r of egna) {
      for (const f of r.resultat?.filer ?? []) {
        // "Plocka verif" står i körningar före 2026-12-13, då redan bokförda filer inte lästes in av Flöde
        const varning = !!f.skrivet && /^Fel|rördes inte|inget skrevs|Plocka verif/.test(f.skrivet);
        if (f.transaktioner.length && !varning) continue;
        if (!f.transaktioner.length && (f.sort === 'underlag' || f.sort === 'kontoutdrag') && !f.vad && !varning) continue;
        m.set(f.underlagId, {
          id: f.underlagId, namn: f.namn, typ: f.sort ? SORT[f.sort] ?? f.sort : 'Inget svar',
          orsak: [f.vad, varning ? f.skrivet : ''].filter(Boolean).join(' — '), varning, ny: r.korning === senaste,
        });
      }
      for (const h of r.resultat?.hoppade ?? r.varningar ?? []) {
        if (!m.has(h.underlagId)) m.set(h.underlagId, { id: h.underlagId, namn: h.namn, typ: h.delvis ? 'Delvis läst' : 'Kördes inte', orsak: h.orsak, varning: h.varning });
      }
    }
    // Filer i arkivet (sortering ovrigt) visas i personkortet, inte här
    const arkiv = new Set((underlag ?? []).filter((u) => u.sortering === 'ovrigt').map((u) => u.id));
    return [...m.values()].filter((f) => !arkiv.has(f.id));
  }, [egna, underlag, senaste]);

  /**
   * Filerna i Granska: underlag AI:n inte kan läsa, och filer som fick en
   * varning i en körning (trasiga, låsta, inget skrevs). Byrån avgör vad de är —
   * kör om, flytta till arkivet eller be kunden om en ny fil.
   */
  const granskaFiler = useMemo<OvrigFil[]>(() => {
    const namn = new Map((underlag ?? []).map((u) => [u.id, visningsnamn(u)]));
    const ut: OvrigFil[] = olasbara.map((o) => ({ id: o.id, namn: namn.get(o.id) ?? 'Fil', typ: 'Kan inte läsas', orsak: o.orsak, varning: true, kanKoras: false }));
    const finns = new Set(ut.map((f) => f.id));
    return [...ut, ...ovriga.filter((f) => f.varning && !finns.has(f.id))];
  }, [olasbara, ovriga, underlag]);
  const utanTransaktioner = ovriga.filter((f) => !f.varning);

  const anteckningar = egna.flatMap((r) => r.resultat?.anteckningar ?? []);
  const kontroller = egna.flatMap((r) => r.resultat?.kontroller ?? []);
  const fel = egna.filter((r) => r.status === 'fel' && r.fel);

  const antal = (r: Rad[]) => r.reduce((n, g) => n + g.length, 0);

  const godkann = useCallback(async (plats: Plats, godkand: boolean) => {
    const res = await fetch('/api/admin/kontering-prov', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, id: plats.id, fil: plats.fil, nr: plats.nr, godkand }),
    });
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    await ladda();
  }, [userId, ladda]);

  const korOm = useCallback(async (text: string, underlagId: string, vem: string) => {
    const res = await fetch('/api/admin/kontering-prov', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, anteckning: text, transaktioner: [{ underlagId, vilken: vem }], ...MODELLVAL }),
    });
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    await ladda();
  }, [userId, ladda]);

  /** Underlag som byrån räknat som körda utan att köra dem, med vad de hade förut — för Ångra. */
  const [hanterade, setHanterade] = useState<Record<string, string | null>>({});
  const [hanterar, setHanterar] = useState('');

  // Till arkivet och Radera frågar en gång till, eftersom det som bokförts från filerna försvinner
  const [arkiverar, setArkiverar] = useState(false);
  const [raderar, setRaderar] = useState(false);
  const [bekrafta, setBekrafta] = useState<'' | 'arkiv' | 'radera'>('');
  useEffect(() => { setBekrafta(''); }, [valda]);
  const flyttaTillArkivet = useCallback(async (ids: string[]) => {
    setArkiverar(true);
    setStartfel('');
    try {
      for (const id of ids) {
        const res = await fetch('/api/admin/underlag', {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, sortering: 'ovrigt' }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Filen kunde inte flyttas till arkivet');
        setValda((l) => l.filter((x) => x !== id));
      }
    } catch (err) {
      setStartfel(err instanceof Error ? err.message : String(err));
      throw err;
    } finally {
      await ladda();
      setArkiverar(false);
    }
  }, [ladda]);
  const tillArkivet = useCallback((id: string) => flyttaTillArkivet([id]), [flyttaTillArkivet]);

  async function raderaFiler(ids: string[]) {
    setRaderar(true);
    setStartfel('');
    try {
      const res = await fetch('/api/admin/underlag', {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Filerna kunde inte raderas');
      setValda([]);
      await ladda();
    } catch (err) {
      setStartfel(err instanceof Error ? err.message : String(err));
    } finally {
      setRaderar(false);
    }
  }

  // Ladda upp: samma väg som personkortet — en engångslänk per fil, rakt till lagringen.
  // Zip och mejl packas upp av servern, och filerna blir nya underlag att köra.
  const [laddarUpp, setLaddarUpp] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const filInput = useRef<HTMLInputElement>(null);
  async function laddaUpp(files: File[]) {
    if (!files.length || laddarUpp) return;
    setStartfel('');
    setLaddarUpp('…');
    try {
      // En fil som inte går stoppar inte resten; zip över 50 MB packas upp här
      const { ids, fel } = await laddaUppUnderlag(files, { profileId: userId }, (t) => setLaddarUpp(`: ${t}`));
      setStartfel(felText(fel, ids.length));
    } catch (err) {
      setStartfel(err instanceof Error ? err.message : 'Uppladdningen misslyckades');
    } finally {
      setLaddarUpp('');
      if (filInput.current) filInput.current.value = '';
      await ladda();
    }
  }

  async function markeraHanterade(ids: string[]) {
    setHanterar('alla');
    setStartfel('');
    try {
      const res = await fetch('/api/admin/kontering-prov', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, hanterad: { underlagIds: ids } }),
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      const fore = (data.fore ?? []) as { id: string; flode_at: string | null }[];
      setHanterade((h) => ({ ...h, ...Object.fromEntries(fore.map((f) => [f.id, f.flode_at])) }));
      setValda((l) => l.filter((x) => !ids.includes(x)));
      await ladda();
    } catch (err) {
      setStartfel(err instanceof Error ? err.message : String(err));
    } finally {
      setHanterar('');
    }
  }

  async function angraHanterad(id: string) {
    setHanterar(id);
    setStartfel('');
    try {
      const res = await fetch('/api/admin/kontering-prov', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, aterstall: [{ id, flode_at: hanterade[id] ?? null }] }),
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setHanterade((h) => Object.fromEntries(Object.entries(h).filter(([k]) => k !== id)));
      await ladda();
    } catch (err) {
      setStartfel(err instanceof Error ? err.message : String(err));
    } finally {
      setHanterar('');
    }
  }

  const korOmFiler = useCallback(async (ids: string[], fonster: Fonster | null = null) => {
    const res = await fetch('/api/admin/kontering-prov', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, underlagIds: ids, fonster, ...MODELLVAL }),
    });
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    await ladda();
  }, [userId, ladda]);

  const redigera = useCallback(async (plats: Plats, r: Redigering) => {
    const res = await fetch('/api/admin/kontering-prov', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, id: plats.id, fil: plats.fil, nr: plats.nr, redigera: r }),
    });
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    await ladda();
  }, [userId, ladda]);

  const radera = useCallback(async (plats: Plats) => {
    const res = await fetch('/api/admin/kontering-prov', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, radera: [plats] }),
    });
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    await ladda();
  }, [userId, ladda]);

  const sparaAnteckning = useCallback(async (transaktionId: string, text: string) => {
    const res = await fetch('/api/admin/kontering-prov', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, egenAnteckning: { transaktionId, text } }),
    });
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    setAnteckningar((e) => {
      const ny = { ...e };
      if (text.trim()) ny[transaktionId] = text.trim(); else delete ny[transaktionId];
      return ny;
    });
  }, [userId]);

  const atgarder = useMemo(() => ({ sparaAnteckning, godkann, korOm, korOmFil: (id: string) => korOmFiler([id]), tillArkivet, redigera, radera }), [sparaAnteckning, godkann, korOm, korOmFiler, tillArkivet, redigera, radera]);

  async function korValda() {
    setStartar(true);
    setStartfel('');
    try {
      await korOmFiler(valda, svarstid);
      setValda([]);
    } catch (err) {
      setStartfel(err instanceof Error ? err.message : String(err));
    } finally {
      setStartar(false);
    }
  }

  async function avbrytKorning(korning: string) {
    setAvbryter(korning);
    setStartfel('');
    try {
      const res = await fetch(`/api/admin/kontering-prov?userId=${encodeURIComponent(userId)}&korning=${encodeURIComponent(korning)}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      await ladda();
    } catch (err) {
      setStartfel(err instanceof Error ? err.message : String(err));
    } finally {
      setAvbryter('');
    }
  }

  if (laddfel && !underlag) return <p className="text-red-600 text-sm">{laddfel}</p>;
  if (!underlag) return <p className="text-slate-500 text-sm">Laddar…</p>;

  const ar = [...new Set([...poster.map((p) => p.t.datum), ...gamla.map((g) => g.datum)].map((d) => Number(d?.slice(0, 4))).filter((a) => a > 2000))].sort((a, b) => b - a);
  const q = sok.trim().toLowerCase();
  const passarPost = (p: Post) => {
    if (period.fran && (!p.t.datum || p.t.datum < period.fran)) return false;
    if (period.tom && (!p.t.datum || p.t.datum > period.tom)) return false;
    if (!q) return true;
    return [p.t.beskrivning, p.t.motpart, p.filnamn, String(p.t.belopp), p.t.kontering?.konto ?? '']
      .some((x) => x?.toLowerCase().includes(q));
  };
  const passar = (r: Rad) => r.some(passarPost);
  const passarGammal = ({ g, filer: f }: GammalPost) => {
    if (period.fran && (!g.datum || g.datum < period.fran)) return false;
    if (period.tom && (!g.datum || g.datum > period.tom)) return false;
    if (!q) return true;
    return [g.beskrivning, g.motpart, f[0]?.namn, String(g.belopp), ...gamlaKonton(g)].some((x) => x?.toLowerCase().includes(q));
  };
  const arPending = (r: Rad) => r.some((p) => !arKlar(p.t) && !!p.t.transaktionId && !!pending[p.t.transaktionId]);
  const filer = (underlag ?? []).filter((u) => u.sortering !== 'ovrigt' && (!filsok || [u.file_name, u.namn].some((x) => x?.toLowerCase().includes(filsok.toLowerCase()))));
  const nyaSet = new Set(attKora);
  const antalIArkivet = (underlag ?? []).filter((u) => u.sortering === 'ovrigt').length;

  // Det som bokförts syns som verifikationer. Klara transaktioner utan verifikation (inte bokförda än) listas för sig.
  const bokforda = new Set((verifs ?? []).map((v) => v.transaktionId).filter(Boolean));
  const obokforda = klaraRader.filter((r) => r.every((p) => !p.t.transaktionId || !bokforda.has(p.t.transaktionId)));
  // Kontantmetodens fakturor som inte är betalda än blir verifikation först på betaldagen
  const vantarPa = (r: Rad) => r.some((p) => !!p.t.transaktionId && vantarBetalning.has(p.t.transaktionId));
  const vantarRader = obokforda.filter(vantarPa);
  const utanVer = obokforda.filter((r) => !vantarPa(r));
  const vantarInfo = vantarRader.flatMap((r) => r.map((p) => vantarBetalning.get(p.t.transaktionId ?? '')).filter(Boolean)) as VantarBetalning[];
  // Första gången: Granska om något väntar där, annars verifikationerna
  // Banken kan inte väljas när kunden inte kopplat någon — då gäller standardfliken
  const vald: Flik = (flik === 'bank' && !bank?.kopplad ? null : flik) ?? (granskaRader.length || vantarRader.length ? 'granska' : 'verifikationer');
  const gamlaUtanVer = gamlaPoster.filter((p) => !bokforda.has(p.g.id));
  const postPerTx = new Map(poster.filter((p) => p.t.transaktionId).map((p) => [p.t.transaktionId!, p]));
  const passarVer = (v: Verif) => {
    if (period.fran && (!v.datum || v.datum < period.fran)) return false;
    if (period.tom && (!v.datum || v.datum > period.tom)) return false;
    if (!q) return true;
    const p = v.transaktionId ? postPerTx.get(v.transaktionId) : undefined;
    const hay = [`${v.serie}${v.nummer}`, v.text, v.filnamn ?? '', p?.t.motpart ?? '', String(omslutning(v)), kr.format(omslutning(v)),
      ...v.rader.flatMap((r) => [r.konto, r.kontonamn, String(Math.abs(r.belopp))])].join(' ').toLowerCase();
    return q.split(/\s+/).every((w) => hay.includes(w));
  };

  // Granska i tre delar, så att det som byrån kan göra något åt inte blandas med det som väntar på andra
  const granskaDelar: Record<GranskaVy, Rad[]> = {
    avgora: granskaRader.filter((r) => !arPending(r) && passar(r)),
    pending: granskaRader.filter((r) => arPending(r) && passar(r)),
    betalning: vantarRader.filter(passar),
  };
  const filerAttGranska = granskaFiler.filter((f) => !q || f.namn.toLowerCase().includes(q));
  const utanFraga = granskaDelar.pending.flat().filter((p) => { const i = pending[p.t.transaktionId ?? '']; return !!i && !i.svar && !i.fragaSkickad && !i.utkast; }).length;
  const VYER: { id: GranskaVy; namn: string; antal: number; om?: string; tom: string }[] = [
    { id: 'avgora', namn: 'Att avgöra', antal: antal(granskaDelar.avgora) + filerAttGranska.length, tom: 'Inget att avgöra.' },
    { id: 'pending', namn: 'Väntar på information', antal: antal(granskaDelar.pending), tom: 'Inget väntar på information.',
      om: `Här saknas en uppgift. Vet du den kan du öppna raden och godkänna eller redigera själv. ${utanFraga ? `${utanFraga} av ${antal(granskaDelar.pending)} har ingen fråga till kunden än. ` : ''}Frågorna ligger under knappen Frågor.` },
    { id: 'betalning', namn: 'Väntar på betalning', antal: antal(granskaDelar.betalning), tom: 'Inga fakturor väntar på betalning.',
      om: 'Du behöver inte göra något. Fakturorna bokförs när betalningen syns i banken eller kunden svarar. De som är obetalda vid årsskiftet tas upp på 1500 eller 2440 den 31 december.' },
  ];
  const nuVy = VYER.find((v) => v.id === granskaVy) ?? VYER.find((v) => v.antal > 0) ?? VYER[0];

  const FLIKAR: { id: Flik; namn: string; antal: number; av?: string }[] = [
    { id: 'verifikationer', namn: 'Preliminära verifikationer', antal: (verifs?.length ?? 0) + utanVer.length + gamlaUtanVer.length },
    { id: 'granska', namn: 'Granska', antal: antal(granskaRader) + vantarInfo.length + granskaFiler.length },
    { id: 'ovrigt', namn: 'Utan verifikationer', antal: utanTransaktioner.length },
    { id: 'underlag', namn: 'Underlag', antal: attKora.length },
    // Grå tills banken hämtats, och när kunden inte kopplat någon bank
    { id: 'bank', namn: 'Bank', antal: 0, av: !bank ? 'Hämtar banken…' : !bank.kopplad ? (bank.fel ? `Kunde inte läsa banken: ${bank.fel}` : 'Kunden har inte kopplat sin bank') : undefined },
  ];

  const filterRad = (
    <div className="flex flex-wrap items-center gap-2 mb-3">
      <input value={sok} onChange={(e) => setSok(e.target.value)} placeholder="Sök motpart, belopp eller konto"
        className="flex-1 min-w-48 border border-slate-300 rounded-lg px-3 py-1.5 text-sm text-slate-900 bg-white" />
      <select
        value={periodval(ar).find((p) => p.fran === period.fran && p.tom === period.tom)?.namn ?? ''}
        onChange={(e) => {
          const p = periodval(ar).find((x) => x.namn === e.target.value);
          setPeriod(p ? { fran: p.fran, tom: p.tom } : { fran: '', tom: '' });
        }}
        className="border border-slate-300 rounded-lg px-2 py-1.5 text-sm bg-white text-slate-900"
      >
        <option value="">Alla datum</option>
        {periodval(ar).map((p) => <option key={p.namn} value={p.namn}>{p.namn}</option>)}
      </select>
    </div>
  );

  return (
    <Atgarder.Provider value={atgarder}>
     <Egna.Provider value={egnaAnteckningar}>
     <Bankrader.Provider value={bankrader}>
     <Kontoplan.Provider value={kontoplan}>
     <Regler.Provider value={regler}>
     <OppnaRegelverk.Provider value={oppnaRegelverk}>
     <Pending.Provider value={pending}>
      <div>
        {/* Rullar i sidled när flikarna inte får plats; linjen under ritas som skugga så att den inte klipps */}
        <div className="flex gap-5 sm:gap-6 mb-4 -mx-4 px-4 sm:mx-0 sm:px-0 overflow-x-auto [scrollbar-width:none] shadow-[inset_0_-1px_0_#e2e8f0]">
          {FLIKAR.map((f) => (
            <button key={f.id} onClick={() => setFlik(f.id)} disabled={!!f.av} title={f.av}
              className={`shrink-0 whitespace-nowrap py-2.5 text-[15px] border-b-2 transition flex items-baseline gap-1.5 ${f.av ? 'border-transparent text-slate-300 cursor-not-allowed' : vald === f.id ? 'border-slate-900 text-slate-900 font-medium' : 'border-transparent text-slate-600 hover:text-slate-900'}`}>
              {f.namn}
              {f.antal > 0 && <span className="text-[13px] font-normal text-slate-500 tabular-nums">{f.id === 'underlag' ? `${f.antal} nya` : f.antal}</span>}
            </button>
          ))}
        </div>

        {vantarDirekt && <p className="mb-3 text-sm text-blue-700 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">En körning pågår. Sidan uppdateras när den är klar.</p>}
        {billiga.map((k) => (
          <div key={k.korning} className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-blue-700 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
            <span>{k.ids.length} underlag körs med {FONSTER[k.fonster].namn}. Svaret väntas omkring {TID.format(k.senast)} och hämtas när kundens Flöde är öppet.</span>
            {k.kanAvbrytas && (
              <button type="button" onClick={() => avbrytKorning(k.korning)} disabled={!!avbryter} className="ml-auto font-medium hover:underline disabled:opacity-40">
                {avbryter === k.korning ? 'Avbryter…' : 'Avbryt'}
              </button>
            )}
          </div>
        ))}
        {fel.map((r) => <p key={r.id} className="mb-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">Körningen {TID.format(new Date(r.created_at))} misslyckades: {r.fel}</p>)}
        {laddfel && <p className="mb-3 text-red-600 text-sm">{laddfel}</p>}

        {vald === 'verifikationer' && (
          <>
            <div className="flex items-start gap-2">
              <div className="flex-1">{filterRad}</div>
              {!nyVer && (
                <button onClick={() => setNyVer(true)} title="Lägg in en verifikation för hand"
                  className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-3 py-1.5 rounded-lg whitespace-nowrap">+ Ny verifikation</button>
              )}
            </div>
            {nyVer && (
              <div className="bg-white border border-blue-300 rounded-xl px-4 py-4 mb-3 shadow-sm">
                <h4 className={RUBRIK}>Ny verifikation</h4>
                <AndraVer userId={userId} onStang={() => setNyVer(false)} onSparad={async () => { setNyVer(false); await ladda(); }}
                  v={{ id: '', kalla: 'manuell', underlagId: null, transaktionId: null, betalning: false, serie: 'M', nummer: '', datum: new Date().toISOString().slice(0, 10), text: '', summa: 0, balanserad: true, filnamn: null,
                    rader: [{ konto: '', kontonamn: '', belopp: 0, text: '' }, { konto: '', kontonamn: '', belopp: 0, text: '' }] }} />
              </div>
            )}
            {/* Det som inte är bokfört står överst. Innan verifikationerna hämtats går det inte att veta vad det är. */}
            {verifs !== null && (utanVer.length > 0 || gamlaUtanVer.length > 0) && (
              <div className="mb-6">
                <h3 className={RUBRIK}>Inte bokförda än <span className="font-normal text-slate-500">(klara i Flöde men utan verifikation)</span></h3>
                <Lista rader={utanVer.filter(passar)} gamla={gamlaUtanVer.filter(passarGammal)} tom="Inget matchar sökningen." />
              </div>
            )}
            {verifs !== null && utanVer.length + gamlaUtanVer.length > 0 && <h3 className={RUBRIK}>Bokförda</h3>}
            {verifs === null
              ? <p className="text-slate-500 text-sm">Hämtar verifikationerna…</p>
              : <VerLista verifs={verifs.filter(passarVer)} postPerTx={postPerTx} onAndrad={ladda}
                  tom={verifs.length ? 'Inget matchar sökningen.' : 'Inga verifikationer än.'} />}
          </>
        )}

        {vald === 'granska' && (
          <>
            {granskaRader.length + vantarRader.length > 0 && filterRad}
            {VYER.some((v) => v.id !== nuVy.id && v.antal > 0) && (
              <div role="group" aria-label="Visa" className="inline-flex rounded-lg bg-slate-200/70 p-1 mb-3">
                {VYER.filter((v) => v.antal > 0 || v.id === nuVy.id).map((v) => (
                  <button key={v.id} type="button" onClick={() => setGranskaVy(v.id)} aria-pressed={nuVy.id === v.id}
                    className={`text-sm rounded-md px-3.5 py-1.5 transition ${nuVy.id === v.id ? 'bg-white text-slate-900 font-medium shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>
                    {v.namn} <span className="ml-0.5 font-normal text-slate-500 tabular-nums">{v.antal}</span>
                  </button>
                ))}
              </div>
            )}
            {nuVy.om && nuVy.antal > 0 && <p className="text-sm text-slate-600 mb-3 max-w-[75ch]">{nuVy.om}</p>}
            {nuVy.id === 'avgora' && filerAttGranska.length > 0 && (
              <div className="mb-5">
                <h3 className={RUBRIK}>Filer att titta på</h3>
                <div className={LISTA}>{filerAttGranska.map((f) => <FilKort key={f.id} fil={f} />)}</div>
              </div>
            )}
            {(granskaDelar[nuVy.id].length > 0 || !nuVy.antal) && (
              <>
                {nuVy.id === 'avgora' && filerAttGranska.length > 0 && <h3 className={RUBRIK}>Transaktioner</h3>}
                <Lista key={nuVy.id} rader={granskaDelar[nuVy.id]} granska={nuVy.id !== 'betalning'} tom={q || period.fran ? 'Inget matchar sökningen.' : nuVy.tom} />
              </>
            )}
            {(kontroller.length > 0 || anteckningar.length > 0) && (
              <details className="mt-6 text-sm group">
                <summary className="py-1 text-slate-600 hover:text-slate-900 cursor-pointer select-none list-none flex items-center gap-2">
                  <span className="text-slate-500 transition group-open:rotate-90">▸</span>
                  AI:ns anteckningar om underlagen
                  <span className="text-slate-500 tabular-nums">{kontroller.length + anteckningar.length}</span>
                </summary>
                <ul className="pt-1 pl-9 space-y-1.5 list-disc max-w-[90ch]">
                  {kontroller.map((k, i) => <li key={`k${i}`} className="text-amber-800">{k}</li>)}
                  {anteckningar.map((a, i) => <li key={`a${i}`} className="text-slate-700">{a}</li>)}
                </ul>
              </details>
            )}
          </>
        )}

        {vald === 'ovrigt' && (
          utanTransaktioner.length
            ? <div className={LISTA}>{utanTransaktioner.map((f) => <FilKort key={f.id} fil={f} />)}</div>
            : <Tomt text="Alla underlag gav verifikationer." />
        )}

        {vald === 'underlag' && (
          <div className={`bg-white border rounded-xl ${dragOver ? 'border-blue-500 ring-2 ring-blue-200' : 'border-slate-200'}`}
            onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragOver(true); } }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false); }}
            onDrop={(e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); setDragOver(false); laddaUpp([...e.dataTransfer.files]); }}>
            <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-200">
              <input value={filsok} onChange={(e) => setFilsok(e.target.value)} placeholder="Sök filnamn"
                className="flex-1 min-w-48 border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900 bg-white" />
              <input ref={filInput} type="file" multiple className="hidden" onChange={(e) => laddaUpp([...(e.target.files ?? [])])} />
              <button type="button" disabled={!!laddarUpp} onClick={() => filInput.current?.click()} title="Eller dra och släpp filer här" className={KNAPP}>
                {laddarUpp ? `Laddar upp${laddarUpp}` : '+ Ladda upp'}
              </button>
            </div>
            {startfel && <p className="px-4 py-2.5 text-sm text-red-700 whitespace-pre-line border-b border-slate-200">{startfel}</p>}
            {filer.length > 0 && (() => {
              // Markerar alla som syns, alltså de som matchar sökningen
              const allaValda = filer.every((u) => valda.includes(u.id));
              const ids = new Set(filer.map((u) => u.id));
              const nya = filer.filter((u) => nyttFranKunden(u) || nyaSet.has(u.id)).map((u) => u.id);
              const markerade = (underlag ?? []).filter((u) => valda.includes(u.id));
              const tx = markerade.reduce((n, u) => n + u.transaktioner, 0);
              const klarbara = markerade.filter((u) => nyttFranKunden(u) || nyaSet.has(u.id)).map((u) => u.id);
              // Appens filer skapas om av synken — de tas bort i appen
              const raderbara = markerade.filter((u) => u.sortering_orsak !== 'Skapat av kunden i appen').map((u) => u.id);
              const upptagen = startar || arkiverar || raderar || !!hanterar;
              const filord = (n: number) => `${n} ${n === 1 ? 'fil' : 'filer'}`;
              const medTx = tx ? ` och ${tx} ${tx === 1 ? 'transaktion' : 'transaktioner'}` : '';
              return (
                <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 min-h-[57px] px-4 py-2.5 text-sm border-b border-slate-200 ${valda.length ? 'bg-sky-50' : 'bg-slate-50'}`}>
                  <label className="flex items-center gap-3 font-medium text-slate-800 cursor-pointer select-none">
                    <input type="checkbox" checked={allaValda} className="w-4 h-4 accent-blue-600"
                      onChange={() => setValda((l) => (allaValda ? l.filter((id) => !ids.has(id)) : [...new Set([...l, ...ids])]))} />
                    {valda.length ? `${valda.length} markerade` : 'Markera alla'}
                  </label>
                  {!valda.length ? (
                    <>
                      {nya.length > 0 && nya.length < filer.length && (
                        <button type="button" onClick={() => setValda(nya)} className="text-blue-700 hover:underline">Markera {nya.length === 1 ? 'den nya' : `de ${nya.length} nya`}</button>
                      )}
                      <span className="ml-auto text-slate-500">Markera filer för att köra om, flytta eller radera dem</span>
                    </>
                  ) : bekrafta ? (
                    <span className="ml-auto flex items-center gap-3">
                      <span className="text-slate-800">
                        {bekrafta === 'arkiv' ? `Flytta ${filord(valda.length)} till arkivet?${tx ? ` ${tx} ${tx === 1 ? 'transaktion' : 'transaktioner'} tas bort.` : ''}`
                          : raderbara.length < valda.length ? `Radera ${filord(raderbara.length)}? De som kunden skapat i appen tas bort där och ligger kvar.` : `Radera ${filord(valda.length)}${medTx} för gott?`}
                      </span>
                      <button type="button" disabled={upptagen} onClick={() => (bekrafta === 'arkiv' ? flyttaTillArkivet(valda).catch(() => {}) : raderaFiler(raderbara))}
                        className="bg-red-600 hover:bg-red-700 text-white text-sm font-medium px-3.5 py-2 rounded-lg disabled:opacity-40">
                        {arkiverar ? 'Flyttar…' : raderar ? 'Raderar…' : bekrafta === 'arkiv' ? 'Ja, flytta' : 'Ja, radera'}
                      </button>
                      <button type="button" onClick={() => setBekrafta('')} className="text-slate-600 hover:underline">Avbryt</button>
                    </span>
                  ) : (
                    <span className="ml-auto flex flex-wrap items-center gap-2">
                      <button type="button" disabled={upptagen || !raderbara.length} onClick={() => setBekrafta('radera')} title={raderbara.length ? 'Raderar filerna och det som bokförts från dem' : 'Kunden har skapat dem i appen. De tas bort där.'}
                        className="text-slate-700 hover:text-red-700 px-2 py-2 disabled:opacity-40">Radera</button>
                      <button type="button" disabled={upptagen} onClick={() => (tx ? setBekrafta('arkiv') : flyttaTillArkivet(valda).catch(() => {}))}
                        title="Hör inte till bokföringen. Flyttas till personkortets arkiv, och det som lästs ut tas bort." className="text-slate-700 hover:text-slate-950 px-2 py-2 disabled:opacity-40">{arkiverar ? 'Flyttar…' : 'Till arkivet'}</button>
                      {klarbara.length > 0 && (
                        <button type="button" disabled={upptagen} onClick={() => markeraHanterade(klarbara)} title="Räknas som körda utan att köras"
                          className="text-slate-700 hover:text-slate-950 px-2 py-2 disabled:opacity-40">{hanterar ? 'Sparar…' : 'Räkna som klara'}</button>
                      )}
                      <span role="radiogroup" aria-label="Svarstid" className="flex rounded-lg bg-slate-200/70 p-1 ml-2">
                        {SVARSTIDER.map((v) => (
                          <button key={v.namn} type="button" role="radio" aria-checked={svarstid === v.id} title={v.title} disabled={upptagen} onClick={() => setSvarstid(v.id)}
                            className={`text-sm px-2.5 py-1 rounded-md whitespace-nowrap transition ${svarstid === v.id ? 'bg-white text-slate-900 font-medium shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>
                            {v.namn}{v.rabatt && <span className="ml-1 font-normal text-slate-500">{v.rabatt}</span>}
                          </button>
                        ))}
                      </span>
                      <button type="button" onClick={korValda} disabled={upptagen} className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-3.5 py-2 rounded-lg disabled:opacity-40">
                        {startar ? 'Skickar…' : `Kör om ${valda.length}`}
                      </button>
                    </span>
                  )}
                </div>
              );
            })()}
            <ul className="divide-y divide-slate-100">
              {filer.map((u) => (
                <li key={u.id}>
                  <label className={`grid grid-cols-[auto_minmax(0,1fr)_10rem_8rem_7rem] items-center gap-x-4 px-4 py-3 text-sm cursor-pointer ${valda.includes(u.id) ? 'bg-sky-50' : 'hover:bg-slate-50'}`}>
                    <input type="checkbox" checked={valda.includes(u.id)} className="w-4 h-4 accent-blue-600"
                      onChange={(e) => setValda((l) => (e.target.checked ? [...l, u.id] : l.filter((id) => id !== u.id)))} />
                    <span className="flex items-baseline gap-2 min-w-0">
                      <a href={filLank(u.id)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} title={u.namn ? `Kundens filnamn: ${u.file_name}` : 'Öppna filen'}
                        className={`truncate text-[15px] text-slate-900 hover:text-blue-700 hover:underline ${senastesUnderlag.has(u.id) ? 'font-semibold' : ''}`}>{visningsnamn(u)}</a>
                      {u.del_av && <span className="text-slate-500 shrink-0">sida</span>}
                    </span>
                    <span>
                      {u.id in hanterade ? (
                        <span className="text-slate-600">Klar{' '}
                          <button type="button" disabled={!!hanterar} onClick={(e) => { e.preventDefault(); e.stopPropagation(); angraHanterad(u.id); }} className="text-blue-700 hover:underline disabled:opacity-40">Ångra</button>
                        </span>
                      ) : vantarSvar.has(u.id) ? <span className="text-slate-600">Väntar på svar</span>
                        : nyttFranKunden(u) ? <span className="font-medium text-blue-700">Nytt från kunden</span>
                        : nyaSet.has(u.id) && <span className="font-medium text-blue-700">Ny</span>}
                    </span>
                    <span className="text-right text-slate-600 tabular-nums">{u.transaktioner > 0 && `${u.transaktioner} ${u.transaktioner === 1 ? 'transaktion' : 'transaktioner'}`}</span>
                    <span className="text-right text-slate-600 tabular-nums">{DAG.format(new Date(u.created_at))}</span>
                  </label>
                </li>
              ))}
              {!filer.length && <li className="px-4 py-4 text-sm text-slate-500">Inga underlag.</li>}
            </ul>
            {antalIArkivet > 0 && personKey && (
              <Link href={`/admin/person/${encodeURIComponent(personKey)}#filer`} className="block px-4 py-3 text-sm text-blue-700 hover:underline border-t border-slate-200">
                {antalIArkivet} {antalIArkivet === 1 ? 'fil' : 'filer'} som inte hör till bokföringen ligger i personkortets arkiv
              </Link>
            )}
          </div>
        )}

        {vald === 'bank' && bank?.kopplad && <BankFlik bank={bank} />}
      </div>
     </Pending.Provider>
     {regelverk && (
       <RegelverkRuta slag={regelverk.slag} nyckel={regelverk.nyckel} onStang={() => setRegelverk(null)} onSparad={ladda}
         onKorOm={regelverk.underlagId ? () => korOmFiler([regelverk.underlagId!]) : undefined} />
     )}
     </OppnaRegelverk.Provider>
     </Regler.Provider>
     </Kontoplan.Provider>
     </Bankrader.Provider>
     </Egna.Provider>
    </Atgarder.Provider>
  );
}

/** Var frågan till kunden står, i en mening. Att transaktionen väntar säger fliken den ligger i. */
function fragelage(info: PendingInfo): string | null {
  const dagarSedan = info.fragaSkickad ? dagar(info.fragaSkickad) : 0;
  const lage = info.svar ? `Kunden svarade: ${info.svar}`
    : info.fragaSkickad ? `Frågan skickades ${DAGEN.format(new Date(info.fragaSkickad))}${dagarSedan >= 7 ? `, inget svar på ${dagarSedan} dagar` : ''}`
    : info.utkast ? 'Frågan är inte skickad än' : null;
  return info.provadAt ? `${lage ? `${lage}. ` : ''}Prövad igen ${DAGEN.format(new Date(info.provadAt))}` : lage;
}

/**
 * Raden som syns ihopfälld, lika i alla listor: datum, vad det är, belopp och
 * högst en knapp. Allt annat ligger i det utfällda.
 */
function Radhuvud({ datum, titel, ny, belopp, knapp, medKnapp, oppen, onKlick, children }: {
  datum: string | null;
  titel: string;
  /** Med i den senaste körningen: fet, som olästa mejl. */
  ny?: boolean;
  belopp: React.ReactNode;
  knapp?: React.ReactNode;
  /** Håller plats för knappen, så att beloppen står i samma kolumn även på rader utan. */
  medKnapp?: boolean;
  oppen: boolean;
  onKlick: () => void;
  /** Raderna under titeln. */
  children?: React.ReactNode;
}) {
  return (
    <div role="button" tabIndex={0} aria-expanded={oppen} onClick={onKlick} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onKlick(); } }}
      className={`grid gap-x-4 items-start px-5 py-3.5 cursor-pointer select-none transition ${medKnapp ? 'grid-cols-[5.5rem_minmax(0,1fr)_auto_6rem]' : 'grid-cols-[5.5rem_minmax(0,1fr)_auto]'} ${oppen ? 'bg-sky-50' : 'hover:bg-slate-50'}`}>
      <span className="text-sm leading-6 tabular-nums text-slate-600">{datum || 'Utan datum'}</span>
      <div className="min-w-0">
        <p className={`text-[15px] leading-6 truncate text-slate-900 ${ny ? 'font-semibold' : ''}`}>{titel || 'Okänt'}</p>
        <div className="text-sm leading-5 text-slate-600 space-y-0.5">{children}</div>
      </div>
      <span className="text-[15px] leading-6 tabular-nums text-right whitespace-nowrap text-slate-900">{belopp}</span>
      {medKnapp && <span className="flex justify-end">{knapp}</span>}
    </div>
  );
}

/** Bankraderna som är kopplade till transaktionen, under dess underlag. Visas inte för kunder utan bank. */
function Banktransaktioner({ transaktionId }: { transaktionId: string | null | undefined }) {
  const alla = useContext(Bankrader);
  if (!alla || !transaktionId) return null;
  const rader = alla[transaktionId] ?? [];
  return (
    <div className="pt-1">
      <p className="text-slate-500">{rader.length > 1 ? `${rader.length} banktransaktioner` : 'Banktransaktion'}</p>
      {rader.length ? (
        <ul className="space-y-0.5">
          {rader.map((r) => (
            <li key={r.id} className="text-slate-700 break-words">
              <span className="tabular-nums">{r.datum}</span>
              {' · '}{r.motpart || r.text || 'Ingen text'}
              {' · '}<span className="tabular-nums whitespace-nowrap">{r.belopp > 0 ? '+' : '−'}{kr.format(Math.abs(r.belopp))} {r.valuta === 'SEK' ? 'kr' : r.valuta}</span>
              <span className="block text-sm text-slate-500">
                {[r.motpart && r.text.toLowerCase() !== r.motpart.toLowerCase() ? r.text : '', r.konto, r.osaker ? 'osäker matchning' : ''].filter(Boolean).join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      ) : <p className="text-slate-500">Ingen kopplad</p>}
    </div>
  );
}

/** Verifikationerna, nyast först, hundra åt gången. */
function VerLista({ verifs, postPerTx, onAndrad, tom }: { verifs: Verif[]; postPerTx: Map<string, Post>; onAndrad: () => Promise<void>; tom: string }) {
  const [oppen, setOppen] = useState<string | null>(null);
  const [visa, setVisa] = useState(VER_SIDA);
  if (!verifs.length) return <Tomt text={tom} />;
  return (
    <div>
      <div className={LISTA}>
        {verifs.slice(0, visa).map((v) => (
          <VerKort key={v.id} v={v} post={v.transaktionId ? postPerTx.get(v.transaktionId) : undefined}
            oppen={oppen === v.id} onKlick={() => setOppen((o) => (o === v.id ? null : v.id))} onAndrad={onAndrad} />
        ))}
      </div>
      {verifs.length > visa && (
        <button onClick={() => setVisa((n) => n + VER_SIDA)} className="w-full text-sm text-blue-700 hover:underline py-2">
          Visa {Math.min(VER_SIDA, verifs.length - visa)} till ({verifs.length - visa} kvar)
        </button>
      )}
    </div>
  );
}

/**
 * En verifikation. Flödes egna visar också AI:ns resonemang och filerna, från
 * transaktionen den bokfördes från. Alla går att ändra rad för rad.
 */
function VerKort({ v, post, oppen, onKlick, onAndrad }: { v: Verif; post?: Post; oppen: boolean; onKlick: () => void; onAndrad: () => Promise<void> }) {
  const a = useContext(Atgarder)!;
  const [lage, setLage] = useState<'' | 'andra' | 'radera' | 'anteckna'>('');
  const [fel, setFel] = useState('');
  const [raderar, setRaderar] = useState(false);
  const t = post?.t;
  const k = t?.kontering;
  const titel = t ? (t.motpart || t.beskrivning || v.text) : v.text;
  const filer = post?.filer ?? (v.underlagId ? [{ id: v.underlagId, namn: v.filnamn ?? 'Fil' }] : []);
  const kalla = KALLA[v.kalla] ?? v.kalla;

  async function radera() {
    setRaderar(true);
    setFel('');
    try {
      // Flödes egen: transaktionen tas bort med verifikationen, annars bokförs den igen
      if (post && !v.betalning) await a.radera(post.plats);
      else {
        const res = await fetch('/api/admin/verifikationer', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [v.id] }) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Verifikationen kunde inte raderas');
        await onAndrad();
      }
    } catch (err) {
      setFel(err instanceof Error ? err.message : String(err));
      setRaderar(false);
    }
  }

  return (
    <div>
      <Radhuvud datum={v.datum} titel={titel} ny={post?.ny} belopp={`${kr.format(omslutning(v))} kr`} oppen={oppen} onKlick={onKlick}>
        <p className="truncate">
          {[`${v.serie}${v.nummer}`, v.rader.filter((r) => !/^(19|26)/.test(r.konto)).slice(0, 2).map((r) => `${r.konto} ${r.kontonamn}`).join(', '),
            v.kalla !== 'ai' && `från ${kalla}`, v.betalning && 'betalning', t?.andrad && 'ändrad'].filter(Boolean).join(' · ')}
        </p>
        {!v.balanserad && <p className="text-red-700">Går inte jämnt ut</p>}
      </Radhuvud>

      {oppen && (
        <div className="px-5 py-5 space-y-5 text-sm leading-6">
          {lage === 'andra' ? (
            <AndraVer v={v} onStang={() => setLage('')} onSparad={async () => { setLage(''); await onAndrad(); }} />
          ) : (
            <div className="grid gap-x-10 gap-y-5 lg:grid-cols-2">
              <section>
                <h4 className={RUBRIK}>Verifikation {v.serie}{v.nummer}</h4>
                {v.text && v.text !== titel && <p className="text-slate-600 mb-1">{v.text}</p>}
                <VerRader rader={v.rader} underlagId={post?.underlagId} />
              </section>
              <section className="text-slate-600 space-y-1">
                {k && (
                  <>
                    <h4 className={RUBRIK}>Vad det gäller</h4>
                    <p className="text-slate-700 leading-relaxed">{k.motivering}</p>
                  </>
                )}
                {filer.length > 0 && (
                  <div className="pt-1">
                    <p className="text-slate-500">{filer.length === 1 ? 'Underlag' : `${filer.length} underlag`}</p>
                    <ul className="space-y-0.5">
                      {filer.map((f) => <li key={f.id}><a href={filLank(f.id)} target="_blank" rel="noreferrer" className="text-blue-700 hover:underline break-all">{f.namn}</a></li>)}
                    </ul>
                  </div>
                )}
                <Banktransaktioner transaktionId={v.transaktionId} />
              </section>
            </div>
          )}
          {t && k && lage !== 'andra' && <Beslutslogg t={t} fil={filer[0]} v={v} />}

          {lage === 'anteckna' && post && <Anteckna post={post} onStang={() => setLage('')} />}
          {fel && <p className="text-sm text-red-600">{fel}</p>}

          {!lage && (
            <div className="flex flex-wrap items-center gap-2.5 pt-4 border-t border-slate-200">
              <button onClick={() => setLage('andra')} className={KNAPP}>Ändra</button>
              {post && <button onClick={() => setLage('anteckna')} className={KNAPP}>Anteckna och kör om</button>}
              <button onClick={() => setLage('radera')} className="ml-auto text-sm text-slate-600 hover:text-red-700 px-2">Radera</button>
            </div>
          )}
          {lage === 'radera' && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg bg-red-50 border border-red-200 px-3 py-2">
              <span className="text-red-800 text-sm flex-1">Verifikationen tas bort ur bokföringen{post && !v.betalning ? ', med transaktionen Flöde läste ut' : ''}. Det går inte att ångra.</span>
              <button onClick={radera} disabled={raderar} className="text-sm font-medium text-white bg-red-600 hover:bg-red-700 px-3 py-1.5 rounded-lg disabled:opacity-40">{raderar ? 'Raderar…' : 'Ja, radera'}</button>
              <button onClick={() => setLage('')} className="text-sm text-slate-600 hover:underline">Avbryt</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * AI:n skriver loggen innan systemet matchat fakturan mot banken och innan
 * kunden svarat, så där står att betaldagen saknas. Vet vi betaldagen nu byts
 * det steget mot det som avgjorde datumet. `v` är verifikationen, när den finns.
 */
function medBetalningen(t: Tx, v: Verif | undefined, bank: Banktransaktion[]): Loggsteg[] {
  const logg = t.kontering?.logg ?? [];
  if (!logg.length || t.uppgifter?.betaldatum || !/faktura/i.test(String(t.uppgifter?.dokumenttyp ?? ''))) return logg;
  const betalningar = bank.filter((b) => b.betalar);
  const rad = v ? betalningar.find((b) => b.datum === v.datum) : betalningar.length === 1 ? betalningar[0] : undefined;
  const svar = !rad && !!v?.betaldatum && v.betaldatum === v.datum;
  if (!rad && !svar) return logg;
  // AI:n hittade samma betalning själv
  if (rad && logg.some((l) => l.kalla === 'Banken' && l.uppgift.includes(rad.datum))) return logg;
  const vantade = (l: Loggsteg) => l.steg === 'Tidpunkt' && /betal|förfall|autogiro|avvakta|debiter/i.test(`${l.uppgift} ${l.beslut}`);
  const nytt: Loggsteg = {
    steg: 'Tidpunkt',
    kalla: rad ? 'Banken, matchad av systemet' : 'Kundens svar',
    uppgift: rad ? `${kr.format(Math.abs(rad.belopp))} ${rad.valuta === 'SEK' ? 'kr' : rad.valuta} ${rad.belopp > 0 ? 'in på' : 'ut från'} kontot ${rad.datum}` : `Betald ${v!.datum}`,
    beslut: [v ? 'Bokförd på betaldagen.' : 'Bokförs på betaldagen när den är godkänd.', rad?.osaker ? 'Osäker matchning.' : '', rad?.kommentar ? `${rad.kommentar.replace(/\.$/, '')}.` : ''].filter(Boolean).join(' '),
    konto: '',
    regler: [...new Set(logg.filter(vantade).flatMap((l) => l.regler))],
  };
  const plats = logg.findIndex(vantade);
  return plats < 0 ? [...logg, nytt] : logg.flatMap((l, i) => (i === plats ? [nytt] : vantade(l) ? [] : [l]));
}

const LOGG_NYCKEL = 'flode-beslutslogg';

/**
 * AI:ns beslut ett för ett: det som stod på underlaget, vad det ledde till, och
 * kontot och reglerna det bygger på. Regeln fälls ut när man klickar på den.
 * Körningar från före loggen har bara reglerna.
 */
function Beslutslogg({ t, fil, v }: { t: Tx; fil?: { id: string; namn: string }; v?: Verif }) {
  const bankrader = useContext(Bankrader);
  const kontoplan = useContext(Kontoplan);
  const regler = useContext(Regler);
  const oppna = useContext(OppnaRegelverk);
  /** Regeln som är utfälld, som "steg:regel". */
  const [oppen, setOppen] = useState('');
  /** Loggen är lång och öppnas vid behov. Den som vill ha den framme öppnar den en gång, sedan står den öppen. */
  const [visas, setVisas] = useState(() => { try { return localStorage.getItem(LOGG_NYCKEL) === 'oppen'; } catch { return false; } });
  const k = t.kontering!;
  const logg = medBetalningen(t, v, (t.transaktionId && bankrader?.[t.transaktionId]) || []);
  if (!logg.length && !k.regler.length && !t.antaganden) return null;

  const knappar = (i: number, ids: string[]) => ids.map((id) => {
    const nyckel = `${i}:${id}`;
    return (
      <button key={id} type="button" onClick={() => setOppen(oppen === nyckel ? '' : nyckel)} aria-expanded={oppen === nyckel}
        className={`text-sm rounded-full px-2 py-0.5 border whitespace-nowrap ${oppen === nyckel ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-300 text-slate-600 hover:border-blue-400 hover:text-blue-700'}`}>
        {id}
      </button>
    );
  });
  const regeltext = (i: number, ids: string[]) => ids.filter((id) => oppen === `${i}:${id}`).map((id) => {
    const r = regler[id === 'Leverantörsdatabasen' ? t.vat_nummer.replace(/\s/g, '') : id];
    return (
      <div key={id} className="mt-2 rounded-lg bg-blue-50 px-3 py-2 text-sm text-slate-700 leading-relaxed">
        <p className="font-medium text-slate-800">{id}{r?.villkor && `: ${r.villkor}`}</p>
        <p className="mt-0.5 whitespace-pre-line">{r?.regel ?? 'Texten finns inte längre i regelverket.'}</p>
        {r && <button type="button" onClick={() => oppna(r.slag, r.nyckel, fil?.id)} className="mt-1.5 font-medium text-blue-700 hover:underline">Ändra</button>}
      </div>
    );
  });

  return (
    <details open={visas} className="group"
      onToggle={(e) => { const o = e.currentTarget.open; setVisas(o); try { localStorage.setItem(LOGG_NYCKEL, o ? 'oppen' : 'stangd'); } catch { /* bara för den här gången */ } }}>
      <summary className="w-fit cursor-pointer select-none list-none flex items-center gap-2 py-1 font-medium text-blue-700 hover:underline">
        <span className="text-slate-400 transition group-open:rotate-90" aria-hidden>▸</span>
        {logg.length ? 'Så tänkte AI:n, steg för steg' : 'Reglerna AI:n följde'}{t.andrad ? ' (innan ni ändrade)' : ''}
      </summary>
      <div className="pt-2">
      {logg.length > 0 ? (
        <ol className="border border-slate-200 rounded-lg divide-y divide-slate-200">
          {logg.map((l, i) => (
            <li key={i} className="px-3 py-2.5">
              <div className="grid gap-x-4 gap-y-1.5 md:grid-cols-[5rem_minmax(0,1fr)_minmax(0,1fr)_12.5rem]">
                <p className="text-sm font-medium text-slate-500 md:pt-0.5">{i + 1}. {l.steg}</p>
                <div>
                  <p className="text-slate-800">{l.uppgift}</p>
                  {l.kalla === 'Underlaget' && fil
                    ? <a href={filLank(fil.id)} target="_blank" rel="noreferrer" className="text-sm text-blue-700 hover:underline">Underlaget</a>
                    : <p className="text-sm text-slate-500">{l.kalla}</p>}
                </div>
                <p className="text-slate-700">{l.beslut}</p>
                <div className="flex flex-wrap items-start content-start gap-1">
                  {l.konto && <KontoLank konto={l.konto} underlagId={fil?.id} className="text-sm text-left rounded-lg bg-slate-100 text-slate-800 px-2 py-0.5">{l.konto} {kontoplan[l.konto]}</KontoLank>}
                  {knappar(i, l.regler)}
                </div>
              </div>
              {regeltext(i, l.regler)}
            </li>
          ))}
        </ol>
      ) : k.regler.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-1">{knappar(0, k.regler)}</div>
          {regeltext(0, k.regler)}
        </>
      )}
      {t.antaganden && <p className="text-slate-600 mt-1.5">Antaganden: {t.antaganden}</p>}
      </div>
    </details>
  );
}

/** Ett konto som öppnas för ändring när man klickar på det. Konton utanför vår kontoplan (SIE) är vanlig text. */
function KontoLank({ konto, underlagId, className = '', children }: { konto: string; underlagId?: string; className?: string; children: React.ReactNode }) {
  const finns = konto in useContext(Kontoplan);
  const oppna = useContext(OppnaRegelverk);
  if (!finns) return <span className={className}>{children}</span>;
  return <button type="button" onClick={() => oppna('konto', konto, underlagId)} title="Visa och ändra kontot" className={`${className} hover:text-blue-700 hover:underline`}>{children}</button>;
}

/** Raderna med debet och kredit i var sin kolumn, och summan under. */
function VerRader({ rader, underlagId }: { rader: { konto: string; kontonamn: string; belopp: number }[]; /** Filen Flöde bokförde dem från. */ underlagId?: string }) {
  const debet = rader.reduce((s, r) => s + (r.belopp > 0 ? r.belopp : 0), 0);
  const kredit = rader.reduce((s, r) => s + (r.belopp < 0 ? -r.belopp : 0), 0);
  return (
    <table className="w-full tabular-nums text-slate-700 [&_td]:py-0.5">
      <thead><tr className="text-slate-500"><th className="text-left font-normal pr-3">Konto</th><th /><th className="text-right font-normal pr-3">Debet</th><th className="text-right font-normal">Kredit</th></tr></thead>
      <tbody>
        {rader.map((r, i) => (
          <tr key={i}>
            <td className="pr-3"><KontoLank konto={r.konto} underlagId={underlagId} className="text-slate-800">{r.konto}</KontoLank></td>
            <td className="pr-3">{r.kontonamn}</td>
            <td className="pr-3 text-right">{r.belopp > 0 ? kr.format(r.belopp) : ''}</td>
            <td className="text-right">{r.belopp < 0 ? kr.format(-r.belopp) : ''}</td>
          </tr>
        ))}
        <tr className="border-t border-slate-200 text-slate-500">
          <td colSpan={2} />
          <td className="pr-3 text-right">{kr.format(debet)}</td>
          <td className="text-right">{kr.format(kredit)}</td>
        </tr>
      </tbody>
    </table>
  );
}

/** Ändra datum, text och rader. Sparas först när debet och kredit går jämnt ut. */
function AndraVer({ v, userId, onStang, onSparad }: { v: Verif; /** Ny verifikation: kunden den läggs in hos. */ userId?: string; onStang: () => void; onSparad: () => Promise<void> }) {
  type R = { konto: string; debet: string; kredit: string };
  const tal = (n: number) => (n ? String(n).replace('.', ',') : '');
  const [datum, setDatum] = useState(v.datum);
  const [text, setText] = useState(v.text);
  const [rader, setRader] = useState<R[]>(v.rader.map((r) => ({ konto: r.konto, debet: r.belopp > 0 ? tal(r.belopp) : '', kredit: r.belopp < 0 ? tal(-r.belopp) : '' })));
  const [sparar, setSparar] = useState(false);
  const [fel, setFel] = useState('');
  const las = (s: string) => Number(s.replace(/\s/g, '').replace(',', '.')) || 0;
  const belopp = (r: R) => Math.round((las(r.debet) - las(r.kredit)) * 100) / 100;
  const diff = Math.round(rader.reduce((s, r) => s + belopp(r), 0) * 100) / 100;
  const ifylld = rader.filter((r) => belopp(r) !== 0).length >= 2;
  const namn = new Map(v.rader.map((r) => [r.konto, r.kontonamn]));
  const satt = (i: number, f: Partial<R>) => setRader((l) => l.map((r, j) => (j === i ? { ...r, ...f } : r)));

  async function spara() {
    setSparar(true);
    setFel('');
    try {
      const res = await fetch('/api/admin/verifikationer', {
        method: userId ? 'POST' : 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...(userId ? { userId } : { id: v.id }), datum, text, rader: rader.map((r) => ({ konto: r.konto.trim(), belopp: belopp(r) })) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Verifikationen kunde inte sparas');
      await onSparad();
    } catch (err) {
      setFel(err instanceof Error ? err.message : String(err));
      setSparar(false);
    }
  }

  const falt = 'min-w-0 border border-slate-300 rounded-lg px-2 py-1 text-sm text-slate-900 bg-white';
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <input type="date" value={datum} onChange={(e) => setDatum(e.target.value)} className={falt} />
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Text, t.ex. vad affären gäller" className={`${falt} flex-1 min-w-48`} />
      </div>
      <table className="w-full text-sm">
        <thead><tr className="text-sm text-slate-500"><th className="text-left font-normal">Konto</th><th className="hidden sm:table-cell" /><th className="text-right font-normal">Debet</th><th className="text-right font-normal">Kredit</th><th /></tr></thead>
        <tbody>
          {rader.map((r, i) => (
            <tr key={i}>
              <td className="py-0.5 pr-2 w-20 sm:w-24"><input value={r.konto} onChange={(e) => satt(i, { konto: e.target.value })} inputMode="numeric" className={`${falt} w-full sm:w-20 tabular-nums`} /></td>
              <td className="hidden sm:table-cell py-0.5 pr-2 text-sm text-slate-500 truncate">{namn.get(r.konto.trim()) ?? ''}</td>
              <td className="py-0.5 pr-2 sm:w-32"><input value={r.debet} onChange={(e) => satt(i, { debet: e.target.value, kredit: e.target.value ? '' : r.kredit })} inputMode="decimal" className={`${falt} w-full sm:w-28 text-right tabular-nums`} /></td>
              <td className="py-0.5 pr-2 sm:w-32"><input value={r.kredit} onChange={(e) => satt(i, { kredit: e.target.value, debet: e.target.value ? '' : r.debet })} inputMode="decimal" className={`${falt} w-full sm:w-28 text-right tabular-nums`} /></td>
              <td className="py-0.5 w-6"><button type="button" onClick={() => setRader((l) => l.filter((_, j) => j !== i))} title="Ta bort raden" className="text-slate-400 hover:text-red-600">×</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => setRader((l) => [...l, { konto: '', debet: '', kredit: '' }])} className="text-sm text-blue-700 hover:underline">+ Rad</button>
        {ifylld && <span className={`text-sm ${diff ? 'text-red-600' : 'text-emerald-700'}`}>{diff ? `Skiljer ${kr.format(Math.abs(diff))} kr` : 'Går jämnt ut'}</span>}
        <span className="ml-auto flex items-center gap-2">
          <button onClick={onStang} className="text-sm text-slate-600 hover:underline">Avbryt</button>
          <button onClick={spara} disabled={sparar || diff !== 0 || !ifylld} className="text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 px-3 py-1.5 rounded-lg disabled:opacity-40">{sparar ? 'Sparar…' : 'Spara'}</button>
        </span>
      </div>
      {fel && <p className="text-sm text-red-600">{fel}</p>}
      {v.kalla === 'ai' && <p className="text-sm text-slate-500">Körs filen om i Flöde ersätts verifikationen med det Flöde kommer fram till.</p>}
    </div>
  );
}

function Tomt({ text }: { text: string }) {
  return <p className="bg-white border border-dashed border-slate-300 rounded-xl px-4 py-8 text-center text-sm text-slate-500">{text}</p>;
}

/** Raderna, en i taget utfälld. Möjliga dubbletter står ihop. */
function Lista({ rader, gamla = [], granska = false, tom }: { rader: Rad[]; gamla?: GammalPost[]; granska?: boolean; tom: string }) {
  const [oppen, setOppen] = useState<string | null>(null);
  if (!rader.length && !gamla.length) return <Tomt text={tom} />;
  const vaxla = (nyckel: string) => setOppen((o) => (o === nyckel ? null : nyckel));
  const kort = (p: Post) => (
    <TxKort key={p.nyckel} post={p} granska={granska && !arKlar(p.t)} oppen={oppen === p.nyckel} onKlick={() => vaxla(p.nyckel)} />
  );
  // Flödes egna och det gamla flödets transaktioner i samma lista, nyast först
  const kortlista = [
    ...rader.map((r) => ({
      datum: r[0].t.datum ?? '',
      el: r.length === 1 ? kort(r[0]) : (
        <div key={r[0].nyckel}>
          <p className="px-5 py-2 text-sm font-medium text-amber-900 bg-amber-50">Möjlig dubblett: de här {r.length} raderna kan vara samma affär</p>
          <div className="divide-y divide-slate-100">{r.map(kort)}</div>
        </div>
      ),
    })),
    ...gamla.map((p) => ({
      datum: p.g.datum ?? '',
      el: <GammalKort key={`gammal|${p.g.id}`} post={p} oppen={oppen === `gammal|${p.g.id}`} onKlick={() => vaxla(`gammal|${p.g.id}`)} />,
    })),
  ].sort((a, b) => b.datum.localeCompare(a.datum));
  return <div className={LISTA}>{kortlista.map((k) => k.el)}</div>;
}

/**
 * En transaktion från det gamla flödet. Den har ingen plats i någon körning,
 * så den går inte att godkänna eller redigera här — bara att köra om filen i Flöde.
 */
function GammalKort({ post: { g, filer }, oppen, onKlick }: { post: GammalPost; oppen: boolean; onKlick: () => void }) {
  const a = useContext(Atgarder)!;
  const [startar, setStartar] = useState(false);
  const [fel, setFel] = useState('');
  const [skriver, setSkriver] = useState(false);
  const egen = useContext(Egna)[g.id];
  const konton = gamlaKonton(g);
  const status = g.bokfort.length ? 'Bokförd' : g.vald ? 'Byråns val' : g.forslag.length ? 'Förslag' : '';

  async function korOm() {
    setStartar(true);
    setFel('');
    try {
      await a.korOmFil(g.underlagId);
    } catch (err) {
      setFel(err instanceof Error ? err.message : String(err));
      setStartar(false);
    }
  }

  return (
    <div>
      <Radhuvud datum={g.datum} titel={g.motpart || g.beskrivning || ''} belopp={<Belopp t={g} />} oppen={oppen} onKlick={onKlick}>
        <p className="truncate">{[konton.length ? `${konton.join(', ')}${status ? ` (${status.toLowerCase()})` : ''}` : 'Inte konterad', 'från det gamla flödet', g.dublett && 'dubblett'].filter(Boolean).join(' · ')}</p>
        {egen && !oppen && <p className="truncate">Anteckning: {egen}</p>}
      </Radhuvud>
      {oppen && (
        <div className="px-5 py-5 space-y-5 text-sm leading-6">
          <p className="text-slate-600">
            Läst av det gamla flödet och aldrig körd i Flöde. Kör om filen här för att få den konterad, dubblettkollad och bokförd som de andra.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            <section>
              <h4 className={RUBRIK}>Kontering i gamla flödet</h4>
              {g.bokfort.length > 0 && <p className="text-slate-700">Bokförd på {g.bokfort.join(', ')}</p>}
              {g.vald && <p className="text-slate-700">Byråns val: {g.vald}</p>}
              {g.forslag.map((f, i) => (
                <p key={i} className="flex items-center gap-2 text-slate-700">
                  <Prick omdome={f.omdome} />
                  {f.konto ?? 'Inget konto'}{f.momssats !== null ? ` · ${f.momssats} % moms` : ''}
                  <span className="text-sm text-slate-500">{MODELL_NAMN[f.modell] ?? f.modell}</span>
                </p>
              ))}
              {!konton.length && <p className="text-slate-500 text-sm">Inte konterad</p>}
            </section>
            <section className="text-slate-600 space-y-0.5">
              <h4 className={RUBRIK}>Uppgifter</h4>
              {g.beskrivning && <p>{g.beskrivning}</p>}
              {g.moms ? <p>Moms {kr.format(g.moms)}</p> : null}
              <div className="pt-1">
                <p className="text-sm text-slate-500">{filer.length === 1 ? 'Underlag' : `${filer.length} underlag`}</p>
                <ul className="space-y-0.5">
                  {filer.map((f) => (
                    <li key={f.id}><a href={filLank(f.id)} target="_blank" rel="noreferrer" className="text-blue-700 hover:underline break-all">{f.namn}</a></li>
                  ))}
                </ul>
              </div>
              <Banktransaktioner transaktionId={g.id} />
            </section>
          </div>
          {egen && !skriver && <EgenAnteckningText text={egen} />}
          {skriver && <EgenAnteckning transaktionId={g.id} onStang={() => setSkriver(false)} />}
          {!skriver && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button onClick={korOm} disabled={startar} className={KNAPP}>
                {startar ? 'Skickar…' : 'Kör filen i Flöde'}
              </button>
              <button onClick={() => setSkriver(true)} className={KNAPP}>
                {egen ? 'Ändra anteckning' : 'Anteckning'}
              </button>
              {fel && <span className="text-sm text-red-600">{fel}</span>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Prick({ omdome }: { omdome: string | undefined }) {
  const o = omdome ? OMDOME[omdome] : null;
  return <span className={`inline-block w-2 h-2 rounded-full shrink-0 ${o?.prick ?? 'bg-slate-300'}`} title={o?.text} />;
}

function Belopp({ t }: { t: Pick<Tx, 'riktning' | 'belopp' | 'valuta'> }) {
  return (
    <span className={t.riktning === 'in' && t.belopp ? 'text-emerald-700' : 'text-slate-900'}>
      {!t.belopp ? '' : t.riktning === 'in' ? '+' : '−'}{kr.format(t.belopp)}{t.valuta !== 'SEK' ? ` ${t.valuta}` : ''}
    </span>
  );
}

/** En transaktion: sammanfattning, och allt annat när man klickar på den. */
function TxKort({ post: p, granska, oppen, onKlick }: { post: Post; granska: boolean; oppen: boolean; onKlick: () => void }) {
  const a = useContext(Atgarder)!;
  const { t } = p;
  const k = t.kontering;
  const kopplad = arKopplad(t);
  const [sparar, setSparar] = useState(false);
  const [godkannFel, setGodkannFel] = useState('');
  const fraga = granska ? fragan(t) : null;
  const kanGodkanna = !kopplad && k?.omdome === 'gul' && !t.godkand;
  const pending = useContext(Pending);
  const vantar = granska && t.transaktionId ? pending[t.transaktionId] : undefined;
  const egna = useContext(Egna);
  const egen = t.transaktionId ? egna[t.transaktionId] : undefined;

  async function godkann(val: boolean) {
    setSparar(true);
    setGodkannFel('');
    try { await a.godkann(p.plats, val); } catch (err) { setGodkannFel(err instanceof Error ? err.message : String(err)); } finally { setSparar(false); }
  }

  const kontona = k ? new Set([k.konto, ...(k.momsdelar ?? []).map((d) => d.konto)].filter(Boolean)).size : 0;
  return (
    <div>
      <Radhuvud datum={t.datum} titel={t.motpart || t.beskrivning || ''} ny={p.ny} belopp={<Belopp t={t} />} oppen={oppen} onKlick={onKlick} medKnapp={(granska || kanGodkanna) && !vantar}
        knapp={kanGodkanna && !vantar && !oppen && (
          <button type="button" onClick={(e) => { e.stopPropagation(); godkann(true); }} disabled={sparar}
            className="-my-0.5 text-sm font-medium text-emerald-800 bg-white border border-emerald-600 hover:bg-emerald-600 hover:text-white rounded-lg px-3 py-1 disabled:opacity-40">
            {sparar ? 'Sparar…' : 'Godkänn'}
          </button>
        )}>
        <p className="truncate">
          {kopplad ? 'Fanns redan i bokföringen' : [
            k?.konto ? `${k.konto} ${k.kontonamn}${kontona > 1 ? ` och ${kontona - 1} ${kontona === 2 ? 'konto' : 'konton'} till` : ''}` : 'Inget konto valt',
            k?.konto && kontona < 2 && (k.momssats || k.omvand ? `${momsText(k.momssats, k.momsdelar, k.omvand)} moms` : 'utan moms'),
            t.godkand && 'godkänd', t.andrad && 'ändrad', !granska && t.omkord?.lost && 'löst med kundens svar',
          ].filter(Boolean).join(' · ')}
        </p>
        {!oppen && fraga && <p className="text-amber-800 line-clamp-2">{fraga}</p>}
        {vantar && fragelage(vantar) && <p>{fragelage(vantar)}</p>}
        {egen && !oppen && <p className="truncate">Anteckning: {egen}</p>}
        {godkannFel && <p className="text-red-700">{godkannFel}</p>}
      </Radhuvud>
      {oppen && <TxDetaljer post={p} onAngra={t.godkand ? () => godkann(false) : undefined}
        onGodkann={kanGodkanna ? () => godkann(true) : undefined} sparar={sparar} />}
    </div>
  );
}

/** Det utfällda: vad som ska avgöras, bokföringen och underlaget, och sist åtgärderna. */
function TxDetaljer({ post: p, onAngra, onGodkann, sparar }: { post: Post; onAngra?: () => void; onGodkann?: () => void; sparar: boolean }) {
  const a = useContext(Atgarder)!;
  const { t, gammal } = p;
  const k = t.kontering;
  const kopplad = arKopplad(t);
  const [lage, setLage] = useState<'' | 'anteckna' | 'redigera' | 'radera' | 'egen'>('');
  const kanRedigera = !!t.transaktionId && !kopplad && t.dublett.status !== 'dublett';
  const egna = useContext(Egna);
  const egen = t.transaktionId ? egna[t.transaktionId] : undefined;
  const kanRadera = !!t.transaktionId && !kopplad;
  const gamla = gammal ? gamlaKonton(gammal) : [];
  const nyaKonton = k ? [...new Set([k.konto, ...(k.momsdelar ?? []).map((d) => d.konto)].filter((x): x is string => !!x))] : [];
  const skiljer = !!gammal && gamla.length > 0 && !!k?.konto && !nyaKonton.some((n) => gamla.includes(n));
  const flaggor = (k?.flaggor ?? []).filter((f) => f.typ !== 'saknas');
  const betalvag = k?.motkonto ? `${motkontoText(k.motkonto)} (${k.motkonto})`
    : !t.uppgifter?.betalt_via ? '' : t.uppgifter.betalt_via !== 'privat' ? 'Företagskontot' : t.riktning === 'in' ? 'Till privat konto' : 'Betalt privat';

  return (
    <div className="px-5 py-5 space-y-5 text-sm leading-6 bg-white">
      {t.kopplad && <p className={kopplad ? 'text-slate-600' : 'text-amber-800'}>{t.kopplad}</p>}

      {(flaggor.length > 0 || t.saknas.length > 0 || t.dublett.status !== 'unik' || t.fel) && (
        <section className="rounded-lg bg-amber-50 px-4 py-3 space-y-1 text-amber-950 max-w-[90ch]">
          {t.fel && <p className="text-red-700">{t.fel}</p>}
          {flaggor.map((f, i) => <p key={i} className={f.allvar === 'stopp' ? 'text-red-700' : ''}>{f.text}</p>)}
          {t.saknas.map((s, i) => <p key={`s${i}`}><span className="font-medium">Saknas: {s.vad}.</span> {s.varfor}</p>)}
          {t.dublett.status !== 'unik' && (
            <p className={t.dublett.status === 'dublett' ? 'text-red-700' : ''}>
              {t.dublett.status === 'dublett' ? 'Dubblett' : 'Kanske dubblett'} av {t.dublett.refText || 'okänd rad'}: {t.dublett.motivering}
            </p>
          )}
        </section>
      )}

      {k?.motivering && <p className="text-[15px] text-slate-900 max-w-[80ch]">{k.motivering}</p>}
      {t.omkord && (
        <p className="text-slate-600">
          Bokförd igen med kundens svar {DAGEN.format(new Date(t.omkord.at))}{t.omkord.lost ? '. Det räckte, och den bokfördes.' : '. Det räckte inte än.'}
        </p>
      )}

      <div className="grid gap-x-10 gap-y-5 lg:grid-cols-2">
        <section>
          <h4 className={RUBRIK}>Bokföring</h4>
          {t.verifikation ? (
            <>
              {t.faktura && <p className="text-slate-600">Fakturan {t.faktura.datum}</p>}
              <VerRader rader={t.verifikation} underlagId={p.underlagId} />
            </>
          ) : (
            <>
              {k?.konto && <p><KontoLank konto={k.konto} underlagId={p.underlagId} className="text-slate-900">{k.konto} {k.kontonamn}</KontoLank></p>}
              {!kopplad && <p className="text-slate-500">Ingen verifikation än</p>}
            </>
          )}
          {t.faktura && (
            <>
              <p className="text-slate-600 mt-3">Betalningen {t.faktura.betalning.datum}</p>
              <VerRader rader={t.faktura.betalning.rader} underlagId={p.underlagId} />
            </>
          )}
          {k?.konto && <p className="mt-1.5 text-slate-600">{[nyaKonton.length < 2 && `Moms ${momsText(k.momssats, k.momsdelar, k.omvand)}`, betalvag].filter(Boolean).join(' · ')}</p>}
          {!arKlar(t) && (t.preliminara?.length ?? 0) > 0 && (
            <div className="mt-4">
              <h4 className={RUBRIK}>Kan också bli</h4>
              <ul>
                {t.preliminara!.map((pk) => (
                  <li key={pk.konto}><span className="text-slate-900">{pk.konto} {pk.kontonamn}</span>{pk.nar && <span className="text-slate-600">: {pk.nar}</span>}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
        <section className="text-slate-700">
          <h4 className={RUBRIK}>{p.filer.length === 1 ? 'Underlag' : `${p.filer.length} underlag`}</h4>
          <ul>
            {p.filer.map((f) => (
              <li key={f.id}><a href={filLank(f.id)} target="_blank" rel="noreferrer" className="text-blue-700 hover:underline break-words">{f.namn}</a></li>
            ))}
          </ul>
          {t.beskrivning && <p className="mt-1.5">{t.beskrivning}</p>}
          {t.moms ? <p>Moms på underlaget {kr.format(t.moms)}</p> : null}
          {t.kronor && t.valuta !== 'SEK' && <p>{kr.format(t.kronor.belopp)} kr (kurs {t.kronor.kurs})</p>}
          {t.vat_nummer && <p>VAT-nummer {t.vat_nummer}</p>}
          <Banktransaktioner transaktionId={t.transaktionId} />
          {gammal && (
            <p className={skiljer ? 'text-amber-800' : ''}>
              Förut bokförd på {gamla.join(', ') || 'inget konto'}{skiljer ? ', det skiljer sig' : ''}
            </p>
          )}
          {t.anteckning && <p className="whitespace-pre-line">Anteckning: {t.anteckning}</p>}
        </section>
      </div>

      {k && <Beslutslogg t={t} fil={p.filer[0]} />}
      {egen && lage !== 'redigera' && lage !== 'egen' && <EgenAnteckningText text={egen} />}

      {lage === 'anteckna' && <Anteckna post={p} onStang={() => setLage('')} />}
      {lage === 'redigera' && <Redigera post={p} onStang={() => setLage('')} />}
      {lage === 'egen' && t.transaktionId && <EgenAnteckning transaktionId={t.transaktionId} onStang={() => setLage('')} />}
      {lage === 'radera' && <Radera plats={p.plats} radera={a.radera} onStang={() => setLage('')} />}

      {!lage && (
        <div className="flex flex-wrap items-center gap-2.5 pt-4 border-t border-slate-200">
          {onGodkann && (
            <button onClick={onGodkann} disabled={sparar}
              className="text-sm font-medium text-white bg-emerald-600 hover:bg-emerald-700 px-5 py-2 rounded-lg disabled:opacity-40">
              {sparar ? 'Sparar…' : 'Godkänn'}
            </button>
          )}
          {kanRedigera && <button onClick={() => setLage('redigera')} className={KNAPP}>Redigera</button>}
          <button onClick={() => setLage('anteckna')} className={KNAPP}>Anteckna och kör om</button>
          {!kanRedigera && t.transaktionId && <button onClick={() => setLage('egen')} className={KNAPP}>{egen ? 'Ändra anteckning' : 'Anteckning'}</button>}
          {onAngra && <button onClick={onAngra} disabled={sparar} className="text-sm text-slate-600 hover:text-slate-900 px-2 disabled:opacity-40">Ångra godkännandet</button>}
          {kanRadera && <button onClick={() => setLage('radera')} className="ml-auto text-sm text-slate-600 hover:text-red-700 px-2">Radera</button>}
        </div>
      )}
    </div>
  );
}

/** Anteckning på en transaktion: skrivs in och filen körs om direkt. */
function Anteckna({ post: p, onStang }: { post: Post; onStang: () => void }) {
  const a = useContext(Atgarder)!;
  const [text, setText] = useState('');
  const [startar, setStartar] = useState(false);
  const [fel, setFel] = useState('');
  async function kor() {
    setStartar(true);
    setFel('');
    try {
      await a.korOm(text, p.underlagId, vilken(p.t));
      onStang();
    } catch (err) {
      setFel(err instanceof Error ? err.message : String(err));
      setStartar(false);
    }
  }
  return (
    <div className="space-y-2 rounded-lg border border-blue-200 bg-blue-50/40 p-3">
      <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={2}
        placeholder="Vad ska AI:n veta? T.ex. ”Det här är ett privat köp”"
        className="w-full border border-slate-300 rounded-lg px-2 py-1.5 text-sm text-slate-900 bg-white" />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <button onClick={kor} disabled={!text.trim() || startar} className="bg-blue-600 text-white font-medium px-3 py-1.5 rounded-lg disabled:opacity-40">
          {startar ? 'Skickar…' : 'Kör om med anteckningen'}
        </button>
        <button onClick={onStang} className="text-slate-500 hover:text-slate-800">Avbryt</button>
        <span className="text-slate-500">Hela filen körs om.</span>
        {fel && <span className="text-red-600">{fel}</span>}
      </div>
    </div>
  );
}

const tal = (x: string) => Number(x.replace(/\s/g, '').replace('−', '-').replace(',', '.'));
const somText = (n: number | null) => (n ? String(n).replace('.', ',') : '');

/**
 * Valen i momslistan. De fyra första är momssatser. 50 och Manuell är hur stor
 * del av momsen på 25 % som dras av — resten läggs på kontot, t.ex. billeasing.
 */
const MOMSVAL: [string, string][] = [['0', '0 %'], ['6', '6 %'], ['12', '12 %'], ['25', '25 %'], ['50', '50 %'], ['manuell', 'Manuell']];
const DELAR_AV_MOMSEN = ['50', 'manuell'];

/** En kontorad som den skrivs i formuläret. */
interface Kontorad { konto: string; val: string; /** Bara vid Manuell. */ procent: string; belopp: string; moms: string }

function tillKontorad(d: Momsdel): Kontorad {
  const del = d.momssats === 25 ? avdragsprocent(d) : 100;
  const val = del === 50 ? '50' : del !== 100 && Number.isInteger(del) ? 'manuell' : String(d.momssats);
  return { konto: d.konto ?? '', val, procent: val === 'manuell' ? String(del) : '', belopp: somText(d.belopp), moms: somText(d.moms) };
}

/** Betalkontot när kunden betalat som vanligt, ur verifikationen. */
function vanligtBetalkonto(t: Tx): string {
  if (t.kontering?.motkonto) return '';
  const egna = redigerbaraRader(t).map((d) => d.konto);
  return (t.faktura?.betalning.rader ?? t.verifikation ?? []).map((r) => r.konto)
    .filter((k) => k in BETALKONTON && !egna.includes(k)).at(-1) ?? '';
}

/**
 * Ändra datum, förklaring, motpart, belopp, betalkonto och kontona. Ett köp
 * kan ligga på flera konton, vart och ett med sin moms; momskontona räknas
 * fram när det bokförs. Sparas och bokförs direkt.
 */
function Redigera({ post: p, onStang }: { post: Post; onStang: () => void }) {
  const a = useContext(Atgarder)!;
  const kontoplan = useContext(Kontoplan);
  const { t } = p;
  const k = t.kontering;
  const egenFore = useContext(Egna)[t.transaktionId ?? ''] ?? '';
  const vanligt = vanligtBetalkonto(t);
  const [fore] = useState({
    datum: t.datum ?? '',
    beskrivning: t.beskrivning,
    motpart: t.motpart,
    belopp: somText(t.belopp),
    motkonto: k?.motkonto ?? vanligt,
  });
  const [raderFore] = useState(() => redigerbaraRader(t).map(tillKontorad));
  const [f, setF] = useState(fore);
  const [rader, setRader] = useState(raderFore);
  const [egen, setEgen] = useState(egenFore);
  const [sparar, setSparar] = useState(false);
  const [fel, setFel] = useState('');
  const satt = (falt: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [falt]: e.target.value }));
  // Ändras beloppet eller momsvalet räknas momsen om, tills den skrivs in för hand
  const sattRad = (i: number, falt: keyof Kontorad) => (e: { target: { value: string } }) =>
    setRader((l) => l.map((r, j) => (j !== i ? r : { ...r, ...(falt === 'konto' ? {} : { moms: '' }), [falt]: e.target.value })));

  const flera = rader.length > 1;
  const total = tal(f.belopp);
  const delbelopp = (r: Kontorad) => (flera ? tal(r.belopp) : total);
  const kvar = flera ? Math.round((total - rader.reduce((s, r) => s + tal(r.belopp), 0)) * 100) / 100 : 0;
  // Högst en krona är öresavrundning och läggs på det största kontot, som i resten av Flöde
  const garIhop = Math.abs(kvar) <= 1 / (t.kronor?.kurs || 1);
  const omvand = angivenOmvand(k);
  const utanBelopp = (r: Kontorad) => utanMomsbelopp(r.konto.trim(), r.konto.trim() === k?.konto ? omvand : null);
  const utanMoms = (r: Kontorad) => r.val === '0' || utanBelopp(r);
  const delAvMomsen = (r: Kontorad) => DELAR_AV_MOMSEN.includes(r.val);
  const sats = (r: Kontorad) => (delAvMomsen(r) ? 25 : Number(r.val));
  const procent = (r: Kontorad) => (r.val === 'manuell' ? (r.procent.trim() ? tal(r.procent) : NaN) : r.val === '50' ? 50 : 100);
  const raknadMoms = (r: Kontorad) => Math.round(momsI(delbelopp(r), sats(r)) * procent(r)) / 100;
  const motkonto = f.motkonto.trim();
  const betalfel = motkonto && !(motkonto in BETALKONTON) ? `${motkonto} är inget betalkonto` : '';
  // Bara ingående moms som står i beloppet kan dras av till en del
  const momsfel = rader.some((r) => delAvMomsen(r) && (utanBelopp(r) || harUtgaendeMoms(r.konto.trim()))) ? '50 % och Manuell går bara på köp med svensk moms'
    : rader.some((r) => !(procent(r) >= 0 && procent(r) <= 100)) ? 'Skriv en procent mellan 0 och 100' : '';

  function laggTill() {
    setRader((l) => {
      // Med ett konto står beloppet bara överst — det följer med in i raden
      const fore = l.length === 1 ? [{ ...l[0], belopp: f.belopp }] : l;
      return [...fore, { konto: '', val: String(sats(l[0])), procent: '', belopp: l.length === 1 ? '' : somText(kvar), moms: '' }];
    });
  }
  function taBort(i: number) {
    setRader((l) => {
      const ny = l.filter((_, j) => j !== i);
      // Det sista kontot tar hela beloppet, och då räknas momsen på det
      return ny.length === 1 && tal(ny[0].belopp) !== total ? [{ ...ny[0], belopp: f.belopp, moms: '' }] : ny;
    });
  }

  // Bara anteckningen ändrad: den sparas, men inget bokförs om
  const bokforingAndrad = JSON.stringify([f, rader]) !== JSON.stringify([fore, raderFore]);
  const egenAndrad = egen.trim() !== egenFore.trim();
  async function spara() {
    setSparar(true);
    setFel('');
    try {
      if (egenAndrad && t.transaktionId) await a.sparaAnteckning(t.transaktionId, egen);
      if (bokforingAndrad) {
        await a.redigera(p.plats, {
          datum: f.datum, beskrivning: f.beskrivning, motpart: f.motpart, belopp: total, motkonto: motkonto && motkonto !== vanligt ? motkonto : null,
          rader: rader.map((r) => ({
            konto: r.konto.trim(), momssats: sats(r), belopp: delbelopp(r), moms: utanMoms(r) ? null : r.moms.trim() ? tal(r.moms) : delAvMomsen(r) ? raknadMoms(r) : null,
          })),
        });
      }
      onStang();
    } catch (err) {
      setFel(err instanceof Error ? err.message : String(err));
      setSparar(false);
    }
  }
  const falt = 'min-w-0 border border-slate-300 rounded-lg px-2 py-1 text-sm text-slate-900 bg-white';
  const etikett = 'flex flex-col gap-0.5 text-sm text-slate-500';
  const momsbredd = rader.some((r) => r.val === 'manuell') ? '10rem' : '6rem';
  const kolumner = { gridTemplateColumns: flera ? `5.5rem minmax(0,1fr) ${momsbredd} minmax(0,1fr) 1.5rem` : `5.5rem ${momsbredd} minmax(0,1fr)` };
  return (
    <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/40 p-3">
      <div className="grid gap-2 grid-cols-2">
        <label className={`${etikett} col-span-2`}>Förklaring<input value={f.beskrivning} onChange={satt('beskrivning')} className={falt} /></label>
        <label className={etikett}>Datum<input type="date" value={f.datum} onChange={satt('datum')} className={falt} /></label>
        <label className={etikett}>Motpart<input value={f.motpart} onChange={satt('motpart')} className={falt} /></label>
        <label className={etikett}>Belopp{t.valuta !== 'SEK' ? ` (${t.valuta})` : ''}<input inputMode="decimal" value={f.belopp}
          onChange={(e) => { satt('belopp')(e); if (!flera) setRader((l) => l.map((r) => ({ ...r, moms: '' }))); }} className={`${falt} tabular-nums`} /></label>
        <div className="col-span-2 space-y-1">
          <datalist id="flode-konton">{Object.entries(kontoplan).map(([konto, namn]) => <option key={konto} value={konto}>{namn}</option>)}</datalist>
          <div className="grid gap-2 text-sm text-slate-500" style={kolumner} aria-hidden>
            <span>Konto</span>{flera && <span>Belopp inkl. moms</span>}<span>Moms</span><span>Moms kr</span>
          </div>
          {rader.map((r, i) => {
            const utan = utanMoms(r);
            const raknad = utan || !raknadMoms(r) ? '' : String(raknadMoms(r)).replace('.', ',');
            return (
              <div key={i}>
                <div className="grid gap-2 items-center" style={kolumner}>
                  <input aria-label="Konto" list="flode-konton" inputMode="numeric" value={r.konto} onChange={sattRad(i, 'konto')} placeholder="5400" className={`${falt} tabular-nums`} />
                  {flera && <input aria-label="Belopp inkl. moms" inputMode="decimal" value={r.belopp} onChange={sattRad(i, 'belopp')} className={`${falt} tabular-nums`} />}
                  <div className="flex items-center gap-1 min-w-0">
                    <select aria-label="Moms" value={r.val} onChange={sattRad(i, 'val')} className={`${falt} flex-1`}
                      title={delAvMomsen(r) ? 'Så stor del av momsen på 25 % dras av. Resten läggs på kontot.' : undefined}>
                      {MOMSVAL.map(([v, namn]) => <option key={v} value={v}>{namn}</option>)}
                    </select>
                    {r.val === 'manuell' && <><input aria-label="Procent av momsen" autoFocus={!r.procent} inputMode="decimal" value={r.procent} onChange={sattRad(i, 'procent')} className={`${falt} w-12 tabular-nums`} /><span className="text-sm text-slate-500">%</span></>}
                  </div>
                  <input aria-label="Moms kr" inputMode="decimal" value={utan ? '' : r.moms} placeholder={raknad} disabled={utan}
                    // Skrivs kronorna in för hand gäller de, inte procenten
                    onChange={(e) => setRader((l) => l.map((x, j) => (j !== i ? x : { ...x, moms: e.target.value, val: String(sats(x)), procent: '' })))}
                    className={`${falt} tabular-nums disabled:bg-slate-100`} />
                  {flera && <button type="button" onClick={() => taBort(i)} aria-label={`Ta bort ${r.konto || 'kontot'}`} title="Ta bort" className="text-slate-400 hover:text-red-600">×</button>}
                </div>
                {kontoplan[r.konto.trim()] && <p className="text-sm text-slate-500 truncate">{kontoplan[r.konto.trim()]}</p>}
              </div>
            );
          })}
          {/* Betalkontot tar hela beloppet, så det har ingen egen moms */}
          <datalist id="flode-betalkonton">{Object.entries(BETALKONTON).map(([konto, namn]) => <option key={konto} value={konto}>{namn}</option>)}</datalist>
          <div>
            <div className="grid gap-2 items-center" style={{ gridTemplateColumns: '5.5rem minmax(0,1fr)' }}>
              <input aria-label="Betalkonto" list="flode-betalkonton" inputMode="numeric" value={f.motkonto} onChange={satt('motkonto')} placeholder="1930" className={`${falt} tabular-nums`} />
              <span className="text-sm text-slate-500 tabular-nums">Betalkonto{total > 0 ? ` · ${t.riktning === 'ut' ? '−' : '+'}${kr.format(total)}` : ''}</span>
            </div>
            {kontoplan[motkonto] && <p className="text-sm text-slate-500 truncate">{kontoplan[motkonto]}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm pt-1">
            <button type="button" onClick={laggTill} className="font-medium text-blue-700 hover:underline">+ Lägg till konto</button>
            {momsfel && <span className="text-amber-700">{momsfel}</span>}
            {betalfel && <span className="text-amber-700">{betalfel}</span>}
            {!garIhop && <span className="text-amber-700 tabular-nums">{kvar > 0 ? `${kr.format(kvar)} kvar att fördela` : `${kr.format(-kvar)} för mycket`}</span>}
          </div>
        </div>
        <label className={`${etikett} col-span-2`}>
          Egen anteckning — bara för dig, AI:n läser den inte
          <textarea value={egen} onChange={(e) => setEgen(e.target.value)} rows={2} className={falt} placeholder="T.ex. Kolla med kunden i januari" />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <button onClick={spara} disabled={sparar || (!bokforingAndrad && !egenAndrad) || (bokforingAndrad && !(garIhop && !momsfel && !betalfel))} className="bg-blue-600 text-white font-medium px-3 py-1.5 rounded-lg disabled:opacity-40">
          {sparar ? 'Sparar…' : bokforingAndrad ? 'Spara och bokför' : 'Spara'}
        </button>
        <button onClick={onStang} className="text-slate-500 hover:text-slate-800">Avbryt</button>
        {fel && <span className="text-red-600">{fel}</span>}
      </div>
    </div>
  );
}

/** Den egna anteckningen i det utfällda kortet. */
function EgenAnteckningText({ text }: { text: string }) {
  return (
    <section className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
      <h4 className={RUBRIK}>Egen anteckning</h4>
      <p className="text-slate-700 whitespace-pre-wrap">{text}</p>
    </section>
  );
}

/** Bara den egna anteckningen, för kort som inte går att redigera (dubbletter, det gamla flödet). */
function EgenAnteckning({ transaktionId, onStang }: { transaktionId: string; onStang: () => void }) {
  const a = useContext(Atgarder)!;
  const fore = useContext(Egna)[transaktionId] ?? '';
  const [text, setText] = useState(fore);
  const [sparar, setSparar] = useState(false);
  const [fel, setFel] = useState('');
  async function spara() {
    setSparar(true);
    setFel('');
    try {
      await a.sparaAnteckning(transaktionId, text);
      onStang();
    } catch (err) {
      setFel(err instanceof Error ? err.message : String(err));
      setSparar(false);
    }
  }
  return (
    <div className="space-y-2 rounded-lg border border-blue-200 bg-blue-50/40 p-3">
      <label className="flex flex-col gap-0.5 text-sm text-slate-500">
        Egen anteckning — bara för dig, AI:n läser den inte
        <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="T.ex. Kolla med kunden i januari"
          className="border border-slate-300 rounded-lg px-2 py-1 text-sm text-slate-900 bg-white" />
      </label>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <button onClick={spara} disabled={sparar || text.trim() === fore.trim()} className="bg-blue-600 text-white font-medium px-3 py-1.5 rounded-lg disabled:opacity-40">
          {sparar ? 'Sparar…' : 'Spara'}
        </button>
        <button onClick={onStang} className="text-slate-500 hover:text-slate-800">Avbryt</button>
        {fel && <span className="text-red-600">{fel}</span>}
      </div>
    </div>
  );
}

function Radera({ plats, radera, onStang }: { plats: Plats; radera: (p: Plats) => Promise<void>; onStang: () => void }) {
  const [raderar, setRaderar] = useState(false);
  const [fel, setFel] = useState('');
  async function kor() {
    setRaderar(true);
    setFel('');
    try { await radera(plats); } catch (err) { setFel(err instanceof Error ? err.message : String(err)); setRaderar(false); }
  }
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm">
      <span className="text-red-800">Transaktionen och dess verifikation tas bort ur bokföringen.</span>
      <button onClick={kor} disabled={raderar} className="bg-red-600 text-white font-medium px-3 py-1.5 rounded-lg disabled:opacity-40">{raderar ? 'Raderar…' : 'Ja, radera'}</button>
      <button onClick={onStang} disabled={raderar} className="text-slate-500 hover:text-slate-800">Avbryt</button>
      {fel && <span className="text-red-600">{fel}</span>}
    </div>
  );
}

/** En fil under Utan transaktioner eller i Granska: varför den hamnade där, och att öppna, köra om eller arkivera den. */
function FilKort({ fil: f }: { fil: OvrigFil }) {
  const a = useContext(Atgarder)!;
  const [oppen, setOppen] = useState(false);
  const [startar, setStartar] = useState(false);
  const [fel, setFel] = useState('');
  const [arkiverar, setArkiverar] = useState(false);
  async function tillArkivet() {
    setArkiverar(true);
    setFel('');
    try { await a.tillArkivet(f.id); } catch (err) { setFel(err instanceof Error ? err.message : String(err)); } finally { setArkiverar(false); }
  }
  async function korOm() {
    setStartar(true);
    setFel('');
    try { await a.korOmFil(f.id); } catch (err) { setFel(err instanceof Error ? err.message : String(err)); } finally { setStartar(false); }
  }
  return (
    <div>
      <div role="button" tabIndex={0} aria-expanded={oppen} onClick={() => setOppen((o) => !o)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOppen((o) => !o); } }}
        className={`flex items-baseline gap-4 px-5 py-3.5 cursor-pointer select-none ${oppen ? 'bg-sky-50' : 'hover:bg-slate-50'}`}>
        <span className={`truncate text-[15px] text-slate-900 ${f.ny ? 'font-semibold' : ''}`}>{f.namn}</span>
        <span className={`ml-auto text-sm whitespace-nowrap ${f.varning ? 'text-amber-800' : 'text-slate-600'}`}>{f.typ}</span>
      </div>
      {oppen && (
        <div className="px-5 py-4 space-y-3 text-sm leading-6">
          <p className={f.varning ? 'text-amber-800' : 'text-slate-700'}>{f.orsak || 'Ingen förklaring.'}</p>
          <div className="flex flex-wrap items-center gap-2">
            <a href={filLank(f.id)} target="_blank" rel="noreferrer" className={KNAPP}>Öppna filen</a>
            {f.kanKoras !== false && (
              <button onClick={korOm} disabled={startar} className={KNAPP}>
                {startar ? 'Skickar…' : 'Kör om filen'}
              </button>
            )}
            <button onClick={tillArkivet} disabled={arkiverar} title="Inget underlag för bokföringen — flytta till personkortets arkiv. Det som lästs ut ur filen tas bort."
              className={KNAPP}>
              {arkiverar ? 'Flyttar…' : 'Till arkivet'}
            </button>
            {fel && <span className="text-sm text-red-600">{fel}</span>}
          </div>
        </div>
      )}
    </div>
  );
}

interface Bankdata {
  kopplad: boolean;
  kopplingar: { bank: string; status: string; giltigTill: string | null; senastSynkad: string | null; fel: string | null }[];
  konton: { hash: string; namn: string; iban: string | null; vald: boolean }[];
  transaktioner: { id: string; konto: string; datum: string; belopp: number; valuta: string; text: string; motpart: string }[];
  fel?: string;
}

const DAG = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'short', year: 'numeric' });
/** Så många rader visas åt gången — en kund kan ha flera tusen. */
const BANK_SIDA = 300;

/** Fliken Bank: kundens hämtade banktransaktioner, nyast först. Bara visning. */
function BankFlik({ bank }: { bank: Bankdata }) {
  const [sok, setSok] = useState('');
  const [konto, setKonto] = useState('');
  const [ar, setAr] = useState('');
  const [visa, setVisa] = useState(BANK_SIDA);
  const kontonamn = useMemo(() => new Map(bank.konton.map((k) => [k.hash, k.namn])), [bank.konton]);
  const aren = useMemo(() => [...new Set(bank.transaktioner.map((t) => t.datum.slice(0, 4)).filter(Boolean))].sort().reverse(), [bank.transaktioner]);
  // Kontona som har transaktioner — ovalda konton hämtas inte och har inga
  const konton = useMemo(() => {
    const med = new Set(bank.transaktioner.map((t) => t.konto));
    return bank.konton.filter((k) => med.has(k.hash));
  }, [bank.konton, bank.transaktioner]);
  const flera = konton.length > 1;

  const q = sok.trim().toLowerCase();
  const rader = bank.transaktioner.filter((t) => {
    if (konto && t.konto !== konto) return false;
    if (ar && !t.datum.startsWith(ar)) return false;
    if (!q) return true;
    const hay = [t.datum, t.text, t.motpart, String(Math.abs(t.belopp)), kr.format(Math.abs(t.belopp))].join(' ').toLowerCase();
    return q.split(/\s+/).every((w) => hay.includes(w));
  });
  const inSumma = rader.reduce((s, t) => s + (t.belopp > 0 ? t.belopp : 0), 0);
  const utSumma = rader.reduce((s, t) => s + (t.belopp < 0 ? -t.belopp : 0), 0);

  return (
    <div>
      {bank.kopplingar.map((k, i) => (
        <p key={i} className={`mb-2 text-sm ${k.fel || k.status !== 'aktiv' ? 'text-amber-800' : 'text-slate-500'}`}>
          {k.bank}{k.status !== 'aktiv' ? ` · ${k.status}` : ''}
          {k.giltigTill ? ` · medgivandet gäller till ${DAG.format(new Date(k.giltigTill))}` : ''}
          {k.senastSynkad ? ` · senast hämtad ${TID.format(new Date(k.senastSynkad))}` : ''}
          {k.fel ? ` · ${k.fel}` : ''}
        </p>
      ))}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <input value={sok} onChange={(e) => { setSok(e.target.value); setVisa(BANK_SIDA); }} placeholder="Sök text, motpart eller belopp"
          className="flex-1 min-w-48 border border-slate-300 rounded-lg px-3 py-1.5 text-sm text-slate-900 bg-white" />
        {flera && (
          <select value={konto} onChange={(e) => { setKonto(e.target.value); setVisa(BANK_SIDA); }} className="border border-slate-300 rounded-lg px-2 py-1.5 text-sm bg-white text-slate-900">
            <option value="">Alla konton</option>
            {konton.map((k) => <option key={k.hash} value={k.hash}>{k.namn}{k.vald ? '' : ' (hämtas inte längre)'}</option>)}
          </select>
        )}
        <select value={ar} onChange={(e) => { setAr(e.target.value); setVisa(BANK_SIDA); }} className="border border-slate-300 rounded-lg px-2 py-1.5 text-sm bg-white text-slate-900">
          <option value="">Alla år</option>
          {aren.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
      </div>
      <p className="mb-2 text-sm text-slate-500 tabular-nums">
        {rader.length.toLocaleString('sv-SE')} transaktioner · in {kr.format(inSumma)} kr · ut {kr.format(utSumma)} kr
      </p>
      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-sm text-slate-500 border-b border-slate-200">
            <tr>
              <th className="text-left font-medium px-4 py-2 whitespace-nowrap">Datum</th>
              <th className="text-left font-medium px-2 py-2">Motpart och text</th>
              {flera && <th className="text-left font-medium px-2 py-2">Konto</th>}
              <th className="text-right font-medium px-4 py-2">Belopp</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rader.slice(0, visa).map((t) => {
              // Banken upprepar ofta motparten i texten ("OPENAI · OpenAI") — då räcker motparten
              const text = t.text && t.text.toLowerCase() !== t.motpart.toLowerCase() ? t.text : '';
              return (
              <tr key={t.id}>
                <td className="px-4 py-2 whitespace-nowrap tabular-nums text-slate-600">{t.datum}</td>
                <td className="px-2 py-2 text-slate-900">
                  {t.motpart && <span className="font-medium">{t.motpart}</span>}
                  {t.motpart && text && <span className="text-slate-500"> · </span>}
                  {text && <span className="text-slate-600">{text}</span>}
                  {!t.motpart && !text && <span className="text-slate-500">Ingen text</span>}
                </td>
                {flera && <td className="px-2 py-2 text-slate-500 whitespace-nowrap">{kontonamn.get(t.konto) ?? ''}</td>}
                <td className={`px-4 py-2 text-right tabular-nums whitespace-nowrap ${t.belopp > 0 ? 'text-emerald-700' : 'text-slate-900'}`}>
                  {t.belopp > 0 ? '+' : '−'}{kr.format(Math.abs(t.belopp))} {t.valuta === 'SEK' ? 'kr' : t.valuta}
                </td>
              </tr>
              );
            })}
            {!rader.length && (
              <tr><td colSpan={flera ? 4 : 3} className="px-4 py-4 text-slate-500">
                {bank.transaktioner.length ? 'Inga transaktioner matchar.' : 'Banken är kopplad men inga transaktioner har hämtats än.'}
              </td></tr>
            )}
          </tbody>
        </table>
        {rader.length > visa && (
          <button onClick={() => setVisa((v) => v + BANK_SIDA)} className="w-full py-2.5 text-sm text-blue-700 hover:bg-slate-50 border-t border-slate-200">
            Visa {Math.min(BANK_SIDA, rader.length - visa)} till ({(rader.length - visa).toLocaleString('sv-SE')} kvar)
          </button>
        )}
      </div>
    </div>
  );
}
