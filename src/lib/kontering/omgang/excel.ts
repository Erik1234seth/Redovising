import ExcelJS from 'exceljs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BETAL_OCH_MOMS } from '@regelverk/konton';
import { kontonamn, laddaRegelverk } from '@regelverk/las';
import { obetaldaFakturor } from '@/lib/kontering/kontantfaktura';
import { pendingInfo } from '@/lib/kontering/kundsvar';
import { lasFragor } from '@/lib/kundfragor/skriv';
import { svarText, type Kundfraga } from '@/lib/kundfragor/typer';
import { OMVAND_NAMN } from '../momsdelar';
import type { Loggsteg, Svar, SvarTransaktion } from './anrop';
import { olasbar } from './filer';
import { utanOmkorda } from './korningar';
import type { Provrad } from './prov';
import type { Resultat, ResultatFil, ResultatTransaktion } from './svar';
import { FONSTER, fonstretI } from './svarstid';

/**
 * Allt om en kunds transaktioner i Flöde som Excel, för att jämföra modeller:
 * vad AI:n föreslog, varför, vad som till slut bokfördes och vad det kostade.
 *
 *   Transaktioner       allt i flikarna Preliminära verifikationer och Granska: en rad per
 *                       transaktion ur den senaste körningen av varje fil, och en per verifikation
 *                       från annat håll (SIE-filer, kassan, för hand). De har bara det som finns bokfört
 *   Konteringsrader     alla verifikationer rad för rad, och de planerade som inte är bokförda
 *   Beslutslogg         AI:ns beslut, ett per rad
 *   Filer utan trans    det AI:n sorterade bort
 *   Tidigare körningar  samma kolumner som Transaktioner, för körningar som ersatts och jämförelser
 *   Körningar           modell, tokens och kostnad per anrop
 *
 * Underlags-ID och Nr är desamma när en fil körs om, så två körningar går att
 * para ihop på dem så länge modellerna läser ut lika många transaktioner.
 */

type Rad = Provrad & { svar: Svar | null };
interface VerRad { radnr: number; konto: string; kontonamn: string | null; belopp: number | string; borttagen: boolean; tillagd: boolean }
interface Ver { id: string; kalla: string; underlag_id: string | null; transaktion_id: string | null; betalning: boolean; serie: string | null; nummer: string | null; datum: string | null; text: string | null; verifikation_rader: VerRad[] }
interface Underlag { id: string; file_name: string; namn: string | null; mime_type: string | null; sortering: string | null; del_av: string | null }
/** Transaktionen i bokföringen, för verifikationer och transaktioner som inte finns i någon körning. */
interface Tx {
  id: string; underlag_id: string; radnr: number | null; datum: string | null; beskrivning: string | null; motpart: string | null; belopp: number | string; moms: number | string | null;
  valuta: string | null; riktning: string | null; anteckning: string | null; vat_nummer: string | null; byrans_anteckning: string | null;
  konteringar: { modell: string; konto: string | null; momssats: number | string | null; motivering: string | null; regler: unknown }[];
}

/** En transaktion med allt som hör till den. */
interface Post {
  rad: Rad;
  fil: ResultatFil;
  t: ResultatTransaktion;
  /** AI:ns svar som det kom, innan byrån eller kunden ändrat något. */
  forst: SvarTransaktion | null;
  /** Transaktionens del av anropets kostnad: jämnt fördelad på transaktionerna i anropet. */
  kostnad: number | null;
}

/** En rad utan körning: värdena efter kolumnens rubrik. Resten av cellerna är tomma. */
interface Ovrig { ovrig: Record<string, Varde> }

type Varde = string | number | null | undefined;
interface Kolumn<T> { rubrik: string; bredd: number; varde: (x: T) => Varde; format?: string }

const KRONOR = '#,##0.00';
const DOLLAR = '0.0000';
const TID = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Stockholm' });
const tid = (d: string | null | undefined) => (d ? TID.format(new Date(d)) : '');
const tal = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const rader = (l: (string | null | undefined | false)[]) => l.filter(Boolean).join('\n');
const unika = (l: string[]) => [...new Set(l)];
/** Kontona som säger vad affären är, utan betalkonto och momskonton. */
const affarskonton = (l: string[]) => unika(l.filter((k) => k && !BETAL_OCH_MOMS.test(k))).sort();

/** Omvänd moms före den nya kontoplanen (2026-12-21): koden la till ett kontopar bredvid AI:ns konto. */
const SPEGELKONTO = /^(45[13]\d|4598)$/;
const arKopplad = (t: ResultatTransaktion) => !!t.kopplad?.startsWith('Kopplad');

