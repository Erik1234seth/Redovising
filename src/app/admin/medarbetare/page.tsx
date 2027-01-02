'use client';

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { arZip } from '@/lib/underlag/filtyp';
import { MODELLER, STANDARD_MODELL, STANDARD_TANKANDE, TANKANDE, type Modell, type Tankande } from '@/lib/agent/modeller';
import type { Filkund, Kundfil } from '@/lib/agent/kundfiler';
import DerekText, { Fillank, utanFillankar, VisaFil } from '../_derek-text';
import { Filvisare, Kundfilsvaljare } from './_filer';
import { Ikon, IKON } from './_ikon';

/**
 * AI-medarbetaren (@/lib/agent), byggd som en vanlig chattapp: chattarna i en
 * sidomeny till vänster, samtalet i mitten. Anteckningar, förslag att
 * godkänna och körningar ligger i sidomenyn och öppnas i en panel från höger.
 * Mejl och sms den skriver hamnar i inkorgen som utkast. Kundernas filer väljs
 * under plusknappen och visas bredvid samtalet (_filer).
 */

type Panel = 'anteckningar' | 'godkann' | 'korningar';

interface Chatt { id: string; session_id: string; titel: string | null; senast_at: string }
/** En fil i ett skickat meddelande. underlag_id finns när den valdes från en kund. */
interface Fil0 { namn: string; file_id: string; underlag_id?: string }
interface Kostnad { usd: number; modell: Modell }
/** Ett mejl- eller sms-utkast som medarbetaren skrev i chatten (se Utkast i /api/admin/agent/chatt). */
interface Utkast {
  typ: 'mejl' | 'sms'; id: string; till: string; amne: string | null; text: string;
  status: string; fel: string | null; svar: boolean;
}
interface Rad {
  id: string; vem: 'vi' | 'medarbetaren' | 'verktyg'; text: string; tid: string | null; filer?: Fil0[];
  indata?: unknown; resultat?: string; fel?: boolean; kostnad?: Kostnad; utkast?: Utkast;
}
/** Ett verktygsanrop i samtalet: namnet, vad det fick och vad det svarade. */
interface Steg { namn: string; indata?: unknown; resultat?: string; fel?: boolean; utkast?: Utkast }
/** En fil i inmatningen, före och under uppladdningen. */
interface Bilaga {
  lokalId: string; namn: string; typ: 'bild' | 'dokument'; forhand: string | null;
  status: 'laddar' | 'klar' | 'fel'; file_id?: string; fel?: string;
  /** När filen valdes från en kund: underlaget och kundens namn. */
  underlag_id?: string; kund?: string | null;
}
interface Forslag {
  id: string; underlag_id: string; atgard: string; data: { ny_underlag_id?: string; ar?: number } | null;
  motivering: string | null; person_namn: string | null; person_key: string | null; status: string; fel: string | null;
  created_at: string; beslutad_at: string | null;
}
interface Fil { namn: string; inkom: string; sortering: string | null; ar: number | null; bokfort: boolean; lank: string | null }
interface Jobb {
  id: string; typ: string; person_key: string | null; status: string; fel: string | null; sammanfattning: string | null;
  kostnad_usd: number | null; created_at: string; klar_at: string | null;
}
interface Anrop { event_id: string; namn: string; indata: unknown; resultat: string | null; fel: boolean; created_at: string }
interface Arende {
  id: string; titel: string; beskrivning: string | null; datum: string | null; person_key: string | null; person_namn: string | null;
  kalla: string | null; ai_motivering: string | null; klar_at: string | null; created_at: string;
}
interface Anteckning { id: string; text: string; omfang: string; email: string | null; telefon: string | null; person_namn: string | null; created_at: string }

/** Det som ritas i samtalet: meddelanden, och verktygsanrop i följd ihopslagna till ett block. */
type Block =
  | { typ: 'vi' | 'medarbetaren'; id: string; text: string; filer?: Fil0[]; kostnad?: Kostnad }
  | { typ: 'verktyg'; id: string; steg: Steg[]; sekunder: number | null };