async function allaRader<T>(hamta: (fran: number, till: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>, steg = 1000): Promise<T[]> {
  const ut: T[] = [];
  for (let fran = 0; ; fran += steg) {
    const { data, error } = await hamta(fran, fran + steg - 1);
    if (error) throw new Error(error.message);
    ut.push(...((data ?? []) as T[]));
    if ((data ?? []).length < steg) return ut;
  }
}

const delarText = (delar: { konto?: string; momssats: number; belopp: number; moms: number | null }[], huvudkonto?: string | null) =>
  rader(delar.map((d) => `${d.konto ?? huvudkonto ?? ''} ${d.momssats} % ${d.belopp}${d.moms ? ` (moms ${d.moms})` : ''}`));

const KALLA: Record<string, string> = { ai: 'Flöde', sie: 'SIE-fil', manuell: 'Manuell', zettle: 'Zettle', shopify: 'Shopify' };
/** AI:n läser också av färdiga verifikationslistor. De har ingen transaktion. */
const kallan = (v: Ver) => (v.kalla === 'ai' && !v.transaktion_id ? 'Verifikationslista' : KALLA[v.kalla] ?? v.kalla);
const verNr = (v: Ver) => `${v.serie ?? ''}${v.nummer ?? ''}`;

/** Läget i ord, som fliken och delen av Granska transaktionen ligger i (_flode.tsx). */
function lage(t: ResultatTransaktion, vantar: Set<string>, pending: Set<string>): string {
  if (arKopplad(t)) return 'Kopplad till befintlig';
  const klar = !!t.andrad || !!t.godkand || t.kontering?.omdome === 'gron';
  if (!klar) return t.transaktionId && pending.has(t.transaktionId) ? 'Granska: väntar på information' : 'Granska: att avgöra';
  if (t.transaktionId && vantar.has(t.transaktionId)) return 'Granska: väntar på betalning';
  if (t.andrad) return 'Ändrad av byrån';
  if (t.godkand) return 'Godkänd av byrån';
  return t.omkord?.lost ? 'Klar efter kundens svar' : 'Klar direkt';
}

/** Uppgifter ur underlaget som inte har en egen kolumn. */
const EGNA_UPPGIFTER = new Set(['dokumenttyp', 'fakturanummer', 'motpart_land', 'betalsatt', 'betaldatum']);
const uppgift = (t: ResultatTransaktion, falt: string) => {
  const v = t.uppgifter?.[falt];
  return v === null || v === undefined ? '' : String(v);
};
const ovriga = (t: ResultatTransaktion) => rader(Object.entries(t.uppgifter ?? {}).filter(([k]) => !EGNA_UPPGIFTER.has(k))
  .map(([k, v]) => `${k}: ${v && typeof v === 'object' ? JSON.stringify(v) : v}`));

const loggrad = (l: Loggsteg) => `${l.steg}: ${l.uppgift} (${l.kalla}) → ${l.beslut}${[l.konto, ...(l.regler ?? [])].filter(Boolean).length ? ` [${[l.konto, ...(l.regler ?? [])].filter(Boolean).join(', ')}]` : ''}`;

function kolumner(s: {
  underlag: Map<string, Underlag>;
  verifikationer: Map<string, Ver[]>;
  anteckningar: Map<string, string>;
  fragor: Map<string, Kundfraga[]>;
  /** Fakturor vid kontantmetoden som bokförs först när de betalats. */
  vantar: Set<string>;
  /** Transaktionerna som saknar en uppgift. */
  pending: Set<string>;
}): Kolumn<Post>[] {
  const ver = (p: Post) => s.verifikationer.get(p.t.transaktionId ?? '') ?? [];
  const forslag = (p: Post) => affarskonton((p.forst?.kontering?.delar ?? []).map((d) => String(d.konto)));
  const nu = (p: Post) => {
    const bokforda = affarskonton(ver(p).flatMap((v) => v.verifikation_rader.map((r) => r.konto)));
    if (bokforda.length) return bokforda;
    const k = p.t.kontering;
    return affarskonton([k?.konto ?? '', ...(k?.momsdelar ?? []).map((d) => d.konto ?? '')]);
  };
  return [
    { rubrik: 'Fil', bredd: 34, varde: (p) => s.underlag.get(p.fil.underlagId)?.namn?.trim() || p.fil.namn },
    { rubrik: 'Nr i filen', bredd: 8, varde: (p) => p.t.nr },
    { rubrik: 'Datum', bredd: 12, varde: (p) => p.t.datum },
    { rubrik: 'Motpart', bredd: 26, varde: (p) => p.t.motpart },
    { rubrik: 'Beskrivning', bredd: 36, varde: (p) => p.t.beskrivning },
    { rubrik: 'In/ut', bredd: 7, varde: (p) => (p.t.riktning === 'in' ? 'In' : 'Ut') },
    { rubrik: 'Belopp', bredd: 12, format: KRONOR, varde: (p) => p.t.belopp },
    { rubrik: 'Moms', bredd: 11, format: KRONOR, varde: (p) => p.t.moms },
    { rubrik: 'Valuta', bredd: 8, varde: (p) => p.t.valuta },
    { rubrik: 'Belopp SEK', bredd: 12, format: KRONOR, varde: (p) => p.t.kronor?.belopp ?? (p.t.valuta === 'SEK' ? p.t.belopp : null) },
    { rubrik: 'Kurs', bredd: 9, varde: (p) => p.t.kronor?.kurs },
    { rubrik: 'Läge', bredd: 28, varde: (p) => lage(p.t, s.vantar, s.pending) },
    { rubrik: 'Källa', bredd: 17, varde: () => 'Flöde' },
    { rubrik: 'AI:ns status', bredd: 15, varde: (p) => p.forst?.kontering?.status ?? p.t.kontering?.status },
    { rubrik: 'Konto', bredd: 8, varde: (p) => p.t.kontering?.konto },
    { rubrik: 'Kontonamn', bredd: 32, varde: (p) => p.t.kontering?.kontonamn },
    { rubrik: 'Momssats %', bredd: 10, varde: (p) => tal(p.t.kontering?.momssats) },
    { rubrik: 'Uppdelning', bredd: 28, varde: (p) => delarText(p.t.kontering?.momsdelar ?? [], p.t.kontering?.konto) },
    { rubrik: 'Omvänd moms', bredd: 24, varde: (p) => (p.t.kontering?.omvand ? OMVAND_NAMN[p.t.kontering.omvand] ?? p.t.kontering.omvand : '') },
    { rubrik: 'AI:ns första svar', bredd: 30, varde: (p) => delarText(p.forst?.kontering?.delar ?? []) },
    { rubrik: 'Samma konto som AI:ns första svar', bredd: 16, varde: (p) => {
      const [f, n] = [forslag(p), nu(p)];
      if (arKopplad(p.t) || !f.length || !n.length) return '';
      return f.join() === n.filter((k) => f.includes(k) || !SPEGELKONTO.test(k)).join() ? 'Ja' : 'Nej';
    } },
    { rubrik: 'Motivering', bredd: 60, varde: (p) => p.t.kontering?.motivering },
    { rubrik: 'Beslutslogg', bredd: 80, varde: (p) => rader((p.t.kontering?.logg ?? []).map(loggrad)) },
    { rubrik: 'Regler', bredd: 22, varde: (p) => (p.t.kontering?.regler ?? []).join(', ') },
    { rubrik: 'Flaggor', bredd: 50, varde: (p) => rader((p.t.kontering?.flaggor ?? []).map((f) => f.text)) },
    { rubrik: 'Saknas', bredd: 50, varde: (p) => rader((p.t.saknas ?? []).map((x) => `${x.vad}: ${x.varfor}`)) },
    { rubrik: 'Fråga till kunden', bredd: 40, varde: (p) => rader((s.fragor.get(p.t.transaktionId ?? '') ?? []).map((f) => f.fraga)) },
    { rubrik: 'Kundens svar', bredd: 34, varde: (p) => rader((s.fragor.get(p.t.transaktionId ?? '') ?? []).map((f) => svarText(f.svar))) },
    { rubrik: 'Dubblett', bredd: 10, varde: (p) => p.t.dublett?.status },
    { rubrik: 'Dubblett, motivering', bredd: 44, varde: (p) => rader([p.t.dublett?.refText && `Av ${p.t.dublett.refText}`, p.t.dublett?.motivering]) },
    { rubrik: 'Verifikation', bredd: 14, varde: (p) => (ver(p).length ? ver(p).map(verNr).join(', ') : arKopplad(p.t) ? '' : 'Inte bokförd') },
    { rubrik: 'Fel', bredd: 30, varde: (p) => p.t.fel },
    { rubrik: 'AI:ns anteckning', bredd: 44, varde: (p) => p.t.anteckning },
    { rubrik: 'Byråns anteckning', bredd: 34, varde: (p) => s.anteckningar.get(p.t.transaktionId ?? '') },
    { rubrik: 'Dokumenttyp', bredd: 14, varde: (p) => uppgift(p.t, 'dokumenttyp') },
    { rubrik: 'Fakturanummer', bredd: 16, varde: (p) => uppgift(p.t, 'fakturanummer') },
    { rubrik: 'Land', bredd: 7, varde: (p) => uppgift(p.t, 'motpart_land') },
    { rubrik: 'VAT-nummer', bredd: 18, varde: (p) => p.t.vat_nummer },
    { rubrik: 'Betalsätt', bredd: 13, varde: (p) => uppgift(p.t, 'betalsatt') },
    { rubrik: 'Betaldatum', bredd: 12, varde: (p) => uppgift(p.t, 'betaldatum') },
    { rubrik: 'Övriga uppgifter', bredd: 40, varde: (p) => ovriga(p.t) },
    { rubrik: 'Modell', bredd: 16, varde: (p) => p.rad.modell },
    { rubrik: 'Körd', bredd: 17, varde: (p) => tid(p.rad.created_at) },
    { rubrik: 'Ungefärlig kostnad USD', bredd: 13, format: DOLLAR, varde: (p) => p.kostnad },
    { rubrik: 'Kundens filnamn', bredd: 34, varde: (p) => s.underlag.get(p.fil.underlagId)?.file_name },
    { rubrik: 'Underlags-ID', bredd: 38, varde: (p) => p.fil.underlagId },
    { rubrik: 'Transaktions-ID', bredd: 38, varde: (p) => p.t.transaktionId },
    { rubrik: 'Körnings-ID', bredd: 38, varde: (p) => p.rad.korning },
  ];
}

/** Excel tar högst 32 767 tecken i en cell, och vissa styrtecken gör filen trasig. */
// eslint-disable-next-line no-control-regex
const ren = (v: Varde) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, 32_000) : v ?? null);

function blad<T>(wb: ExcelJS.Workbook, namn: string, kol: Kolumn<T>[], data: T[], frysta = 0) {
  const ws = wb.addWorksheet(namn, { views: [{ state: 'frozen', xSplit: frysta, ySplit: 1 }] });
  ws.columns = kol.map((k) => ({
    header: k.rubrik, width: k.bredd,
    style: { alignment: { vertical: 'top', wrapText: k.bredd >= 20 }, ...(k.format ? { numFmt: k.format } : {}) },
  }));
  for (const x of data) ws.addRow(kol.map((k) => ren(k.varde(x))));
  const huvud = ws.getRow(1);
  huvud.font = { bold: true };
  huvud.alignment = { vertical: 'top', wrapText: true };
  huvud.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0F2FE' } }; });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: kol.length } };
}

export async function flodeExcel(supabase: SupabaseClient, userId: string): Promise<{ fil: Buffer; transaktioner: number }> {
  await laddaRegelverk(supabase);
  const [korningar, underlagen, verifikationer, transaktioner, fragorna, obetalda, pending] = await Promise.all([
    // Svaren är stora, så de hämtas några åt gången
    allaRader<Rad>((a, b) => supabase.from('kontering_prov')
      .select('id, created_at, user_id, korning, del, delar, status, modell, jamfor_med, underlag_ids, filer, varningar, svar, resultat, usage, kostnad_usd, fel, klar_at')
      .eq('user_id', userId).order('created_at', { ascending: false }).order('del').order('id').range(a, b), 25),
    allaRader<Underlag>((a, b) => supabase.from('bokforing_underlag').select('id, file_name, namn, mime_type, sortering, del_av').eq('user_id', userId).order('id').range(a, b)),
    allaRader<Ver>((a, b) => supabase.from('verifikationer')
      .select('id, kalla, underlag_id, transaktion_id, betalning, serie, nummer, datum, text, verifikation_rader(radnr, konto, kontonamn, belopp, borttagen, tillagd)')
      .eq('user_id', userId).order('betalning').order('id').range(a, b), 500),
    allaRader<Tx>((a, b) => supabase.from('transaktioner')
      .select('id, underlag_id, radnr, datum, beskrivning, motpart, belopp, moms, valuta, riktning, anteckning, vat_nummer, byrans_anteckning, konteringar(modell, konto, momssats, motivering, regler)')
      .eq('user_id', userId).not('underlag_id', 'is', null).order('id').range(a, b), 500),
    lasFragor(supabase, userId),
    obetaldaFakturor(supabase, userId),
    pendingInfo(supabase, userId),
  ]);

  const underlag = new Map(underlagen.map((u) => [u.id, u]));
  const perTx = new Map<string, Ver[]>();
  for (const v of verifikationer) {
    v.verifikation_rader = v.verifikation_rader.filter((r) => !r.borttagen && !r.tillagd).sort((a, b) => a.radnr - b.radnr);
    if (v.transaktion_id) perTx.set(v.transaktion_id, [...(perTx.get(v.transaktion_id) ?? []), v]);
  }
  const fragor = new Map<string, Kundfraga[]>();
  for (const f of fragorna) {
    if (f.status === 'borttagen' || f.status === 'inaktuell') continue;
    for (const id of f.transaktion_ids ?? []) fragor.set(id, [...(fragor.get(id) ?? []), f]);
  }

  const antalI = (r: Rad) => ((r.resultat as Resultat | null)?.filer ?? []).reduce((n, f) => n + f.transaktioner.length, 0);
  // Kostnaden delas på allt som var med i anropet, också filer som körts om sedan dess
  const perAnrop = new Map(korningar.map((r) => [r.id, r.kostnad_usd !== null && antalI(r) ? Number(r.kostnad_usd) / antalI(r) : null]));
  const poster = (l: Rad[]): Post[] => l.flatMap((rad) => ((rad.resultat as Resultat | null)?.filer ?? []).flatMap((fil) => fil.transaktioner.map((t) => ({
    rad, fil, t,
    forst: rad.svar?.filer?.find((f) => String(f.fil).trim().toUpperCase() === fil.fil.toUpperCase())?.transaktioner?.[t.nr - 1] ?? null,
    kostnad: perAnrop.get(rad.id) ?? null,
  }))));

  const gallande = utanOmkorda(korningar.filter((r) => !r.jamfor_med));
  const nyckel = (r: Rad, f: ResultatFil) => `${r.id}|${f.fil}`;
  const gallandeFiler = new Set(gallande.flatMap((r) => ((r.resultat as Resultat | null)?.filer ?? []).map((f) => nyckel(r, f))));
  const pa = (l: Post[]) => l.sort((a, b) => (b.t.datum ?? '').localeCompare(a.t.datum ?? ''));
  const nu = pa(poster(gallande));
  const tidigare = pa(poster(korningar)).filter((p) => !gallandeFiler.has(nyckel(p.rad, p.fil)));

  const wb = new ExcelJS.Workbook();
  const kol = kolumner({
    underlag, verifikationer: perTx, fragor, vantar: new Set(obetalda.map((t) => t.id)), pending: new Set(Object.keys(pending)),
    anteckningar: new Map(transaktioner.flatMap((t) => (t.byrans_anteckning ? [[t.id, t.byrans_anteckning] as const] : []))),
  });
  const filnamn = (id: string | null) => { const u = underlag.get(id ?? ''); return u ? u.namn?.trim() || u.file_name : ''; };
  const namnet = (p: Post) => filnamn(p.fil.underlagId) || p.fil.namn;

  // Verifikationerna som inte hör till någon rad i körningarna: SIE-filer, listor, kassan, för hand och det gamla flödet
  const iKorning = new Set(nu.flatMap((p) => (!arKopplad(p.t) && p.t.transaktionId ? [p.t.transaktionId] : [])));
  const ovrigaVer = verifikationer.filter((v) => !v.transaktion_id || !iKorning.has(v.transaktion_id));
  const tx = new Map(transaktioner.map((t) => [t.id, t]));
  /** Det som står på transaktionen, för en rad utan körning. */
  const urTx = (t: Tx | undefined): Record<string, Varde> => {
    if (!t) return {};
    const k = t.konteringar[0];
    return {
      'Nr i filen': t.radnr, Motpart: t.motpart, Beskrivning: t.beskrivning, 'In/ut': t.riktning === 'in' ? 'In' : 'Ut',
      Moms: t.moms === null ? null : Number(t.moms), 'Momssats %': k?.momssats === null || k?.momssats === undefined ? null : Number(k.momssats),
      Motivering: k?.motivering, Regler: Array.isArray(k?.regler) ? k.regler.join(', ') : '', Modell: k?.modell,
      'AI:ns anteckning': t.anteckning, 'Byråns anteckning': t.byrans_anteckning, 'VAT-nummer': t.vat_nummer, 'Transaktions-ID': t.id,
    };
  };
  const urFil = (id: string | null): Record<string, Varde> => ({ Fil: filnamn(id), 'Kundens filnamn': underlag.get(id ?? '')?.file_name, 'Underlags-ID': id });
  const verRad = (v: Ver): Ovrig => {
    const t = tx.get(v.transaktion_id ?? '');
    const omslutning = Math.round(v.verifikation_rader.reduce((n, r) => n + Math.max(0, Number(r.belopp)), 0) * 100) / 100;
    // Kontot som säger vad affären är. En ren överföring har bara betalkonton, och då gäller den största raden
    const storst = [...v.verifikation_rader].sort((x, y) => Math.abs(Number(y.belopp)) - Math.abs(Number(x.belopp)));
    const utanBetalning = storst.filter((r) => !BETAL_OCH_MOMS.test(r.konto));
    const utanSpegel = utanBetalning.filter((r) => !SPEGELKONTO.test(r.konto));
    const affar = utanSpegel.length ? utanSpegel : utanBetalning;
    const huvud = affar[0] ?? storst.find((r) => r.konto !== '1930') ?? storst[0];
    return { ovrig: {
      ...urTx(t), ...urFil(v.underlag_id), Datum: v.datum, Beskrivning: v.text || t?.beskrivning, Belopp: omslutning, Valuta: 'SEK', 'Belopp SEK': omslutning,
      Läge: 'Bokförd', Källa: kallan(v), Konto: huvud?.konto, Kontonamn: huvud && (huvud.kontonamn || kontonamn(huvud.konto)),
      Uppdelning: affar.length > 1 ? rader(affar.map((r) => `${r.konto} ${Number(r.belopp)}`)) : '', Verifikation: verNr(v),
    } };
  };
  // Det gamla flödets transaktioner i filer som aldrig körts i Flöde, när de inte är bokförda
  const korda = new Set(korningar.filter((r) => r.status === 'klar' && !r.jamfor_med).flatMap((r) => r.underlag_ids ?? []));
  const gamla = transaktioner.filter((t) => !korda.has(t.underlag_id) && !perTx.has(t.id)).map((t): Ovrig => {
    const konto = t.konteringar[0]?.konto ?? null;
    return { ovrig: {
      ...urTx(t), ...urFil(t.underlag_id), Datum: t.datum, Belopp: Math.abs(Number(t.belopp) || 0), Valuta: t.valuta ?? 'SEK',
      'Belopp SEK': (t.valuta ?? 'SEK') === 'SEK' ? Math.abs(Number(t.belopp) || 0) : null,
      Läge: 'Inte bokförd', Källa: 'Gamla flödet', Konto: konto, Kontonamn: konto && kontonamn(konto), Verifikation: 'Inte bokförd',
    } };
  });
  const alla: (Post | Ovrig)[] = [...nu, ...ovrigaVer.map(verRad), ...gamla];
  const dag = (x: Post | Ovrig) => String(('ovrig' in x ? x.ovrig.Datum : x.t.datum) ?? '');
  alla.sort((x, y) => dag(y).localeCompare(dag(x)));
  blad<Post | Ovrig>(wb, 'Transaktioner', kol.map((k) => ({ ...k, varde: (x) => ('ovrig' in x ? x.ovrig[k.rubrik] : k.varde(x)) })), alla, 1);

  interface Konteringsrad { ver: string; kalla: string; datum: string | null; motpart?: string | null; beskrivning?: string | null; konto: string; namn: string; belopp: number; fil: string; nr?: number | null; underlagId: string | null }
  const urVer = (v: Ver, x: Pick<Konteringsrad, 'motpart' | 'beskrivning' | 'fil' | 'nr' | 'underlagId'>) => v.verifikation_rader.map((r): Konteringsrad => ({
    ...x, ver: verNr(v), kalla: kallan(v), datum: v.datum, konto: r.konto, namn: r.kontonamn || kontonamn(r.konto), belopp: Number(r.belopp),
  }));
  const konteringsrader = [
    // En kopplad rad är samma affär som en annan, så dess belopp får inte räknas en gång till
    ...nu.filter((p) => !arKopplad(p.t)).flatMap((p): Konteringsrad[] => {
      const x = { motpart: p.t.motpart, beskrivning: p.t.beskrivning, fil: namnet(p), nr: p.t.nr, underlagId: p.fil.underlagId };
      const bokforda = perTx.get(p.t.transaktionId ?? '') ?? [];
      if (bokforda.length) return bokforda.flatMap((v) => urVer(v, x));
      // Inte bokförd: verifikationen som den skulle bli
      const planerad = (l: { konto: string; kontonamn: string; belopp: number }[] | null | undefined, datum: string | null) =>
        (l ?? []).map((r) => ({ ...x, ver: 'Inte bokförd', kalla: 'Flöde', datum, konto: r.konto, namn: r.kontonamn, belopp: r.belopp }));
      return [...planerad(p.t.verifikation, p.t.faktura?.datum ?? p.t.datum), ...planerad(p.t.faktura?.betalning.rader, p.t.faktura?.betalning.datum ?? null)];
    }),
    ...ovrigaVer.flatMap((v) => {
      const t = tx.get(v.transaktion_id ?? '');
      return urVer(v, { motpart: t?.motpart, beskrivning: v.text || t?.beskrivning, fil: filnamn(v.underlag_id), nr: t?.radnr, underlagId: v.underlag_id });
    }),
  ].sort((x, y) => (y.datum ?? '').localeCompare(x.datum ?? ''));
  blad<Konteringsrad>(wb, 'Konteringsrader', [
    { rubrik: 'Verifikation', bredd: 14, varde: (r) => r.ver },
    { rubrik: 'Källa', bredd: 17, varde: (r) => r.kalla },
    { rubrik: 'Datum', bredd: 12, varde: (r) => r.datum },
    { rubrik: 'Motpart', bredd: 26, varde: (r) => r.motpart },
    { rubrik: 'Beskrivning', bredd: 36, varde: (r) => r.beskrivning },
    { rubrik: 'Konto', bredd: 8, varde: (r) => r.konto },
    { rubrik: 'Kontonamn', bredd: 40, varde: (r) => r.namn },
    { rubrik: 'Debet', bredd: 13, format: KRONOR, varde: (r) => (r.belopp > 0 ? r.belopp : null) },
    { rubrik: 'Kredit', bredd: 13, format: KRONOR, varde: (r) => (r.belopp < 0 ? -r.belopp : null) },
    { rubrik: 'Fil', bredd: 34, varde: (r) => r.fil },
    { rubrik: 'Nr i filen', bredd: 8, varde: (r) => r.nr },
    { rubrik: 'Underlags-ID', bredd: 38, varde: (r) => r.underlagId },
  ], konteringsrader);

  blad<{ p: Post; l: Loggsteg; i: number }>(wb, 'Beslutslogg', [
    { rubrik: 'Fil', bredd: 34, varde: (r) => namnet(r.p) },
    { rubrik: 'Nr i filen', bredd: 8, varde: (r) => r.p.t.nr },
    { rubrik: 'Datum', bredd: 12, varde: (r) => r.p.t.datum },
    { rubrik: 'Motpart', bredd: 26, varde: (r) => r.p.t.motpart },
    { rubrik: 'Steg', bredd: 6, varde: (r) => r.i + 1 },
    { rubrik: 'Gäller', bredd: 12, varde: (r) => r.l.steg },
    { rubrik: 'Uppgift', bredd: 50, varde: (r) => r.l.uppgift },
    { rubrik: 'Står i', bredd: 19, varde: (r) => r.l.kalla },
    { rubrik: 'Beslut', bredd: 60, varde: (r) => r.l.beslut },
    { rubrik: 'Konto', bredd: 8, varde: (r) => r.l.konto },
    { rubrik: 'Regler', bredd: 24, varde: (r) => (r.l.regler ?? []).join(', ') },
    { rubrik: 'Modell', bredd: 16, varde: (r) => r.p.rad.modell },
    { rubrik: 'Underlags-ID', bredd: 38, varde: (r) => r.p.fil.underlagId },
  ], nu.flatMap((p) => (p.t.kontering?.logg ?? []).map((l, i) => ({ p, l, i }))));

  type Tomfil = { id: string; namn: string; sort: string; vad: string; hande: string; rad?: Rad };
  const tomma = gallande.flatMap((rad): Tomfil[] => {
    const res = rad.resultat as Resultat | null;
    return [
      ...(res?.filer ?? []).filter((f) => !f.transaktioner.length)
        .map((f) => ({ id: f.underlagId, namn: f.namn, sort: f.sort ?? 'Inget svar', vad: f.vad, hande: rader([f.delAv && `Sida av ${f.delAv}`, f.skrivet]), rad })),
      ...(res?.hoppade ?? rad.varningar ?? []).map((h) => ({ id: h.underlagId, namn: h.namn, sort: h.delvis ? 'Delvis läst' : 'Kördes inte', vad: '', hande: h.orsak, rad })),
    ];
  });
  // Filerna i Granska som AI:n inte kan läsa har aldrig körts
  const redan = new Set(tomma.map((f) => f.id));
  for (const f of underlagen) {
    const orsak = f.sortering === 'ovrigt' || f.del_av || redan.has(f.id) ? null : olasbar({ file_name: f.file_name, mime_type: f.mime_type });
    if (orsak) tomma.push({ id: f.id, namn: f.file_name, sort: 'Kan inte läsas', vad: '', hande: orsak });
  }
  blad<Tomfil>(wb, 'Filer utan transaktioner', [
    { rubrik: 'Fil', bredd: 40, varde: (f) => underlag.get(f.id)?.namn?.trim() || f.namn },
    { rubrik: 'Sorterad som', bredd: 16, varde: (f) => f.sort },
    { rubrik: 'Vad AI:n såg', bredd: 60, varde: (f) => f.vad },
    { rubrik: 'Vad som hände', bredd: 50, varde: (f) => f.hande },
    { rubrik: 'Modell', bredd: 16, varde: (f) => f.rad?.modell },
    { rubrik: 'Körd', bredd: 17, varde: (f) => tid(f.rad?.created_at) },
    { rubrik: 'Underlags-ID', bredd: 38, varde: (f) => f.id },
  ], tomma);

  if (tidigare.length) {
    // Verifikationen, frågorna och anteckningarna hör till den gällande körningen
    const bara = new Set(['Källa', 'Samma konto som AI:ns första svar', 'Verifikation', 'Fråga till kunden', 'Kundens svar', 'Byråns anteckning']);
    blad<Post>(wb, 'Tidigare körningar', [
      { rubrik: 'Sort', bredd: 12, varde: (p) => (p.rad.jamfor_med ? 'Jämförelse' : 'Ersatt') },
      ...kol.filter((k) => !bara.has(k.rubrik)),
    ], tidigare, 2);
  }

  type Anvandning = Record<string, Record<string, unknown> | undefined> & Record<string, unknown>;
  const u = (r: Rad) => (r.usage ?? {}) as Anvandning;
  blad<Rad>(wb, 'Körningar', [
    { rubrik: 'Körd', bredd: 17, varde: (r) => tid(r.created_at) },
    { rubrik: 'Modell', bredd: 17, varde: (r) => r.modell },
    { rubrik: 'Svarstid', bredd: 11, varde: (r) => { const f = fonstretI(r.usage); return f ? FONSTER[f.fonster].namn : 'Direkt'; } },
    { rubrik: 'Del', bredd: 8, varde: (r) => `${r.del} av ${r.delar}` },
    { rubrik: 'Status', bredd: 10, varde: (r) => r.status },
    { rubrik: 'Filer', bredd: 8, varde: (r) => r.underlag_ids?.length ?? 0 },
    { rubrik: 'Transaktioner', bredd: 13, varde: antalI },
    { rubrik: 'Kostnad USD', bredd: 13, format: DOLLAR, varde: (r) => (r.kostnad_usd === null ? null : Number(r.kostnad_usd)) },
    { rubrik: 'USD per transaktion', bredd: 13, format: DOLLAR, varde: (r) => perAnrop.get(r.id) },
    { rubrik: 'Indata, tokens (sista anropet)', bredd: 15, varde: (r) => tal(u(r).input_tokens) },
    { rubrik: 'Varav ur cache', bredd: 12, varde: (r) => tal(u(r).input_tokens_details?.cached_tokens) ?? tal(u(r).cache_read_input_tokens) },
    { rubrik: 'Utdata, tokens (sista anropet)', bredd: 15, varde: (r) => tal(u(r).output_tokens) },
    { rubrik: 'Varav tänkande', bredd: 12, varde: (r) => tal(u(r).output_tokens_details?.reasoning_tokens) ?? tal(u(r).output_tokens_details?.thinking_tokens) },
    { rubrik: 'Sökningar i leverantörsdatabasen', bredd: 16, varde: (r) => (Array.isArray(r.usage?.leverantorssokningar) ? (r.usage.leverantorssokningar as unknown[][]).flat().length : 0) },
    { rubrik: 'Klar', bredd: 17, varde: (r) => tid(r.klar_at) },
    { rubrik: 'Fel', bredd: 40, varde: (r) => r.fel },
    { rubrik: 'Jämförelse', bredd: 12, varde: (r) => (r.jamfor_med ? 'Ja' : '') },
    { rubrik: 'Körnings-ID', bredd: 38, varde: (r) => r.korning },
  ], korningar);

  return { fil: Buffer.from(await wb.xlsx.writeBuffer()), transaktioner: alla.length };
}