const TID = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const DAG = new Intl.DateTimeFormat('sv-SE', { weekday: 'short', day: 'numeric', month: 'short' });
const tid = (s: string | null) => (s ? TID.format(new Date(s)) : '');
const dag = (s: string) => DAG.format(new Date(`${s}T12:00:00`));
/** För förhandsraden: utan stjärnor, brädgårdar och citattecken från markdown. */
const utanMarkdown = (t: string) => utanFillankar(t).replace(/[*#>`_]+/g, '').replace(/\s+/g, ' ').trim();

const VERKTYG: Record<string, string> = {
  starta_flode: 'start av Flöde',
  sql_las: 'läste i databasen', sql_skriv: 'ändrade i databasen', kund: 'läste kunden', meddelanden: 'läste meddelandena', mejl: 'läste mejlet',
  flode: 'läste Flöde', kundoversikt: 'läste kundöversikten', sok_kunskap: 'sökte i kunskapsbasen',
  arende: 'ändrade ett ärende', anteckna: 'antecknade', ta_bort_anteckning: 'tog bort en anteckning',
  markera_ny_info: 'markerade ny info i Flöde', skriv_mejl: 'skrev ett mejl', skriv_sms: 'skrev ett sms',
  foresla_underlagsandring: 'föreslog en ändring av underlag', oppna_underlag: 'öppnade ett underlag',
  webbsok: 'sökte på webben', webbsida: 'läste en webbsida',
};

/** Samma verktyg medan det pågår. */
const VERKTYG_NU: Record<string, string> = {
  starta_flode: 'Startar Flöde',
  sql_las: 'Läser i databasen', sql_skriv: 'Ändrar i databasen', kund: 'Läser om kunden', meddelanden: 'Läser meddelandena',
  mejl: 'Läser mejlet', flode: 'Kollar Flöde', kundoversikt: 'Går igenom kunderna', sok_kunskap: 'Söker i kunskapsbasen',
  arende: 'Uppdaterar ärendena', anteckna: 'Antecknar', ta_bort_anteckning: 'Tar bort en anteckning',
  markera_ny_info: 'Markerar ny info i Flöde', skriv_mejl: 'Skriver ett mejl', skriv_sms: 'Skriver ett sms',
  foresla_underlagsandring: 'Föreslår en ändring', oppna_underlag: 'Öppnar ett underlag',
  webbsok: 'Söker på webben', webbsida: 'Läser en webbsida',
};

const ATGARD: Record<string, string> = {
  till_ovrigt: 'Flytta till övriga filer',
  till_underlag: 'Flytta tillbaka till underlagen',
  byt_fil: 'Byt ut filen',
  andra_ar: 'Byt räkenskapsår',
  ta_bort: 'Ta bort underlaget',
};

const TYP: Record<string, string> = { mejl: 'Mejl', sms: 'Sms', underlag: 'Underlag', morgon: 'Morgonrunda', chatt: 'Chatt', manuell: 'Manuell' };

const FORSLAG_FRAGOR: [string, string][] = [
  ['Ombud som saknas', 'Vilka kunder har inte lagt in oss som deklarationsombud?'],
  ['Veckans att göra', 'Vad behöver vi göra den här veckan?'],
  ['Påminn om underlag', 'Skriv en påminnelse om underlaget till alla med momsdeadline i december.'],
  ['Nytt om en kund', 'Vad har hänt med Anna sedan i fredags?'],
];

const PANEL_NAMN: Record<Panel, string> = { anteckningar: 'Anteckningar', godkann: 'Att godkänna', korningar: 'Körningar' };

/** Sekunder mellan två tider, om båda finns. */
const sekunderMellan = (fran: string | null, till: string | null) =>
  fran && till ? Math.max(1, Math.round((new Date(till).getTime() - new Date(fran).getTime()) / 1000)) : null;

function block(rader: Rad[]): Block[] {
  const ut: Block[] = [];
  rader.forEach((r, i) => {
    if (r.vem !== 'verktyg') { ut.push({ typ: r.vem, id: r.id, text: r.text, filer: r.filer, kostnad: r.kostnad }); return; }
    const steg: Steg = { namn: r.text, indata: r.indata, resultat: r.resultat, fel: r.fel, utkast: r.utkast };
    const sista = ut[ut.length - 1];
    if (sista?.typ === 'verktyg') { sista.steg.push(steg); return; }
    // Tiden räknas från meddelandet före till meddelandet efter verktygen
    const nasta = rader.slice(i).find((x) => x.vem !== 'verktyg');
    ut.push({ typ: 'verktyg', id: r.id, steg: [steg], sekunder: sekunderMellan(rader[i - 1]?.tid ?? null, nasta?.tid ?? null) });
  });
  return ut;
}

/** Chattarna i sidomenyn, grupperade som i en vanlig chattapp. */
function gruppera(chattar: Chatt[]): [string, Chatt[]][] {
  const borjan = new Date(); borjan.setHours(0, 0, 0, 0);
  const dagar = (c: Chatt) => (borjan.getTime() - new Date(c.senast_at).getTime()) / 86_400_000;
  const grupper: [string, (d: number) => boolean][] = [
    ['Idag', (d) => d <= 0], ['Igår', (d) => d <= 1], ['Senaste 7 dagarna', (d) => d <= 7],
    ['Senaste 30 dagarna', (d) => d <= 30], ['Äldre', () => true],
  ];
  const ut = new Map<string, Chatt[]>();
  for (const c of chattar) {
    const namn = grupper.find(([, passar]) => passar(dagar(c)))![0];
    ut.set(namn, [...(ut.get(namn) ?? []), c]);
  }
  return [...ut.entries()];
}

/** Stilar som bara sidan använder: in-animationer, skimrande "arbetar"-text och pulsen. */
const STIL = `
@keyframes mbIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes mbTona { from { opacity: 0; } to { opacity: 1; } }
@keyframes mbHoger { from { transform: translateX(100%); } to { transform: none; } }
@keyframes mbHogerUt { from { transform: none; } to { transform: translateX(100%); } }
@keyframes mbVanster { from { transform: translateX(-100%); } to { transform: none; } }
@keyframes mbSkimmer { from { background-position: 150% 0; } to { background-position: -50% 0; } }
@keyframes mbPuls { 0%, 100% { transform: scale(.7); opacity: .5; } 50% { transform: scale(1); opacity: 1; } }
.mb-in { animation: mbIn .32s cubic-bezier(.2,.7,.2,1) both; }
.mb-tona { animation: mbTona .2s ease-out both; }
.mb-hoger { animation: mbHoger .28s cubic-bezier(.2,.8,.2,1) both; }
.mb-hoger-ut { animation: mbHogerUt .2s ease-in both; }
.mb-vanster { animation: mbVanster .25s cubic-bezier(.2,.8,.2,1) both; }
.mb-skimmer {
  background: linear-gradient(90deg, #94a3b8 0%, #94a3b8 35%, #0f172a 50%, #94a3b8 65%, #94a3b8 100%);
  background-size: 250% 100%; -webkit-background-clip: text; background-clip: text; color: transparent;
  animation: mbSkimmer 1.8s linear infinite;
}
.mb-puls { animation: mbPuls 1.2s ease-in-out infinite; }
.mb-rulla { scrollbar-width: thin; scrollbar-color: #d4d4d8 transparent; }
.mb-rulla::-webkit-scrollbar { width: 8px; }
.mb-rulla::-webkit-scrollbar-track { background: transparent; }
.mb-rulla::-webkit-scrollbar-thumb { background: #d4d4d8; border-radius: 8px; border: 2px solid transparent; background-clip: padding-box; }
.mb-rulla::-webkit-scrollbar-thumb:hover { background: #a1a1aa; background-clip: padding-box; }
@media (prefers-reduced-motion: reduce) {
  .mb-in, .mb-tona, .mb-hoger, .mb-hoger-ut, .mb-vanster, .mb-skimmer, .mb-puls { animation: none; }
  .mb-skimmer { color: #64748b; }
}
`;

const SIDOMENY_NYCKEL = 'medarbetaren-sidomeny';

export default function MedarbetarePage() {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [panelStanger, setPanelStanger] = useState(false);
  const [antalForslag, setAntalForslag] = useState(0);
  const [mobilMeny, setMobilMeny] = useState(false);
  const [sidomeny, setSidomeny] = useState(true);

  const [chattar, setChattar] = useState<Chatt[]>([]);
  const [pa, setPa] = useState(true);
  const [session, setSession] = useState<string | null>(null);
  const [rader, setRader] = useState<Rad[]>([]);
  const [laddar, setLaddar] = useState(false);
  const [arbetar, setArbetar] = useState(false);
  const [text, setText] = useState('');
  const [fel, setFel] = useState('');
  const [skickar, setSkickar] = useState(false);
  const [nedanfor, setNedanfor] = useState(false);
  const [nya, setNya] = useState<Set<string>>(new Set());
  const [bilagor, setBilagor] = useState<Bilaga[]>([]);
  const [drar, setDrar] = useState(false);
  const [plusmeny, setPlusmeny] = useState(false);
  const [valjer, setValjer] = useState(false);
  const [filkund, setFilkund] = useState<Filkund | null>(null);
  /** Underlaget som visas bredvid samtalet. */
  const [visadFil, setVisadFil] = useState<string | null>(null);
  // Terra med normalt tänkande om inget annat väljs; en ny chatt börjar alltid där
  const [modell, setModell] = useState<Modell>(STANDARD_MODELL);
  const [tankande, setTankande] = useState<Tankande>(STANDARD_TANKANDE);

  const sedda = useRef<Set<string>>(new Set());
  /** Förhandsbilder för filer vi skickat medan sidan är öppen (file_id → lokal bild-URL). */
  const forhandsbilder = useRef<Map<string, string>>(new Map());
  const filval = useRef<HTMLInputElement>(null);
  const plusruta = useRef<HTMLDivElement>(null);
  const dragDjup = useRef(0);
  const forsta = useRef(true);
  const rulla = useRef<HTMLDivElement>(null);
  const innehall = useRef<HTMLDivElement>(null);
  const fastNere = useRef(true);
  const falt = useRef<HTMLTextAreaElement>(null);

  // Sidomenyn kommer ihåg om den var ihopfälld
  useEffect(() => {
    try { if (localStorage.getItem(SIDOMENY_NYCKEL) === 'dold') setSidomeny(false); } catch { /* går bra utan */ }
  }, []);
  const vaxlaSidomeny = () => setSidomeny((s) => {
    try { localStorage.setItem(SIDOMENY_NYCKEL, s ? 'dold' : 'visad'); } catch { /* går bra utan */ }
    return !s;
  });

  useEffect(() => {
    fetch('/api/admin/agent/forslag').then((r) => r.json()).then((d) => setAntalForslag(d.vantar?.length ?? 0)).catch(() => {});
  }, [panel]);

  const hamtaChattar = useCallback(() => {
    fetch('/api/admin/agent/chatt').then((r) => r.json()).then((d) => {
      if (d.error) setFel(d.error);
      else { setChattar(d.chattar); setPa(d.pa); }
    }).catch(() => setFel('Kunde inte hämta chattarna'));
  }, []);
  useEffect(hamtaChattar, [hamtaChattar]);

  const hamtaRader = useCallback(async (s: string) => {
    const d = await fetch(`/api/admin/agent/chatt?session=${encodeURIComponent(s)}`).then((r) => r.json()).catch(() => null);
    setLaddar(false);
    if (!d || d.error) { setFel(d?.error || 'Kunde inte hämta chatten'); return false; }
    // Det som kommer efter att chatten öppnats glider in; historiken visas direkt.
    // Våra egna meddelanden har redan glidit in när de skickades.
    // När chatten öppnas visar väljaren det som valdes senast i den
    if (forsta.current && d.modell) { setModell(d.modell); setTankande(d.tankande ?? STANDARD_TANKANDE); }
    const tillkomna = new Set<string>();
    for (const r of d.rader as Rad[]) {
      if (!sedda.current.has(r.id) && !forsta.current && r.vem !== 'vi') tillkomna.add(r.id);
      sedda.current.add(r.id);
    }
    forsta.current = false;
    if (tillkomna.size) setNya((n) => new Set([...n, ...tillkomna]));
    setRader(d.rader);
    setArbetar(d.arbetar);
    if (d.fel) setFel(`Derek stannade: ${d.fel}`);
    return d.arbetar as boolean;
  }, []);

  // Fråga varannan sekund medan medarbetaren arbetar
  useEffect(() => {
    if (!session) return;
    let aktiv = true;
    let timer: ReturnType<typeof setTimeout>;
    const kor = async () => {
      const igen = await hamtaRader(session);
      if (aktiv && igen) timer = setTimeout(kor, 2000);
    };
    kor();
    return () => { aktiv = false; clearTimeout(timer); };
  }, [session, hamtaRader, skickar]);

  // Håll samtalet längst ner medan det växer, om man inte själv har rullat upp
  useLayoutEffect(() => {
    const el = innehall.current;
    const r = rulla.current;
    if (!el || !r) return;
    const obs = new ResizeObserver(() => { if (fastNere.current) r.scrollTop = r.scrollHeight; });
    obs.observe(el);
    return () => obs.disconnect();
  }, [rader.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const nerTill = (mjukt = true) => {
    fastNere.current = true;
    rulla.current?.scrollTo({ top: rulla.current.scrollHeight, behavior: mjukt ? 'smooth' : 'auto' });
  };
  const narRullar = () => {
    const r = rulla.current;
    if (!r) return;
    const nere = r.scrollHeight - r.scrollTop - r.clientHeight < 80;
    fastNere.current = nere;
    setNedanfor(!nere);
  };

  // Fältet växer med texten, upp till en bit
  useEffect(() => {
    const el = falt.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);

  /** Skickar filen till servern, som gör om den till det medarbetaren kan läsa. */
  const forbered = async (lokalId: string, anrop: () => Promise<RequestInit>) => {
    const res = await anrop().then((a) => fetch('/api/admin/agent/fil', { method: 'POST', ...a })).catch(() => null);
    const d = await res?.json().catch(() => ({}));
    setBilagor((b) => b.map((x) => x.lokalId !== lokalId ? x : res?.ok
      ? { ...x, status: 'klar', file_id: d.file_id, typ: d.typ }
      : { ...x, status: 'fel', fel: d?.error || (res?.status === 413 ? 'Filen är för stor' : 'Kunde inte ladda upp') }));
    if (!res?.ok) setFel(`${d?.error || 'Filen kunde inte laddas upp.'} Ta bort den för att skicka.`);
  };

  // Filer laddas upp direkt när de väljs, så att det går fort att skicka sedan.
  // Zip-arkiv packas upp först, och filerna i dem läggs till var för sig.
  const laggTill = async (valda: File[]) => {
    if (!valda.length || !pa) return;
    const filer: File[] = [];
    const meddelanden: string[] = [];
    for (const fil of valda) {
      if (!arZip(fil.name, fil.type || null)) { filer.push(fil); continue; }
      try {
        const { filer: ur, hoppade } = await packaUppZip(fil);
        filer.push(...ur);
        if (!ur.length) meddelanden.push(`${fil.name} innehåller inga filer som går att bifoga.`);
        if (hoppade.length) meddelanden.push(`${hoppade.length} ${hoppade.length === 1 ? 'fil' : 'filer'} i ${fil.name} går inte att bifoga och togs inte med: ${namnlista(hoppade)}.`);
      } catch (err) {
        meddelanden.push(`${fil.name} gick inte att packa upp: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    // Ingen fil får falla bort i tysthet: det som inte ryms sägs med namn
    const plats = Math.max(0, MAX_BILAGOR - bilagor.length);
    const utanfor = filer.slice(plats);
    if (utanfor.length) {
      meddelanden.push(`Högst ${MAX_BILAGOR} filer per meddelande, så ${utanfor.length} ${utanfor.length === 1 ? 'fil' : 'filer'} togs inte med: ${namnlista(utanfor.map((f) => f.name))}. Skicka ${utanfor.length === 1 ? 'den' : 'dem'} i nästa meddelande.`);
    }
    if (meddelanden.length) setFel(meddelanden.join(' '));
    for (const fil of filer.slice(0, plats)) {
      const lokalId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const bild = fil.type.startsWith('image/');
      setBilagor((b) => [...b, { lokalId, namn: fil.name || 'bild.png', typ: bild ? 'bild' : 'dokument', forhand: bild ? URL.createObjectURL(fil) : null, status: 'laddar' }]);
      forbered(lokalId, async () => {
        const form = new FormData();
        form.append('fil', bild ? await krympBild(fil) : fil, fil.name || 'bild.png');
        return { body: form };
      });
    }
    falt.current?.focus();
  };

  /** Filer som redan finns hos en kund: servern hämtar dem, så inget laddas upp härifrån. */
  const laggTillKundfiler = (valda: Kundfil[]) => {
    setValjer(false);
    for (const f of valda) {
      const lokalId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      setBilagor((b) => [...b, { lokalId, namn: f.namn, typ: 'dokument', forhand: null, status: 'laddar', underlag_id: f.id, kund: f.kund }]);
      forbered(lokalId, async () => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ underlag_id: f.id }) }));
    }
    falt.current?.focus();
  };
  const taBortBilaga = (lokalId: string) => setBilagor((b) => {
    const x = b.find((y) => y.lokalId === lokalId);
    if (x?.forhand && !x.file_id) URL.revokeObjectURL(x.forhand);
    return b.filter((y) => y.lokalId !== lokalId);
  });

  const laddarUpp = bilagor.some((b) => b.status === 'laddar');
  const klara = bilagor.filter((b) => b.status === 'klar' && b.file_id);
  // En fil som inte gick att ladda upp får tas bort först, så att den inte faller bort i tysthet
  const felFil = bilagor.some((b) => b.status === 'fel');
  const kanSkicka = (!!text.trim() || klara.length > 0) && !laddarUpp && !felFil && !skickar && !arbetar && pa;

  const skicka = async (fran?: string) => {
    const t = (fran ?? text).trim();
    const med = fran ? [] : klara;
    if ((!t && !med.length) || skickar || arbetar || !pa || (!fran && (laddarUpp || felFil))) return;
    setFel('');
    setSkickar(true);
    const id = `ny-${Date.now()}`;
    setNya((n) => new Set(n).add(id));
    if (!session) forsta.current = false;
    const filer = med.map((b) => ({ file_id: b.file_id!, namn: b.namn, typ: b.typ, underlag_id: b.underlag_id }));
    for (const b of med) if (b.forhand) forhandsbilder.current.set(b.file_id!, b.forhand);
    setRader((r) => [...r, { id, vem: 'vi', text: t, tid: new Date().toISOString(), filer: filer.map(({ namn, file_id, underlag_id }) => ({ namn, file_id, underlag_id })) }]);
    setArbetar(true);
    setText('');
    if (!fran) setBilagor((b) => b.filter((x) => x.status === 'fel'));
    requestAnimationFrame(() => nerTill());
    const res = await fetch('/api/admin/agent/chatt', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: t, session, filer, modell, tankande }),
    }).catch(() => null);
    const d = await res?.json().catch(() => ({}));
    if (!res?.ok) {
      setFel(d?.error || 'Kunde inte skicka');
      setArbetar(false);
      setRader((r) => r.filter((x) => x.id !== id));
      setText(t);
      if (!fran) setBilagor((b) => [...med, ...b]);
    } else if (!session) {
      setSession(d.session);
      hamtaChattar();
    }
    setSkickar(false);
  };

  const oppna = (s: string | null) => {
    if (s === session && s) { setMobilMeny(false); return; }
    sedda.current = new Set();
    forsta.current = true;
    fastNere.current = true;
    setNya(new Set());
    if (!s) { setModell(STANDARD_MODELL); setTankande(STANDARD_TANKANDE); }
    setVisadFil(null); setFilkund(null);
    setSession(s); setRader([]); setFel(''); setArbetar(false); setMobilMeny(false); setNedanfor(false);
    setLaddar(!!s);
    setTimeout(() => falt.current?.focus(), 0);
  };

  const oppnaPanel = (p: Panel) => { setMobilMeny(false); setPanelStanger(false); setPanel(p); };
  const stangPanel = () => {
    setPanelStanger(true);
    setTimeout(() => { setPanel(null); setPanelStanger(false); }, 190);
  };
  useEffect(() => {
    if (!panel) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') stangPanel(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [panel]);

  // Escape stänger filen bredvid samtalet, om inget annat ligger ovanpå
  useEffect(() => {
    if (!visadFil || valjer || panel) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setVisadFil(null); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [visadFil, valjer, panel]);
  useEffect(() => {
    if (!plusmeny) return;
    const klick = (e: MouseEvent) => { if (!plusruta.current?.contains(e.target as Node)) setPlusmeny(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setPlusmeny(false); };
    document.addEventListener('mousedown', klick);
    window.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', klick); window.removeEventListener('keydown', esc); };
  }, [plusmeny]);
  /** Från en panel öppnas filen när panelen stängts, så att den inte hamnar bakom. */
  const visaFil = useCallback((id: string) => { setPanel(null); setVisadFil(id); }, []);

  const blocken = useMemo(() => block(rader), [rader]);
  const grupper = useMemo(() => gruppera(chattar), [chattar]);
  const tom = !rader.length && !arbetar && !laddar;
  const sista = blocken[blocken.length - 1];
  // Arbetar den och sista blocket inte är verktyg som pågår: visa "Tänker"
  const tanker = arbetar && sista?.typ !== 'verktyg';

  const inmatning = (
    <div className="w-full">
      <div className={`bg-white ${bilagor.length ? 'rounded-[26px]' : 'rounded-[28px]'} shadow-[0_0_0_1px_rgba(15,23,42,0.08),0_4px_20px_-4px_rgba(15,23,42,0.10)] focus-within:shadow-[0_0_0_1px_rgba(15,23,42,0.14),0_6px_24px_-4px_rgba(15,23,42,0.14)] transition-shadow`}>
        {!!bilagor.length && (
          <div className="flex gap-2.5 overflow-x-auto pl-3 pr-4 pt-2.5 pb-0.5 mb-rulla">
            {bilagor.map((b) => <BilagaKort key={b.lokalId} b={b} onTaBort={() => taBortBilaga(b.lokalId)} />)}
          </div>
        )}
        <div className="flex items-end gap-1.5 pl-2 pr-2.5 py-2.5">
          <input ref={filval} type="file" multiple hidden
            accept="image/*,application/pdf,.csv,.txt,.md,.tsv,.json,.xlsx,.xls,.ods,.zip"
            onChange={(e) => { laggTill([...(e.target.files ?? [])]); e.target.value = ''; }} />
          <div ref={plusruta} className="relative shrink-0">
            <button onClick={() => setPlusmeny((o) => !o)} disabled={!pa} aria-label="Bifoga filer" title="Bifoga filer" aria-haspopup="menu" aria-expanded={plusmeny}
              className={`w-9 h-9 rounded-full text-slate-600 hover:bg-slate-100 disabled:opacity-40 flex items-center justify-center transition ${plusmeny ? 'bg-slate-100' : ''}`}>
              <Ikon d={IKON.plus} className={`w-5 h-5 transition-transform ${plusmeny ? 'rotate-45' : ''}`} bredd={2} />
            </button>
            {plusmeny && (
              <div role="menu" className="absolute z-40 bottom-full left-0 mb-3 w-[260px] p-1.5 rounded-2xl bg-white shadow-[0_0_0_1px_rgba(15,23,42,0.08),0_12px_32px_-8px_rgba(15,23,42,0.22)] mb-tona">
                {([['Ladda upp från datorn', IKON.dator, () => filval.current?.click()], ['Välj från kund', IKON.person, () => setValjer(true)]] as const).map(([namn, ikon, gor]) => (
                  <button key={namn} role="menuitem" onClick={() => { setPlusmeny(false); gor(); }} disabled={bilagor.length >= MAX_BILAGOR}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-[14px] text-slate-800 hover:bg-slate-100 disabled:opacity-40 transition">
                    <Ikon d={ikon} className="w-[18px] h-[18px] text-slate-500" />
                    {namn}
                  </button>
                ))}
              </div>
            )}
          </div>
          <textarea ref={falt} value={text} onChange={(e) => setText(e.target.value)} rows={1} disabled={!pa} autoFocus
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); skicka(); } }}
            onPaste={(e) => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); laggTill(f); } }}
            placeholder={pa ? 'Fråga eller be om något' : 'Derek är inte påslagen'}
            className="flex-1 resize-none bg-transparent text-[16px] leading-6 text-slate-900 placeholder:text-slate-400 focus:outline-none py-1.5 px-1 max-h-[200px]" />
        <button onClick={() => skicka()} disabled={!kanSkicka}
          aria-label={arbetar ? 'Derek arbetar' : 'Skicka'} title={arbetar ? 'Derek jobbar på sin Blue Steel…' : laddarUpp ? 'Väntar på filerna…' : felFil ? 'Ta bort filen som inte gick att ladda upp' : 'Skicka (Enter)'}
          className={`shrink-0 w-9 h-9 rounded-full text-white flex items-center justify-center transition active:scale-95 ${arbetar ? 'bg-slate-100' : 'bg-slate-900 hover:bg-slate-700 disabled:bg-slate-200'}`}>
          {arbetar
            ? <span className="w-4 h-4 rounded-full border-2 border-slate-300 border-t-slate-600 animate-spin" />
            : <Ikon d={IKON.pil} className="w-[18px] h-[18px]" bredd={2.3} />}
        </button>
        </div>
      </div>
    </div>
  );

  const menyKnapp = (p: Panel, ikon: string) => (
    <button onClick={() => oppnaPanel(p)}
      className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-lg text-sm transition ${panel === p ? 'bg-slate-200/70 text-slate-900' : 'text-slate-700 hover:bg-slate-200/50'}`}>
      <Ikon d={ikon} className="w-[18px] h-[18px] text-slate-500" />
      <span className="flex-1 text-left">{PANEL_NAMN[p]}</span>
      {p === 'godkann' && antalForslag > 0 && (
        <span className="min-w-5 h-5 px-1.5 rounded-full text-[11px] font-semibold bg-slate-900 text-white tabular-nums flex items-center justify-center">{antalForslag}</span>
      )}
    </button>
  );

  const sidomenyInnehall = (
    <>
      <div className="h-14 shrink-0 flex items-center justify-between px-2">
        <button onClick={() => (mobilMeny ? setMobilMeny(false) : vaxlaSidomeny())} title="Stäng sidomenyn" aria-label="Stäng sidomenyn"
          className="p-2 rounded-lg text-slate-500 hover:bg-slate-200/60 hover:text-slate-800 transition">
          <Ikon d={mobilMeny ? IKON.kryss : IKON.sidomeny} />
        </button>
        <button onClick={() => oppna(null)} title="Ny chatt" aria-label="Ny chatt"
          className="p-2 rounded-lg text-slate-500 hover:bg-slate-200/60 hover:text-slate-800 transition">
          <Ikon d={IKON.ny} />
        </button>
      </div>
      <nav className="px-2 space-y-0.5">
        <button onClick={() => oppna(null)}
          className="w-full flex items-center gap-3 px-2.5 py-2 rounded-lg text-sm text-slate-700 hover:bg-slate-200/50 transition">
          <Ikon d={IKON.ny} className="w-[18px] h-[18px] text-slate-500" />
          Ny chatt
        </button>
        {menyKnapp('anteckningar', IKON.anteckningar)}
        {menyKnapp('godkann', IKON.godkann)}
        {menyKnapp('korningar', IKON.korningar)}
      </nav>
      <div className="flex-1 overflow-y-auto px-2 pt-5 pb-3 mb-rulla">
        {grupper.map(([namn, lista]) => (
          <div key={namn} className="mb-4">
            <p className="px-2.5 pb-1 text-xs font-medium text-slate-400">{namn}</p>
            {lista.map((c) => (
              <button key={c.id} onClick={() => oppna(c.session_id)} title={c.titel || 'Chatt'}
                className={`w-full text-left px-2.5 py-2 rounded-lg text-sm truncate transition ${session === c.session_id ? 'bg-slate-200/70 text-slate-900' : 'text-slate-700 hover:bg-slate-200/50'}`}>
                {c.titel || 'Chatt'}
              </button>
            ))}
          </div>
        ))}
        {!chattar.length && <p className="px-2.5 text-xs text-slate-400">Inga chattar än</p>}
      </div>
      <div className="shrink-0 border-t border-slate-200/70 px-4 py-3 text-xs text-slate-500 flex items-center gap-2">
        <span className={`w-1.5 h-1.5 rounded-full ${pa ? 'bg-emerald-500' : 'bg-slate-300'}`} />
        {pa ? 'Påslagen · mejl och sms blir utkast' : 'Avstängd'}
      </div>
    </>
  );

  return (
    <VisaFil.Provider value={visaFil}>
    <div className="h-[calc(100dvh-3.5rem-1px)] flex bg-white overflow-hidden">
      <style>{STIL}</style>

      {/* Sidomenyn: fast på dator, en låda på mobil. Ger plats åt en öppen fil om skärmen inte är bred */}
      {sidomeny && (
        <aside className={`hidden ${visadFil ? '2xl:flex' : 'md:flex'} flex-col w-[260px] shrink-0 bg-slate-50 border-r border-slate-200/60`}>
          {sidomenyInnehall}
        </aside>
      )}
      {mobilMeny && (
        <>
          <div className="fixed inset-0 top-14 z-40 bg-slate-900/25 mb-tona md:hidden" onClick={() => setMobilMeny(false)} />
          <aside className="fixed top-14 bottom-0 left-0 z-50 w-[280px] max-w-[85vw] flex flex-col bg-slate-50 shadow-2xl mb-vanster md:hidden">
            {sidomenyInnehall}
          </aside>
        </>
      )}

      {/* Samtalet */}
      <section className="flex-1 min-w-0 flex flex-col relative"
        onDragEnter={(e) => { if (!pa || !e.dataTransfer.types.includes('Files')) return; e.preventDefault(); dragDjup.current += 1; setDrar(true); }}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
        onDragLeave={() => { dragDjup.current = Math.max(0, dragDjup.current - 1); if (!dragDjup.current) setDrar(false); }}
        onDrop={(e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); dragDjup.current = 0; setDrar(false); laggTill([...e.dataTransfer.files]); }}>
        {drar && (
          <div className="absolute inset-2 z-30 rounded-3xl border-2 border-dashed border-slate-300 bg-white/90 backdrop-blur-sm flex flex-col items-center justify-center gap-2 pointer-events-none mb-tona">
            <Ikon d={IKON.dokument} className="w-9 h-9 text-slate-400" bredd={1.5} />
            <p className="text-[15px] font-medium text-slate-700">Släpp filerna här</p>
            <p className="text-sm text-slate-400">Bilder, PDF, Excel, CSV, textfiler och zip</p>
          </div>
        )}
        <header className="h-14 shrink-0 flex items-center gap-1 px-2 sm:px-3">
          <button onClick={() => setMobilMeny(true)} aria-label="Meny"
            className="md:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100 transition">
            <Ikon d={IKON.meny} />
          </button>
          {!sidomeny && (
            <div className="hidden md:flex items-center">
              <button onClick={vaxlaSidomeny} title="Öppna sidomenyn" aria-label="Öppna sidomenyn"
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition">
                <Ikon d={IKON.sidomeny} />
              </button>
              <button onClick={() => oppna(null)} title="Ny chatt" aria-label="Ny chatt"
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition">
                <Ikon d={IKON.ny} />
              </button>
            </div>
          )}
          <div className="md:mr-auto max-md:flex-1 flex max-md:justify-center">
            <ModellVal modell={modell} tankande={tankande} onModell={setModell} onTankande={setTankande} />
          </div>
          {antalForslag > 0 && (
            <button onClick={() => oppnaPanel('godkann')}
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[13px] text-slate-700 bg-slate-100 hover:bg-slate-200/80 transition">
              <Ikon d={IKON.godkann} className="w-4 h-4 text-slate-500" />
              {antalForslag} att godkänna
            </button>
          )}
          <button onClick={() => oppna(null)} aria-label="Ny chatt"
            className="md:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100 transition">
            <Ikon d={IKON.ny} />
          </button>
        </header>

        {tom ? (
          <div className="flex-1 overflow-y-auto flex flex-col items-center justify-center px-4 pb-[12vh]">
            <div className="w-full max-w-3xl mb-in">
              <h1 className="text-[26px] sm:text-[28px] font-semibold text-slate-900 text-center mb-7 tracking-tight">
                {pa ? 'Vad ska vi ta tag i?' : 'Derek är avstängd'}
              </h1>
              {inmatning}
              {pa ? (
                <div className="flex flex-wrap justify-center gap-2 mt-5">
                  {FORSLAG_FRAGOR.map(([kort, fraga], i) => (
                    <button key={kort} onClick={() => skicka(fraga)} title={fraga} style={{ animationDelay: `${120 + i * 50}ms` }}
                      className="mb-in px-4 py-2 rounded-full border border-slate-200 text-sm text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition">
                      {kort}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-center text-sm text-slate-500 mt-4">Den behöver AGENT_AI=på och OPENAI_AGENT_ID.</p>
              )}
              {fel && <p className="text-sm text-slate-500 mt-5 text-center">{fel}</p>}
            </div>
          </div>
        ) : (
          <>
            <div ref={rulla} onScroll={narRullar} className="flex-1 overflow-y-auto mb-rulla">
              <div ref={innehall} className="max-w-3xl mx-auto px-4 sm:px-6 pt-4 pb-10">
                {laddar && !rader.length && (
                  <div className="space-y-4 pt-4" aria-label="Hämtar chatten">
                    <div className="ml-auto h-10 w-2/5 rounded-3xl bg-slate-100 animate-pulse" />
                    <div className="h-4 w-4/5 rounded bg-slate-100 animate-pulse" />
                    <div className="h-4 w-3/5 rounded bg-slate-100 animate-pulse" />
                  </div>
                )}
                {blocken.map((b, i) => (
                  <Fragment key={b.id}>
                    {b.typ === 'vi' && (
                      <div className={`flex flex-col items-end gap-2 mt-8 first:mt-2 ${nya.has(b.id) ? 'mb-in' : ''}`}>
                        {!!b.filer?.length && (
                          <div className="flex flex-wrap justify-end gap-2 max-w-[85%] sm:max-w-[75%]">
                            {b.filer.map((f) => <SkickadFil key={f.file_id} namn={f.namn} underlagId={f.underlag_id} bild={forhandsbilder.current.get(f.file_id) ?? null} />)}
                          </div>
                        )}
                        {b.text && (
                          <div className="max-w-[85%] sm:max-w-[75%] rounded-3xl px-5 py-2.5 bg-slate-100 text-slate-900 text-[16px] leading-7 whitespace-pre-wrap break-words">
                            {b.text}
                          </div>
                        )}
                      </div>
                    )}
                    {b.typ === 'verktyg' && (
                      <>
                        <VerktygBlock steg={b.steg} sekunder={b.sekunder} pagar={arbetar && i === blocken.length - 1} ny={nya.has(b.id)} />
                        {b.steg.filter((x) => x.utkast).map((x) => <UtkastKort key={x.utkast!.id} u={x.utkast!} />)}
                      </>
                    )}
                    {b.typ === 'medarbetaren' && (
                      <Svar text={b.text} kostnad={b.kostnad} ny={nya.has(b.id)} sist={i === blocken.length - 1 && !arbetar} />
                    )}
                  </Fragment>
                ))}
                {tanker && (
                  <div className="mt-6 h-7 flex items-center mb-tona" aria-live="polite">
                    <span className="mb-skimmer text-[15px] font-medium">Tänker</span>
                  </div>
                )}
                {fel && (
                  <p className="mt-6 text-sm text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 mb-in">{fel}</p>
                )}
              </div>
            </div>

            {nedanfor && (
              <button onClick={() => nerTill()} aria-label="Till senaste"
                className="absolute left-1/2 -translate-x-1/2 bottom-28 w-9 h-9 rounded-full bg-white border border-slate-200 shadow-md text-slate-600 hover:text-slate-900 flex items-center justify-center mb-tona">
                <Ikon d={IKON.ner} className="w-4 h-4" bredd={2.2} />
              </button>
            )}

            <div className="shrink-0 px-3 sm:px-6 pb-2 sm:pb-3 bg-white">
              <div className="max-w-3xl mx-auto">
                {inmatning}
                <p className="text-[11.5px] text-slate-400 text-center py-2">
                  Derek är really, really, ridiculously good-looking, men kan ta fel. Mejl och sms blir utkast i inkorgen tills ni slår på att den skickar själv.
                </p>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Filen som visas: bredvid samtalet på dator, över det på mobil */}
      {visadFil && (
        <aside className="max-lg:fixed max-lg:inset-0 max-lg:top-14 max-lg:z-40 lg:w-[46%] lg:shrink-0 lg:border-l border-slate-200 mb-tona">
          <Filvisare id={visadFil} onStang={() => setVisadFil(null)} />
        </aside>
      )}
      {valjer && (
        <Kundfilsvaljare plats={MAX_BILAGOR - bilagor.length} redan={bilagor.flatMap((b) => b.underlag_id ?? [])}
          kund={filkund} onKund={setFilkund} onVal={laggTillKundfiler} onStang={() => setValjer(false)} />
      )}

      {/* Panelen från höger: anteckningar, förslag och körningar */}
      {panel && (
        <>
          <div className={`fixed inset-0 top-14 z-40 bg-slate-900/20 ${panelStanger ? 'opacity-0 transition-opacity duration-200' : 'mb-tona'}`} onClick={stangPanel} />
          <aside className={`fixed right-0 top-14 bottom-0 z-50 w-full sm:w-[480px] bg-slate-50 flex flex-col shadow-2xl ${panelStanger ? 'mb-hoger-ut' : 'mb-hoger'}`}>
            <div className="h-14 shrink-0 flex items-center px-5 border-b border-slate-200 bg-white">
              <h2 className="text-[15px] font-semibold text-slate-900 mr-auto">{PANEL_NAMN[panel]}</h2>
              <button onClick={stangPanel} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition" aria-label="Stäng">
                <Ikon d={IKON.kryss} className="w-[18px] h-[18px]" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 mb-rulla">
              {panel === 'anteckningar' && <AnteckningarPanel />}
              {panel === 'godkann' && <GodkannPanel onAndrat={setAntalForslag} />}
              {panel === 'korningar' && <KorningarPanel />}
            </div>
          </aside>
        </>
      )}
    </div>
    </VisaFil.Provider>
  );
}

// ---------- Bifogade filer ----------

/** Etiketten under filnamnet: PDF, Excel, CSV … */
/** Väljaren i rubriken, som i ChatGPT: modell och hur mycket den tänker. Gäller från nästa meddelande. */
function ModellVal({ modell, tankande, onModell, onTankande }: {
  modell: Modell; tankande: Tankande; onModell: (m: Modell) => void; onTankande: (t: Tankande) => void;
}) {
  const [oppen, setOppen] = useState(false);
  const ruta = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!oppen) return;
    const klick = (e: MouseEvent) => { if (!ruta.current?.contains(e.target as Node)) setOppen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOppen(false); };
    document.addEventListener('mousedown', klick);
    window.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', klick); window.removeEventListener('keydown', esc); };
  }, [oppen]);

  const rad = (vald: boolean, namn: string, text: string, onClick: () => void) => (
    <button key={namn} onClick={onClick}
      className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left hover:bg-slate-100 transition">
      <span className="flex-1 min-w-0">
        <span className="block text-[14px] text-slate-900">{namn}</span>
        <span className="block text-[12.5px] text-slate-500">{text}</span>
      </span>
      <span className="w-5 shrink-0 text-slate-900">{vald && <Ikon d={IKON.bock} className="w-[18px] h-[18px]" bredd={2.2} />}</span>
    </button>
  );

  return (
    <div ref={ruta} className="relative">
      <button onClick={() => setOppen((o) => !o)} aria-expanded={oppen} aria-haspopup="menu"
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[17px] font-semibold text-slate-800 tracking-tight transition ${oppen ? 'bg-slate-100' : 'hover:bg-slate-100'}`}>
        Derek Zoolander
        <span className="font-normal text-slate-400 text-[15px] truncate max-w-[45vw]">
          {MODELLER[modell].namn}{tankande !== STANDARD_TANKANDE ? ` · ${TANKANDE[tankande].namn}` : ''}
        </span>
        <Ikon d={IKON.chevron} className={`w-4 h-4 text-slate-400 transition-transform ${oppen ? '-rotate-90' : 'rotate-90'}`} bredd={2} />
      </button>
      {oppen && (
        <div role="menu"
          className="absolute z-40 top-full mt-1.5 left-0 max-md:left-1/2 max-md:-translate-x-1/2 w-[300px] max-w-[calc(100vw-2rem)] p-1.5 rounded-2xl bg-white shadow-[0_0_0_1px_rgba(15,23,42,0.08),0_12px_32px_-8px_rgba(15,23,42,0.22)] mb-tona">
          <p className="px-3 pt-1.5 pb-1 text-xs font-medium text-slate-400">Modell</p>
          {(Object.keys(MODELLER) as Modell[]).map((m) =>
            rad(m === modell, MODELLER[m].namn, MODELLER[m].text, () => onModell(m)))}
          <div className="my-1.5 mx-3 border-t border-slate-100" />
          <p className="px-3 pt-1 pb-1 text-xs font-medium text-slate-400">Tänkande</p>
          {(Object.keys(TANKANDE) as Tankande[]).map((t) =>
            rad(t === tankande, TANKANDE[t].namn, TANKANDE[t].text, () => { onTankande(t); setOppen(false); }))}
          <p className="px-3 pt-1.5 pb-1 text-[11.5px] text-slate-400">Gäller från nästa meddelande. Mejl, sms och morgonrundan kör alltid Terra.</p>
        </div>
      )}
    </div>
  );
}

/** Så många filer får ett meddelande ha (samma som chattens route). */
const MAX_BILAGOR = 10;

/** Filnamnen i en varning: de fem första, sedan hur många till. */
const namnlista = (namn: string[]) => namn.length > 5 ? `${namn.slice(0, 5).join(', ')} och ${namn.length - 5} till` : namn.join(', ');

/** Filer som chatten kan läsa (samma som /api/admin/agent/fil), med mimetyp efter ändelsen. */
const CHATT_MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
  pdf: 'application/pdf', csv: 'text/csv', tsv: 'text/tab-separated-values', txt: 'text/plain', md: 'text/markdown',
  json: 'application/json', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel', ods: 'application/vnd.oasis.opendocument.spreadsheet',
};

/** Skräp som datorer lägger i arkiv utan att någon bett om det (samma som @/lib/underlag/zip). */
const ZIP_SKRAP = /(^|\/)(__MACOSX\/|\.DS_Store$|Thumbs\.db$|desktop\.ini$|\._)/i;

/**
 * Packar upp ett zip-arkiv i webbläsaren, som uppladdningen av underlag gör
 * (@/lib/underlag/uppladdning). Arkiv i arkivet packas upp i sin tur. Filer
 * chatten inte kan läsa, som Word, kommer tillbaka i `hoppade`.
 */
async function packaUppZip(arkiv: Blob, djup = 1): Promise<{ filer: File[]; hoppade: string[] }> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(arkiv);
  const filer: File[] = [];
  const hoppade: string[] = [];
  for (const post of Object.values(zip.files)) {
    if (post.dir || ZIP_SKRAP.test(post.name)) continue;
    const namn = post.name.split('/').pop() || post.name;
    const ext = namn.split('.').pop()?.toLowerCase() ?? '';
    if (ext === 'zip' && djup < 2) {
      const inre = await packaUppZip(await post.async('blob'), djup + 1);
      filer.push(...inre.filer);
      hoppade.push(...inre.hoppade);
    } else if (CHATT_MIME[ext]) {
      filer.push(new File([await post.async('blob')], namn, { type: CHATT_MIME[ext] }));
    } else {
      hoppade.push(namn);
    }
  }
  return { filer, hoppade };
}

function filsort(namn: string): string {
  const andelse = namn.split('.').pop()?.toLowerCase() ?? '';
  if (andelse === 'pdf') return 'PDF';
  if (['xlsx', 'xls', 'ods'].includes(andelse)) return 'Excel';
  if (andelse === 'csv') return 'CSV';
  return andelse ? andelse.toUpperCase() : 'Fil';
}

/**
 * Stora bilder (till exempel foton från mobilen) krymps till högst 2000 px och
 * JPEG innan de skickas, så att de ryms i en uppladdning och går snabbt.
 */
async function krympBild(fil: File): Promise<Blob> {
  if (fil.size < 1_500_000 || fil.type === 'image/gif') return fil;
  try {
    const bild = await createImageBitmap(fil);
    const skala = Math.min(1, 2000 / Math.max(bild.width, bild.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bild.width * skala);
    canvas.height = Math.round(bild.height * skala);
    canvas.getContext('2d')!.drawImage(bild, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85));
    return blob ?? fil;
  } catch {
    return fil;
  }
}

/** En fil i inmatningen: bild som miniatyr, annat som ett litet kort. Snurrar medan den laddas upp. */
function BilagaKort({ b, onTaBort }: { b: Bilaga; onTaBort: () => void }) {
  const kryss = (
    <button onClick={onTaBort} aria-label={`Ta bort ${b.namn}`}
      className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-slate-900 text-white flex items-center justify-center shadow ring-2 ring-white hover:bg-slate-700 transition">
      <Ikon d={IKON.kryss} className="w-3 h-3" bredd={2.6} />
    </button>
  );
  const snurra = b.status === 'laddar' && (
    <span className="absolute inset-0 flex items-center justify-center bg-white/60 rounded-[inherit]">
      <span className="w-5 h-5 rounded-full border-2 border-slate-300 border-t-slate-700 animate-spin" />
    </span>
  );
  if (b.typ === 'bild' && b.forhand && b.status !== 'fel') {
    return (
      <div className="relative shrink-0 mt-1.5 mb-tona" title={b.namn}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={b.forhand} alt={b.namn} className="w-16 h-16 rounded-2xl object-cover border border-slate-200" />
        {snurra}
        {kryss}
      </div>
    );
  }
  return (
    <div className={`relative shrink-0 mt-1.5 flex items-center gap-2.5 w-56 rounded-2xl border p-2 pr-3 mb-tona ${b.status === 'fel' ? 'border-slate-300 bg-slate-50' : 'border-slate-200 bg-white'}`} title={b.fel ?? b.namn}>
      <span className="relative w-10 h-10 shrink-0 rounded-xl bg-slate-800 text-white flex items-center justify-center">
        <Ikon d={IKON.dokument} className="w-5 h-5" bredd={1.8} />
        {snurra}
      </span>
      <span className="min-w-0">
        {b.underlag_id
          ? <Fillank id={b.underlag_id} className="block text-[13px] font-medium text-slate-800 truncate hover:underline">{b.namn}</Fillank>
          : <span className="block text-[13px] font-medium text-slate-800 truncate">{b.namn}</span>}
        <span className="block text-[12px] text-slate-500 truncate">
          {b.status === 'fel' ? b.fel : b.status === 'laddar' ? (b.underlag_id ? 'Hämtar…' : 'Laddar upp…') : b.underlag_id ? b.kund ?? 'Från kund' : filsort(b.namn)}
        </span>
      </span>
      {kryss}
    </div>
  );
}

/** En fil i ett skickat meddelande. Bilder visas så länge sidan har dem kvar, annars som kort. */
function SkickadFil({ namn, bild, underlagId }: { namn: string; bild: string | null; underlagId?: string }) {
  if (bild) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={bild} alt={namn} title={namn} className="max-h-56 max-w-[16rem] rounded-2xl object-cover border border-slate-200" />
    );
  }
  const stil = 'flex items-center gap-2.5 w-56 rounded-2xl border border-slate-200 bg-white p-2 pr-3';
  const kort = (
    <>
      <span className="w-10 h-10 shrink-0 rounded-xl bg-slate-800 text-white flex items-center justify-center">
        <Ikon d={IKON.dokument} className="w-5 h-5" bredd={1.8} />
      </span>
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-slate-800 truncate">{namn}</span>
        <span className="block text-[12px] text-slate-500">{underlagId ? 'Från kund' : filsort(namn)}</span>
      </span>
    </>
  );
  return underlagId
    ? <Fillank id={underlagId} className={`${stil} hover:bg-slate-50 transition`}>{kort}</Fillank>
    : <div className={stil} title={namn}>{kort}</div>;
}

// ---------- Samtalets delar ----------

/**
 * Medarbetarens svar. Ett nytt svar skrivs fram ord för ord, ungefär en och en
 * halv sekund oavsett längd, så att det känns som att det kommer i realtid.
 */
function Svar({ text, kostnad, ny, sist }: { text: string; kostnad?: Kostnad; ny: boolean; sist: boolean }) {
  const [visat, setVisat] = useState(ny ? 0 : text.length);
  const [kopierat, setKopierat] = useState(false);

  useEffect(() => {
    if (!ny) { setVisat(text.length); return; }
    let ram = 0;
    const start = performance.now();
    const langd = Math.min(1600, 300 + text.length * 4);
    const steg = (nu: number) => {
      const andel = Math.min(1, (nu - start) / langd);
      // Klipp vid ett mellanslag så att ord inte syns till hälften
      let n = Math.round(text.length * andel);
      if (andel < 1) { const m = text.lastIndexOf(' ', n); n = m > 0 ? m : n; }
      setVisat(n);
      if (andel < 1) ram = requestAnimationFrame(steg);
    };
    ram = requestAnimationFrame(steg);
    return () => cancelAnimationFrame(ram);
  }, [text, ny]);

  const klar = visat >= text.length;
  const kopiera = async () => {
    try { await navigator.clipboard.writeText(utanFillankar(text)); setKopierat(true); setTimeout(() => setKopierat(false), 1500); } catch { /* inget att göra */ }
  };

  return (
    <div className={`group mt-6 ${ny ? 'mb-tona' : ''}`}>
      <div className="text-[16px] leading-7 text-slate-800 [&_p]:my-3 [&_ul]:my-3 [&_ol]:my-3 [&_li]:my-1 [&_strong]:text-slate-900 [&_code]:text-[13px] break-words">
        {/* En länk som bara hunnit skrivas till hälften väntar tills den är hel */}
        <DerekText content={klar ? text : text.slice(0, visat).replace(/\[[^\]]*(\](\([^)]*)?)?$/, '')} />
      </div>
      <div className={`flex items-center gap-1 mt-1 -ml-1.5 h-8 transition-opacity ${klar && sist ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} ${klar ? '' : 'invisible'}`}>
        <button onClick={kopiera} title={kopierat ? 'Kopierat' : 'Kopiera'} aria-label="Kopiera svaret"
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition">
          <Ikon d={kopierat ? IKON.bock : IKON.kopiera} className="w-4 h-4" bredd={2} />
        </button>
        {/* Kostnaden syns bara när man håller musen över svaret */}
        {kostnad && (
          <span className="text-[12px] text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity"
            title="Vad det här svaret kostade, med alla verktygsanrop">
            {MODELLER[kostnad.modell]?.namn.replace(/^GPT-[\d.]+ /, '') ?? kostnad.modell} · {usd(kostnad.usd)}
          </span>
        )}
      </div>
    </div>
  );
}

/** Kostnad i dollar: hela cent, men under en cent med en decimal till så att det inte står 0,00. */
const usd = (n: number) => `${n.toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: n < 0.01 ? 3 : 2 })} $`;

/**
 * Det viktigaste av verktygets indata. SQL visas som kod; annars fälten som
 * text, så att det syns vem eller vad det gällde utan att öppna detaljerna.
 */
function stegIndata(s: Steg): { kod?: string; text?: string } {
  const in_ = s.indata && typeof s.indata === 'object' ? (s.indata as Record<string, unknown>) : {};
  if ((s.namn === 'sql_las' || s.namn === 'sql_skriv') && typeof in_.fraga === 'string') {
    return { kod: in_.fraga.trim(), ...(in_.bekraftat ? { text: 'bekräftad' } : {}) };
  }
  // Ett öppnat underlag visas med sitt namn (första raden i svaret), inte med sitt id
  if (s.namn === 'oppna_underlag' && s.resultat) {
    const namn = s.resultat.split('\n')[0].replace(/^Underlag [0-9a-f-]+: /, '');
    if (namn) return { text: namn };
  }
  const delar = Object.entries(in_)
    .filter(([, v]) => v != null && v !== '' && typeof v !== 'object')
    .map(([k, v]) => {
      const t = String(v).replace(/\s+/g, ' ');
      return k === 'fraga' ? `”${t.slice(0, 120)}”` : t.length > 80 ? `${t.slice(0, 80)}…` : t;
    });
  return delar.length ? { text: delar.join(' · ') } : {};
}

/** Ett verktygsanrop i utfällningen: vad det gjorde, med vad, och svaret om man klickar. */
function StegRad({ s }: { s: Steg }) {
  const [oppen, setOppen] = useState(false);
  const { kod, text } = stegIndata(s);
  const harIndata = !!s.indata && typeof s.indata === 'object' && Object.keys(s.indata).length > 0;
  // Webbsökningen körs hos OpenAI och har inget sparat svar; där finns inget mer att visa
  const kanOppnas = !!s.resultat;
  const underlagId = s.namn === 'oppna_underlag' && !s.fel ? (s.indata as { underlag_id?: string } | undefined)?.underlag_id : undefined;
  return (
    <li className="text-[13.5px] text-slate-500">
      <button onClick={() => kanOppnas && setOppen((o) => !o)}
        className={`text-left transition ${kanOppnas ? 'hover:text-slate-800' : 'cursor-default'}`}>
        <span className="inline-block first-letter:uppercase">{VERKTYG[s.namn] ?? s.namn}</span>
        {text && !underlagId && <span className="text-slate-400"> · {text}</span>}
        {s.fel && <span className="text-slate-400"> · gick inte</span>}
        {kanOppnas && <span className="text-slate-400 text-[12px] ml-1.5">{oppen ? 'Dölj' : 'Visa'}</span>}
      </button>
      {underlagId && <span className="ml-1.5"><Fillank id={underlagId}>{text ?? 'Filen'}</Fillank></span>}
      {kod && (
        <pre className="mt-1 text-[12px] leading-5 font-mono text-slate-700 bg-slate-50 border border-slate-100 rounded-lg px-3 py-2 whitespace-pre-wrap break-words max-h-48 overflow-auto">{kod}</pre>
      )}
      {oppen && (
        <div className="mt-1 space-y-1 mb-tona">
          {!kod && harIndata && (
            <pre className="text-[12px] leading-5 font-mono text-slate-700 bg-slate-50 border border-slate-100 rounded-lg px-3 py-2 whitespace-pre-wrap break-words max-h-48 overflow-auto">{JSON.stringify(s.indata, null, 2)}</pre>
          )}
          <p className="text-[12px] text-slate-400 mt-2">Svar</p>
          <pre className="text-[12px] leading-5 font-mono text-slate-600 bg-slate-50 border border-slate-100 rounded-lg px-3 py-2 whitespace-pre-wrap break-words max-h-60 overflow-auto">{s.resultat}</pre>
        </div>
      )}
    </li>
  );
}

const UTKAST_STATUS: Record<string, string> = {
  sending: 'Skickas…', sent: 'Skickat', discarded: 'Slängt', failed: 'Gick inte att skicka', skipped: 'Inte skickat',
};

/**
 * Ett mejl eller sms som medarbetaren skrev i chatten. Går att ändra och
 * skicka direkt härifrån, med samma anrop som inkorgen: /api/admin/inkorg
 * för mejl och /api/admin/sms-drafts för sms. Utkastet ligger också kvar i
 * inkorgen tills det skickas eller slängs.
 */
function UtkastKort({ u }: { u: Utkast }) {
  const [text, setText] = useState(u.text);
  const [amne, setAmne] = useState(u.amne ?? '');
  const [status, setStatus] = useState(u.status);
  const [fel, setFel] = useState(u.fel);
  const [upptagen, setUpptagen] = useState(false);
  const sparat = useRef(u.text);
  const ruta = useRef<HTMLTextAreaElement>(null);

  // Ändras utkastet någon annanstans (t.ex. skickat från inkorgen) följer kortet med när sidan hämtar igen
  const hamtad = useRef(u.status);
  useEffect(() => {
    if (u.status === hamtad.current) return;
    hamtad.current = u.status;
    setStatus(u.status); setFel(u.fel);
  }, [u.status, u.fel]);

  // Rutan växer med texten
  useLayoutEffect(() => {
    const el = ruta.current;
    if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; }
  }, [text]);

  const mejl = u.typ === 'mejl';
  const oppet = status === 'draft';
  const anropa = async (metod: string, url: string, body: unknown) => {
    const res = await fetch(url, { method: metod, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    const d = await res?.json().catch(() => ({}));
    return res?.ok ? null : (d?.error || 'Det gick inte. Försök igen.');
  };

  /** Sparar en ändrad text tyst när man lämnar rutan, så att den finns kvar i inkorgen. Ämnet följer med när man skickar. */
  const spara = async () => {
    if (!oppet || !text.trim() || text === sparat.current) return;
    const f = mejl
      ? await anropa('POST', '/api/admin/inkorg', { action: 'spara-mejl', id: u.id, text })
      : await anropa('PATCH', '/api/admin/sms-drafts', { id: u.id, body: text });
    if (!f) sparat.current = text;
  };

  const skicka = async () => {
    if (!text.trim()) return;
    setUpptagen(true); setFel(null); setStatus('sending');
    const f = mejl
      ? await anropa('POST', '/api/admin/inkorg', { action: 'skicka-mejl', id: u.id, text, ...(!u.svar ? { amne } : {}) })
      : await anropa('POST', '/api/admin/sms-drafts', { id: u.id, body: text });
    setStatus(f ? 'draft' : 'sent'); setFel(f); setUpptagen(false);
  };

  const slang = async () => {
    setUpptagen(true); setFel(null);
    const f = mejl
      ? await anropa('POST', '/api/admin/inkorg', { action: 'slang-mejl', id: u.id })
      : await anropa('DELETE', '/api/admin/sms-drafts', { id: u.id });
    if (!f) setStatus('discarded'); else setFel(f);
    setUpptagen(false);
  };

  // Slängda utkast (även sådana som ersatts av ett nyare) blir en rad
  if (status === 'discarded') {
    return <p className="mt-3 text-[13px] text-slate-400">{mejl ? 'Mejl' : 'Sms'} till {u.till} · slängt</p>;
  }

  return (
    <div className="mt-4 rounded-2xl border border-slate-200 bg-white overflow-hidden mb-tona">
      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-100 text-[13px]">
        <span className="font-medium text-slate-800">{mejl ? (u.svar ? 'Svar' : 'Mejl') : 'Sms'}</span>
        <span className="text-slate-500 truncate">till {u.till}</span>
        {!oppet && <span className="ml-auto shrink-0 text-slate-500">{UTKAST_STATUS[status] ?? status}</span>}
      </div>
      {mejl && (u.svar
        ? (amne && <p className="px-4 pt-3 text-[13px] text-slate-500 truncate">Ämne: {amne}</p>)
        : (
          <input value={amne} onChange={(e) => setAmne(e.target.value)} disabled={!oppet} placeholder="Ämne"
            className="w-full px-4 pt-3 text-[14px] font-medium text-slate-900 bg-transparent outline-none placeholder:text-slate-400 disabled:text-slate-600" />
        ))}
      <textarea ref={ruta} value={text} onChange={(e) => setText(e.target.value)} onBlur={spara} readOnly={!oppet} rows={3}
        className={`block w-full px-4 py-3 text-[15px] leading-7 bg-transparent resize-none outline-none ${oppet ? 'text-slate-800' : 'text-slate-500'}`} />
      {(oppet || fel) && (
        <div className="flex items-center gap-2 px-3 py-2.5 border-t border-slate-100">
          {oppet && (
            <>
              <button onClick={skicka} disabled={upptagen || !text.trim()}
                className="px-4 py-1.5 rounded-full bg-[#173b57] text-white text-[13px] font-medium hover:bg-[#1f4b6e] disabled:opacity-50 transition">
                Skicka
              </button>
              <button onClick={slang} disabled={upptagen}
                className="px-3 py-1.5 rounded-full text-[13px] text-slate-500 hover:text-slate-800 hover:bg-slate-100 disabled:opacity-50 transition">
                Släng
              </button>
            </>
          )}
          {fel && <span className="text-[12.5px] text-slate-500">{fel}</span>}
        </div>
      )}
    </div>
  );
}

/** Verktygen i följd: skimrar medan de pågår, sedan en rad som går att fälla ut. */
function VerktygBlock({ steg, sekunder, pagar, ny }: { steg: Steg[]; sekunder: number | null; pagar: boolean; ny: boolean }) {
  const [oppen, setOppen] = useState(false);
  if (pagar) {
    const sista = steg[steg.length - 1].namn;
    return (
      <div className={`mt-6 h-7 flex items-center ${ny ? 'mb-tona' : ''}`} aria-live="polite">
        <span key={sista + steg.length} className="mb-skimmer text-[15px] font-medium mb-tona">{VERKTYG_NU[sista] ?? 'Arbetar'}</span>
      </div>
    );
  }
  const rubrik = sekunder ? `Arbetade i ${sekunder < 60 ? `${sekunder} s` : `${Math.round(sekunder / 60)} min`}` : `Använde ${steg.length} verktyg`;
  return (
    <div className={`mt-6 ${ny ? 'mb-tona' : ''}`}>
      <button onClick={() => setOppen((o) => !o)}
        className="flex items-center gap-1 text-[14px] text-slate-500 hover:text-slate-800 transition">
        {rubrik}
        <Ikon d={IKON.chevron} className={`w-3.5 h-3.5 transition-transform ${oppen ? 'rotate-90' : ''}`} bredd={2.2} />
      </button>
      {oppen && (
        <ol className="mt-2 ml-1 pl-4 border-l-2 border-slate-100 space-y-2.5 mb-tona">
          {steg.map((s, i) => <StegRad key={i} s={s} />)}
        </ol>
      )}
    </div>
  );
}

// ---------- Anteckningar ----------

function Rubrik({ children }: { children: React.ReactNode }) {
  return <h3 className="text-[11px] font-semibold uppercase tracking-widest text-slate-400 mb-2 mt-6 first:mt-0">{children}</h3>;
}

function AnteckningarPanel() {
  const [data, setData] = useState<{ oppna: Arende[]; klara: Arende[]; anteckningar: Anteckning[] } | null>(null);
  const [fel, setFel] = useState('');
  const [ny, setNy] = useState('');
  const [oppen, setOppen] = useState<string | null>(null);

  const hamta = useCallback(() => {
    fetch('/api/admin/agent/anteckningar').then((r) => r.json()).then((d) => {
      if (d.error) setFel(d.error); else setData(d);
    }).catch(() => setFel('Kunde inte hämta anteckningarna'));
  }, []);
  useEffect(hamta, [hamta]);

  const post = async (body: Record<string, unknown>) => {
    setFel('');
    const res = await fetch('/api/admin/agent/anteckningar', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }).catch(() => null);
    const d = await res?.json().catch(() => ({}));
    if (!res?.ok) setFel(d?.error || 'Det gick inte');
    hamta();
    return !!res?.ok;
  };

  if (fel && !data) return <p className="text-sm text-slate-600">{fel}</p>;
  if (!data) return <p className="text-sm text-slate-400">Hämtar…</p>;

  const idag = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' });
  const nu = data.oppna.filter((a) => a.datum && a.datum <= idag);
  const sen = data.oppna.filter((a) => a.datum && a.datum > idag);
  const utan = data.oppna.filter((a) => !a.datum);
  const generella = data.anteckningar.filter((a) => a.omfang === 'generell');
  const perKund = data.anteckningar.filter((a) => a.omfang !== 'generell');

  const ArendeRad = ({ a }: { a: Arende }) => (
    <li>
      <button onClick={() => setOppen(oppen === a.id ? null : a.id)} className="w-full text-left px-4 py-3 hover:bg-slate-50/80">
        <div className="flex items-start gap-2">
          <span className="flex-1 min-w-0 text-sm text-slate-800">{a.titel}</span>
          {a.datum && <span className="text-[11px] text-slate-400 shrink-0 mt-0.5">{dag(a.datum)}</span>}
        </div>
        <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-400">
          {a.person_namn && <span className="truncate">{a.person_namn}</span>}
        </div>
      </button>
      {oppen === a.id && (a.beskrivning || a.ai_motivering) && (
        <div className="px-4 pb-3 text-sm text-slate-600 space-y-1.5 whitespace-pre-wrap">
          {a.beskrivning && <p>{a.beskrivning}</p>}
          {a.ai_motivering && <p className="text-slate-500 italic">{a.ai_motivering}</p>}
        </div>
      )}
    </li>
  );

  const Lista = ({ rader }: { rader: Arende[] }) => (
    <ul className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
      {rader.map((a) => <ArendeRad key={a.id} a={a} />)}
    </ul>
  );

  const AnteckningRad = ({ a }: { a: Anteckning }) => (
    <li className="group px-4 py-3 flex gap-3">
      <div className="flex-1 min-w-0">
        <p className="text-sm text-slate-800 whitespace-pre-wrap">{a.text}</p>
        <p className="text-[11px] text-slate-400 mt-0.5">{a.omfang === 'generell' ? '' : `${a.person_namn || a.email || a.telefon} · `}{tid(a.created_at)}</p>
      </div>
      <button onClick={() => post({ action: 'bort', id: a.id })} aria-label="Ta bort"
        className="sm:opacity-0 sm:group-hover:opacity-100 shrink-0 self-start p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition">
        <svg viewBox="0 0 20 20" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M5 5l10 10M15 5L5 15" /></svg>
      </button>
    </li>
  );

  return (
    <div>
      <p className="text-sm text-slate-500 mb-5">
        Minnesanteckningarna följer med i allt medarbetaren gör. Under dem ligger ärendena den själv har skapat; övriga ärenden finns på Ärenden.
      </p>
      {fel && <p className="text-sm text-slate-600 mb-4">{fel}</p>}

      <Rubrik>Att minnas</Rubrik>
      <ul className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
        {generella.map((a) => <AnteckningRad key={a.id} a={a} />)}
        <li className="px-4 py-2.5">
          <form onSubmit={async (e) => { e.preventDefault(); if (ny.trim() && await post({ action: 'ny', text: ny })) setNy(''); }}>
            <input value={ny} onChange={(e) => setNy(e.target.value)} placeholder="Lägg till något den alltid ska veta…"
              className="w-full text-sm bg-transparent text-slate-800 placeholder:text-slate-400 focus:outline-none" />
          </form>
        </li>
      </ul>

      {!!perKund.length && (
        <>
          <Rubrik>Om kunder</Rubrik>
          <ul className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
            {perKund.map((a) => <AnteckningRad key={a.id} a={a} />)}
          </ul>
        </>
      )}

      <Rubrik>Att göra nu · {nu.length}</Rubrik>
      {nu.length ? <Lista rader={nu} /> : <p className="text-sm text-slate-400">Inget just nu.</p>}

      {!!sen.length && (<><Rubrik>Kommande · {sen.length}</Rubrik><Lista rader={sen} /></>)}
      {!!utan.length && (<><Rubrik>Utan datum · {utan.length}</Rubrik><Lista rader={utan} /></>)}

      {!!data.klara.length && (
        <>
          <Rubrik>Avklarat senaste veckan</Rubrik>
          <ul className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
            {data.klara.map((a) => (
              <li key={a.id} className="px-4 py-3">
                <p className="text-sm text-slate-500 line-through decoration-slate-300">{a.titel}</p>
                {a.ai_motivering && <p className="text-[12px] text-slate-500 mt-0.5">{a.ai_motivering}</p>}
                <p className="text-[11px] text-slate-400 mt-0.5">{a.person_namn ? `${a.person_namn} · ` : ''}{tid(a.klar_at)}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

// ---------- Godkänn ----------

function GodkannPanel({ onAndrat }: { onAndrat: (antal: number) => void }) {
  const [vantar, setVantar] = useState<Forslag[] | null>(null);
  const [beslutade, setBeslutade] = useState<Forslag[]>([]);
  const [filer, setFiler] = useState<Record<string, Fil>>({});
  const [fel, setFel] = useState('');
  const [upptagen, setUpptagen] = useState<string | null>(null);

  const hamta = useCallback(() => {
    fetch('/api/admin/agent/forslag').then((r) => r.json()).then((d) => {
      if (d.error) { setFel(d.error); return; }
      setVantar(d.vantar); setBeslutade(d.beslutade); setFiler(d.filer); onAndrat(d.vantar.length);
    }).catch(() => setFel('Kunde inte hämta förslagen'));
  }, [onAndrat]);
  useEffect(hamta, [hamta]);

  const besluta = async (id: string, beslut: 'godkann' | 'avsla') => {
    setFel('');
    setUpptagen(id);
    const res = await fetch('/api/admin/agent/forslag', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, beslut }),
    }).catch(() => null);
    const d = await res?.json().catch(() => ({}));
    if (!res?.ok) setFel(d?.error || 'Det gick inte');
    setUpptagen(null);
    hamta();
  };

  const FilLank = ({ id }: { id?: string }) => {
    const f = id ? filer[id] : undefined;
    if (!f) return <span className="text-slate-400">(borttaget underlag)</span>;
    return (
      <span>
        {f.lank ? <a href={f.lank} target="_blank" rel="noreferrer" className="text-blue-700 hover:underline">{f.namn}</a> : f.namn}
        <span className="text-slate-400"> · inkom {f.inkom}{f.ar ? ` · år ${f.ar}` : ''}{f.sortering === 'ovrigt' ? ' · övrig fil' : ''}</span>
        {f.bokfort && <span className="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">redan bokfört</span>}
      </span>
    );
  };

  return (
    <div>
      <p className="text-sm text-slate-500 mb-5">Ändringar av underlag gör medarbetaren aldrig själv. De väntar här tills någon av er säger ja.</p>
      {fel && <p className="text-slate-600 text-sm mb-4">{fel}</p>}
      {!vantar && !fel && <p className="text-slate-400 text-sm">Hämtar…</p>}
      {vantar && !vantar.length && <p className="text-slate-400 text-sm mb-6">Inga förslag väntar.</p>}
      {!!vantar?.length && (
        <ul className="space-y-3 mb-8">
          {vantar.map((f) => (
            <li key={f.id} className="bg-white border border-slate-200 rounded-xl p-4 text-sm space-y-1.5">
              <p className="font-medium text-slate-900">
                {ATGARD[f.atgard] ?? f.atgard}{f.atgard === 'andra_ar' && f.data?.ar ? ` till ${f.data.ar}` : ''}
              </p>
              <p className="text-slate-500">{f.person_namn || f.person_key} · {tid(f.created_at)}</p>
              <p><FilLank id={f.underlag_id} /></p>
              {f.atgard === 'byt_fil' && <p className="text-slate-600">Ersätts av: <FilLank id={f.data?.ny_underlag_id} /></p>}
              {f.motivering && <p className="text-slate-600">{f.motivering}</p>}
              <div className="flex gap-2 pt-2">
                <button onClick={() => besluta(f.id, 'godkann')} disabled={upptagen === f.id}
                  className="px-3 py-1.5 text-sm rounded-lg bg-slate-900 hover:bg-slate-700 text-white font-medium disabled:opacity-40">
                  Godkänn
                </button>
                <button onClick={() => besluta(f.id, 'avsla')} disabled={upptagen === f.id}
                  className="px-3 py-1.5 text-sm rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40">
                  Avslå
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {!!beslutade.length && (
        <>
          <Rubrik>Senast avgjorda</Rubrik>
          <ul className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {beslutade.map((f) => (
              <li key={f.id} className="px-4 py-2.5 text-sm">
                <p className="text-slate-700 truncate">{ATGARD[f.atgard] ?? f.atgard} · {f.person_namn || f.person_key}</p>
                <p className="text-[11px] text-slate-400">
                  {f.status === 'godkand' ? 'Godkänt' : f.status === 'avslagen' ? 'Avslaget' : 'Gick inte'} {tid(f.beslutad_at)}
                  {f.fel && ` · ${f.fel}`}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

// ---------- Körningar ----------

function KorningarPanel() {
  const [jobb, setJobb] = useState<Jobb[] | null>(null);
  const [kostnad, setKostnad] = useState(0);
  const [info, setInfo] = useState<{ pa: boolean; skickar: boolean } | null>(null);
  const [oppen, setOppen] = useState<string | null>(null);
  const [anrop, setAnrop] = useState<{ anrop: Anrop[]; session: string | null } | null>(null);
  const [fel, setFel] = useState('');
  const [meddelande, setMeddelande] = useState('');

  const hamta = useCallback(() => {
    fetch('/api/admin/agent/korningar').then((r) => r.json()).then((d) => {
      if (d.error) { setFel(d.error); return; }
      setJobb(d.jobb); setKostnad(d.kostnad30d); setInfo({ pa: d.pa, skickar: d.skickar });
    }).catch(() => setFel('Kunde inte hämta körningarna'));
  }, []);
  useEffect(hamta, [hamta]);

  const visa = async (id: string) => {
    if (oppen === id) { setOppen(null); return; }
    setOppen(id);
    setAnrop(null);
    const d = await fetch(`/api/admin/agent/korningar?id=${id}`).then((r) => r.json()).catch(() => null);
    setAnrop(d && !d.error ? d : { anrop: [], session: null });
  };

  const gor = async (action: 'kor' | 'morgon') => {
    setMeddelande('');
    const res = await fetch('/api/admin/agent/korningar', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }),
    }).catch(() => null);
    const d = await res?.json().catch(() => ({}));
    setMeddelande(res?.ok ? (action === 'morgon' ? 'Morgonrundan startar om ungefär en minut.' : 'Kön körs.') : d?.error || 'Det gick inte');
    setTimeout(hamta, 1500);
  };

  return (
    <div>
      {info && (
        <p className="text-sm text-slate-500 mb-3">
          {info.pa ? 'Påslagen' : 'Avstängd'} · {info.skickar ? 'skickar själv' : 'allt blir utkast'} · {kostnad.toFixed(2)} USD senaste 30 dagarna
        </p>
      )}
      <div className="flex gap-2 mb-5">
        <button onClick={() => gor('morgon')} className="px-3 py-1.5 text-sm rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50">Starta morgonrunda</button>
        <button onClick={() => gor('kor')} className="px-3 py-1.5 text-sm rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50">Kör kön nu</button>
      </div>
      {meddelande && <p className="text-sm text-slate-600 mb-4">{meddelande}</p>}
      {fel && <p className="text-slate-600 text-sm mb-4">{fel}</p>}
      {!jobb && !fel && <p className="text-slate-400 text-sm">Hämtar…</p>}
      {jobb && !jobb.length && <p className="text-slate-400 text-sm">Inga körningar än.</p>}
      {!!jobb?.length && (
        <ul className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
          {jobb.map((j) => (
            <li key={j.id}>
              <button onClick={() => visa(j.id)} className="w-full text-left px-4 py-3 hover:bg-slate-50/80">
                <div className="flex items-center gap-2 text-sm">
                  <span className="font-medium text-slate-900">{TYP[j.typ] ?? j.typ}</span>
                  {j.person_key && <span className="text-slate-500 truncate">{j.person_key}</span>}
                  <span className="ml-auto text-[11px] text-slate-400 shrink-0">
                    {j.status === 'vantar' ? 'väntar ' : j.status === 'kor' ? 'arbetar… ' : j.status === 'fel' ? 'stannade ' : ''}
                    {tid(j.created_at)}{j.kostnad_usd != null ? ` · ${Number(j.kostnad_usd).toFixed(2)} $` : ''}
                  </span>
                </div>
                {j.sammanfattning && <p className="text-sm text-slate-600 mt-1 line-clamp-2">{utanMarkdown(j.sammanfattning)}</p>}
                {j.fel && <p className="text-sm text-slate-500 mt-1">{j.fel}</p>}
              </button>
              {oppen === j.id && (
                <div className="px-4 pb-4 text-sm text-slate-800">
                  {j.sammanfattning && (
                    <div className="bg-slate-50 text-slate-800 rounded-lg p-3 mb-3"><DerekText content={j.sammanfattning} /></div>
                  )}
                  {!anrop && <p className="text-slate-400">Hämtar…</p>}
                  {anrop && !anrop.anrop.length && <p className="text-slate-400">Inga verktygsanrop.</p>}
                  {anrop && !!anrop.anrop.length && (
                    <ol className="space-y-2">
                      {anrop.anrop.map((a) => (
                        <li key={a.event_id}>
                          <details>
                            <summary className={`cursor-pointer ${a.fel ? 'text-slate-500' : 'text-slate-700'}`}>
                              {VERKTYG[a.namn] ?? a.namn} <span className="text-[11px] text-slate-400">{tid(a.created_at)}{a.fel ? ' · fel' : ''}</span>
                            </summary>
                            <pre className="mt-1 text-[11px] text-slate-700 bg-slate-50 rounded p-2 overflow-x-auto whitespace-pre-wrap">{JSON.stringify(a.indata, null, 2)}</pre>
                            {a.resultat && <pre className="mt-1 text-[11px] text-slate-700 bg-slate-50 rounded p-2 overflow-x-auto whitespace-pre-wrap max-h-60">{a.resultat}</pre>}
                          </details>
                        </li>
                      ))}
                    </ol>
                  )}
                  {anrop?.session && (
                    <p className="mt-3 text-[11px] text-slate-400 font-mono select-all">{anrop.session}</p>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
