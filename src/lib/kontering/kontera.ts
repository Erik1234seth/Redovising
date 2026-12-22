import type { SupabaseClient } from '@supabase/supabase-js';
import {
  BETALKONTON, FORETAGSKONTO, IMPORTMOMS, KREDITKORT, KORTINLOSARE, KUNDFORDRAN, LEVERANTORSSKULD, MOMS_IN, MOMS_UT, OMVAND_IN_SVERIGE, OMVAND_IN_UTLAND,
  OMVAND_UT, PRIVAT_IN, PRIVAT_UT, harUtgaendeMoms, omvandFor, utanMoms, type Omvand,
} from '@regelverk/konton';
import { arRegel, kontonamn, laddaRegelverk, slaUppKonto } from '@regelverk/las';
import { svenskDag } from '@/lib/dagskassa';
import { LEVERANTORSSTOD, type Konteringssvar, type Loggsteg, type Status } from './omgang/anrop';
import { betalsattFor, betalvag, medBetalvag, tolkaBetalsatt, type Betalsatt } from './betalsatt';
import { momsI, momsText, rensaMomsdelar, slaIhopDelar, tolkaOmvand, type Momsdel } from './momsdelar';
import { arUtlandsk, iKronor, raknaOmTillKronor, type Kronor } from './kronor';
import { idag, kandaBetaldagar, kontantfaktura, underlagetsBetaldatum, type Betalningslage } from './kontantfaktura';

/**
 * Från AI:ns svar till verifikation.
 *
 * AI:n (Flöde i ./omgang, eller ./kundsvar när kunden svarat) väljer konto,
 * belopp och momssats enligt reglerna i mappen regelverk/. Här görs det som
 * alltid är lika: betalkontot, momskontona, omvänd moms och importmoms, och
 * kontrollerna av att siffrorna går ihop. Inga redovisningsregler ligger här.
 *
 *   prova                    svaret prövat i kod: kontering med flaggor och omdöme
 *   planeradeVerifikationer  verifikationerna den blir
 *   bokfor, valjKonto        sparar dem
 *
 * Kontantmetoden: en faktura bokförs på betaldagen (./kontantfaktura).
 * Faktureringsmetoden: fakturan bokförs mot skuld eller fordran på
 * fakturadatumet och betalningen för sig (fakturametod nedan).
 */

export type Omdome = 'gron' | 'gul' | 'rod';
export interface Flagga { typ: string; allvar: 'stopp' | 'granskning'; text: string }

export interface Transaktion {
  id: string;
  user_id: string;
  customer_email: string | null;
  underlag_id: string | null;
  datum: string | null;
  beskrivning: string | null;
  motpart: string | null;
  belopp: number;
  moms: number | null;
  valuta: string | null;
  riktning: 'in' | 'ut';
  anteckning: string | null;
  detaljer: string | null;
  vat_nummer: string | null;
  uppgifter: Record<string, unknown> | null;
  dublettkoll: { status: string; motivering: string; avFil: string | null } | null;
  tillrackligt: { antaganden: string } | null;
  kalla: string;
  /** Omräkningen till kronor när valutan inte är SEK (./kronor). */
  kronor: Kronor | null;
}

export interface Kontering {
  status: Status;
  /** Kontot med störst del av beloppet. */
  konto: string | null;
  momssats: number | null;
  /** Delarna per konto och sats när transaktionen är uppdelad, annars null. */
  momsdelar: Momsdel[] | null;
  /** Omvänd moms: momssatsen är då den som köparen räknar ut. */
  omvand: Omvand | null;
  /** Betalkontot när det varken är företagskontot eller privat: kontant, förskott … Privat står i `uppgifter.betalt_via` (./betalsatt). */
  motkonto: string | null;
  motivering: string;
  /** Besluten ett för ett: uppgiften, beslutet, kontot och reglerna. */
  logg: Loggsteg[];
  /** Regel-ID ur regelverket, alla i loggen. */
  regler: string[];
  flaggor: Flagga[];
  omdome: Omdome;
}

// ---------- kunden ----------

export const arKortkop = (t: Pick<Transaktion, 'uppgifter'>) => t.uppgifter?.kreditkort === true;

/** Kontot pengarna går via. Vid "båda" vet vi inte — då väljer Erik. */
export function betalkonto(betalsatt: Betalsatt, riktning: 'in' | 'ut'): string | null {
  if (betalsatt === 'foretagskonto') return FORETAGSKONTO;
  if (betalsatt === 'privatkonto') return riktning === 'ut' ? PRIVAT_UT : PRIVAT_IN;
  return null;
}

// ---------- moms och verifikation ----------

const ore = (n: number) => Math.round(n * 100) / 100;

/** En del som den bokförs. */
interface Bokdel { konto: string; sats: number; belopp: number; moms: number; omvand: Omvand | null }

/** Mer än så är ingen öresavrundning: då går verifikationen inte jämnt ut, och den bokförs inte. */
export const AVRUNDNING = 1;

/** Beloppet utan moms som underlaget visar, när hela affären är en enda del med svensk moms i kronor. */
function angivetNetto(t: Transaktion, delar: Bokdel[]): number | null {
  if (delar.length !== 1 || !delar[0].sats || !delar[0].moms || delar[0].omvand) return null;
  if (t.kronor || (t.valuta && t.valuta.toUpperCase() !== 'SEK')) return null;
  const u = t.uppgifter ?? {};
  // Byrån har rättat beloppen i Flöde — då gäller de, inte det AI:n läste
  if (u.rattad_av_byran === true) return null;
  const rader = Array.isArray(u.momsrader) ? (u.momsrader as { underlag?: unknown }[]) : [];
  // En returnerad pant är en rad med minus — den drar av
  const spec = Math.abs(rader.reduce((s, r) => s + (Number(r?.underlag) || 0), 0));
  if (spec) return ore(spec);
  const exkl = Math.abs(Number(u.belopp_exkl_moms) || 0);
  return exkl ? ore(exkl) : null;
}

/**
 * Momsen per del. Den tas från AI:ns svar eller underlaget; saknas den räknas
 * den ur satsen. Köp med omvänd moms och importmoms har ingen moms i beloppet.
 */
function medMoms(t: Transaktion, delar: Momsdel[], huvudkonto: string, valdOmvand: Omvand | null): Bokdel[] {
  return delar.map((d) => {
    const konto = d.konto ?? huvudkonto;
    const omvand = omvandFor(konto, valdOmvand);
    const utan = omvand || konto in IMPORTMOMS || !d.momssats;
    const angiven = d.moms ?? (delar.length === 1 && Number(t.moms) > 0 ? Number(t.moms) : null);
    return { konto, sats: d.momssats, belopp: d.belopp, moms: utan ? 0 : angiven === null ? momsI(d.belopp, d.momssats) : ore(angiven), omvand };
  });
}

/**
 * Raderna i verifikationen, debet positivt. Köpets eller försäljningens konton
 * exklusive moms, momsen, och betalkontot. En återbetalning tar tillbaka samma
 * konton som köpet: momsen på en kostnad är alltid ingående, åt båda hållen.
 *
 * Omvänd moms betalas inte. Köparen räknar ut den på beloppet och bokför den
 * både som utgående och ingående, så att det tar ut varandra. Importmoms görs
 * likadant ur tullräkningen; där är beloppet bara underlaget och inget betalas.
 */
function byggRader(t: Transaktion, delar: Bokdel[], motkonto: string) {
  const tecken = t.riktning === 'ut' ? 1 : -1;
  const rader = new Map<string, number>();
  const lagg = (konto: string, belopp: number) => rader.set(konto, ore((rader.get(konto) ?? 0) + tecken * belopp));
  let betalt = ore(t.belopp);
  for (const d of delar) {
    const importsats = IMPORTMOMS[d.konto];
    if (importsats) {
      const moms = ore((d.belopp * importsats) / 100);
      lagg(d.konto, -moms);
      lagg(OMVAND_IN_UTLAND, moms);
      betalt = ore(betalt - d.belopp);
      continue;
    }
    lagg(d.konto, d.belopp - d.moms);
    if (d.moms) lagg(harUtgaendeMoms(d.konto) ? MOMS_UT[d.sats] : MOMS_IN, d.moms);
    if (d.omvand && d.sats) {
      const moms = ore((d.belopp * d.sats) / 100);
      lagg(OMVAND_UT[d.sats], -moms);
      lagg(d.omvand.startsWith('sverige') ? OMVAND_IN_SVERIGE : OMVAND_IN_UTLAND, moms);
    }
  }
  if (betalt) lagg(motkonto, -betalt);

  // Huvudkontot tar öresavrundningen. Visar underlaget ett annat belopp utan
  // moms får det stå, och då går verifikationen inte jämnt ut (prova flaggar det)
  const huvud = delar[0].konto;
  const angivet = angivetNetto(t, delar);
  const rest = ore([...rader.values()].reduce((s, b) => s + b, 0));
  if (angivet !== null && Math.abs(angivet - (delar[0].belopp - delar[0].moms)) > AVRUNDNING) rader.set(huvud, tecken * angivet);
  else if (rest && Math.abs(rest) <= AVRUNDNING) rader.set(huvud, ore(rader.get(huvud)! - rest));
  return [...rader].filter(([k, b]) => b || k === huvud).map(([konto, belopp]) => ({ konto, belopp }));
}

// ---------- svaret prövat i kod ----------

/**
 * Får bara en del av momsen bokföras (bil, representation, vinstmarginal) delas
 * raden i två på samma konto: en med momsen, och en utan för resten.
 */
function delaMoms(delar: Momsdel[]): Momsdel[] {
  return slaIhopDelar(delar.flatMap((d) => {
    if (!d.momssats || d.moms === null || Math.abs(d.moms) >= Math.abs(momsI(d.belopp, d.momssats)) - AVRUNDNING) return [d];
    const med = ore((d.moms * (100 + d.momssats)) / d.momssats);
    return [{ ...d, belopp: med }, { ...d, momssats: 0, belopp: ore(d.belopp - med), moms: null }];
  }));
}

/**
 * AI:ns svar prövat mot kontoplanen och underlagets siffror. Grön blir den när
 * statusen är Godkänd och allt stämmer. Transaktionen ska vara i kronor och ha
 * AI:ns betalväg i uppgifterna (medBetalvag).
 */
export function prova(t: Transaktion, betalsatt: Betalsatt, s: Konteringssvar): Kontering {
  const flaggor: Flagga[] = [];
  const flagga = (typ: string, text: string, allvar: Flagga['allvar'] = 'granskning') => flaggor.push({ typ, allvar, text });
  const kr = (n: number) => `${ore(n).toLocaleString('sv-SE')} kr`;

  if (s.status === 'Utanför') flagga('utanfor', `Kunden hör inte hit enligt reglerna: ${s.att_avgora || s.motivering}`, 'stopp');
  if (s.status === 'Granskning') flagga('granskning', s.att_avgora || 'Byrån behöver ta ställning.');

  const angivna = slaIhopDelar((s.delar ?? []).map((d) => ({ ...d, konto: String(d.konto ?? '').trim() }))
    .map((d) => (utanMoms(d.konto) ? { ...d, momssats: 0, moms: null } : d)));
  if (angivna.length === 1) angivna[0].belopp = Number(t.belopp);
  const ejBokford = Math.abs(Number(s.moms_ej_bokford) || 0);
  // Står inget momsbelopp på underlaget räknar koden ut det ur satsen, inte AI:n
  const utanBelopp = !Number(t.moms) && !ejBokford;
  const osaker = utanBelopp && angivna.some((d) => d.momssats && d.moms === null && !omvandFor(d.konto!, tolkaOmvand(s.kopt_som)));
  const delar = ejBokford ? delaMoms(angivna) : utanBelopp ? angivna.map((d) => ({ ...d, moms: null })) : angivna;
  const huvudkonto = delar[0]?.konto ?? '';
  const valdOmvand = tolkaOmvand(s.kopt_som);

  if (!delar.length) flagga('inget-konto', 'AI:n gav inget konto.', s.status === 'Godkänd' ? 'stopp' : 'granskning');
  const okanda = [...new Set(delar.map((d) => d.konto!).filter((k) => !slaUppKonto(k)))];
  if (okanda.length) flagga('utanfor-kontoplanen', `${okanda.join(', ')} finns inte i kontoplanen.`, 'stopp');

  if (delar.length && !okanda.length) {
    const bok = medMoms(t, delar, huvudkonto, valdOmvand);
    const summa = ore(bok.reduce((x, d) => x + d.belopp, 0));
    if (Math.abs(summa - t.belopp) > AVRUNDNING) {
      flagga('summa', `Underlaget går inte ihop: delarna (${momsText(null, delar)}) blir ${kr(summa)}, men totalen är ${kr(t.belopp)}.`, 'stopp');
    }
    for (const d of bok) {
      if (d.omvand && !d.sats) flagga('omvand-moms', `${d.konto} har omvänd moms, men momssatsen saknas.`);
      const raknad = momsI(d.belopp, d.sats);
      if (!d.omvand && !(d.konto in IMPORTMOMS) && Math.abs(d.moms - raknad) > AVRUNDNING) {
        flagga('moms', `Momsen på ${d.konto} är ${kr(d.moms)}, men ${d.sats} % av beloppet är ${kr(raknad)}.`);
      }
    }
    // Momsen ska stämma med underlagets, om inget sagts om varför den inte gör det
    const moms = ore(bok.reduce((x, d) => x + d.moms, 0));
    const underlagets = t.kronor && !moms ? 0 : Math.abs(Number(t.moms) || 0); // utländsk moms på ett utländskt underlag är ingen avvikelse
    if (underlagets && Math.abs(underlagets - Math.abs(moms) - ejBokford) > AVRUNDNING) {
      flagga('moms', `Underlaget visar ${kr(underlagets)} i moms, men ${kr(moms)} bokförs.`);
    } else if (osaker && moms) {
      flagga('moms', `Momsen framgår inte av underlaget — ${kr(moms)} är uträknat.`);
    }
    const netto = angivetNetto(t, bok);
    if (netto !== null && Math.abs(netto + moms - t.belopp) > AVRUNDNING) {
      flagga('summa', `Underlaget går inte ihop: ${kr(netto)} utan moms + ${kr(moms)} moms blir inte ${kr(t.belopp)}. Rätta beloppen.`, 'stopp');
    }
  }

  // Företagskontot och privat följer av betalvägen; bara ett annat betalkonto sparas för sig
  const vanligt = arKortkop(t) ? KREDITKORT : betalkonto(betalsattFor(t, betalsatt), t.riktning);
  const angivet = String(s.betalkonto ?? '').trim();
  const motkonto = angivet in BETALKONTON && angivet !== vanligt && !betalvag(angivet) ? angivet : null;
  if (!motkonto && !vanligt) flagga('betalsatt', 'Kunden betalar via både företags- och privatkonto — välj betalkonto.');
  if (delar.some((d) => d.konto === (motkonto ?? vanligt))) flagga('samma-konto', `${motkonto ?? vanligt} är också betalkontot.`, 'stopp');

  if (!t.datum) flagga('datum', 'Transaktionen saknar datum.');
  if (t.dublettkoll?.status === 'tveksam') {
    flagga('dublett', `Kan vara en dubblett${t.dublettkoll.avFil ? ` av en transaktion i ${t.dublettkoll.avFil}` : ''}: ${t.dublettkoll.motivering}`);
  }
  if (arUtlandsk(t)) flagga('valuta', `Beloppet är i ${t.valuta}${t.datum ? ` och det finns ingen kurs för ${t.datum}` : ' och datum saknas'} — räkna om till kronor.`);

  // Loggen visar bara konton och regler som finns
  const logg = (s.logg ?? []).map((l) => ({
    ...l,
    uppgift: String(l.uppgift ?? '').trim(),
    beslut: String(l.beslut ?? '').trim(),
    konto: slaUppKonto(l.konto) ? l.konto.trim() : '',
    regler: [...new Set((l.regler ?? []).map((id) => String(id).trim()))].filter((id) => arRegel(id) || id === LEVERANTORSSTOD),
  })).filter((l) => l.uppgift || l.beslut);

  return {
    status: s.status,
    konto: huvudkonto || null,
    momssats: delar[0]?.momssats ?? 0,
    // Momsen AI:n angett följer med också när det bara är en del och underlaget inte visar någon
    momsdelar: rensaMomsdelar(delar),
    omvand: omvandFor(huvudkonto, valdOmvand),
    motkonto,
    motivering: String(s.motivering ?? ''),
    logg,
    regler: [...new Set(logg.flatMap((l) => l.regler))].filter(arRegel),
    flaggor,
    omdome: omdomeAv(flaggor),
  };
}

/**
 * Som prova, för ett underlag i valfri valuta: transaktionen räknas om till
 * kronor, och delarna med samma kurs. Svarar också med den omräknade transaktionen.
 */
export async function provaSvaret(
  supabase: SupabaseClient, t: Transaktion, betalsatt: Betalsatt, s: Konteringssvar, { spara = false } = {},
): Promise<{ t: Transaktion; k: Kontering }> {
  await laddaRegelverk(supabase);
  t = { ...t, uppgifter: medBetalvag(t.uppgifter, betalsatt, betalvag(String(s.betalkonto ?? '').trim())) };
  t = await raknaOmTillKronor(supabase, t, { spara });
  const iKr = iKronor(t);
  const kurs = iKr.valuta === 'SEK' && t.valuta !== 'SEK' && t.kronor ? t.kronor.kurs : 1;
  const k = prova(iKr, betalsatt, {
    ...s,
    delar: (s.delar ?? []).map((d) => ({ ...d, belopp: ore(d.belopp * kurs), moms: d.moms === null ? null : ore(d.moms * kurs) })),
    moms_ej_bokford: ore((Number(s.moms_ej_bokford) || 0) * kurs),
  });
  return { t, k };
}

export const omdomeAv = (flaggor: Flagga[]): Omdome =>
  (flaggor.some((f) => f.allvar === 'stopp') ? 'rod' : flaggor.length ? 'gul' : 'gron');

export const TRANSAKTION_KOLUMNER =
  'id, user_id, customer_email, underlag_id, datum, beskrivning, motpart, belopp, moms, valuta, riktning, anteckning, detaljer, vat_nummer, uppgifter, dublettkoll, tillrackligt, kalla, kronor';

/** Kontot byrån valt för hand, i `transaktioner.byrans_kontering`. */
export interface ValdKontering {
  konto: string;
  momssats: number;
  momsdelar: Momsdel[] | null;
  omvand?: Omvand | null;
  motkonto: string | null;
  at: string;
}

/**
 * Byrån väljer konto: godkänner ett förslag, eller ändrar det i Flöde. Valet
 * sparas på transaktionen och bokförs direkt. Var den redan bokförd byts
 * verifikationen mot en ny — men först när den nya säkert går att göra.
 */
export async function valjKonto(
  supabase: SupabaseClient,
  userId: string,
  transaktionId: string,
  konto: string,
  momssats: number,
  motkonto?: string,
  momsdelar?: Momsdel[] | null,
  omvand?: Omvand | null,
) {
  await laddaRegelverk(supabase);
  const { data, error } = await supabase
    .from('transaktioner').select(`${TRANSAKTION_KOLUMNER}, dublett_av, dublett_orsak`).eq('id', transaktionId).eq('user_id', userId).maybeSingle();
  if (error) throw new Error(`Kunde inte läsa transaktionen: ${error.message}`);
  if (!data) throw new Error('Transaktionen finns inte');
  const t = data as unknown as Transaktion & { dublett_av: string | null; dublett_orsak: string | null };
  const { data: profil } = await supabase.from('profiles').select('har_foretagskonto, redovisningsmetod').eq('id', userId).maybeSingle();
  const betalsatt = tolkaBetalsatt(profil?.har_foretagskonto ?? null);
  if (!betalsatt) throw new Error('Välj först om kunden betalar via företagskonto eller privatkonto');
  if (motkonto && !(motkonto in BETALKONTON)) throw new Error(`${motkonto} är inget betalkonto`);
  if (![0, 6, 12, 25].includes(momssats)) throw new Error('Momssatsen måste vara 0, 6, 12 eller 25');
  if (!motkonto && !arKortkop(t) && !betalkonto(betalsattFor(t, betalsatt), t.riktning)) throw new Error('Kunden betalar från båda hållen — välj betalkonto');
  const metod = profil?.redovisningsmetod ?? null;
  const dubblett = !!(t.dublett_av || t.dublett_orsak);

  const { data: forut, error: vFel } = await supabase.from('verifikationer').select('datum, betalning')
    .eq('transaktion_id', transaktionId).eq('user_id', userId).eq('kalla', 'ai').order('betalning');
  if (vFel) throw new Error(`Kunde inte läsa verifikationen: ${vFel.message}`);
  // Kontantmetoden: en faktura bokförs på betaldagen, och väntar tills den är betald.
  // Är den redan bokförd räknas den som betald den dagen, så att den inte försvinner.
  const kand = kontantfaktura(t, metod, motkonto) ? (await kandaBetaldagar(supabase, [t])).get(t.id) : null;
  const betalning = kand ? { ...kand, betaldag: kand.betaldag ?? forut?.at(-1)?.datum ?? null, idag: idag() } : undefined;
  const rensade = rensaMomsdelar(momsdelar);
  // Prövas innan något ändras: okända konton och belopp som inte går ihop stoppas här
  if (!dubblett) {
    jamntUt(planeradeVerifikationer(await raknaOmTillKronor(supabase, t), konto, momssats, betalsatt, metod, motkonto, rensade, omvand, betalning));
    if (forut?.length && !t.datum) throw new Error('Transaktionen saknar datum');
  }

  const nu = new Date().toISOString();
  const vald: ValdKontering = { konto, momssats, momsdelar: rensade, omvand: omvand ?? null, motkonto: motkonto ?? null, at: nu };
  const { error: uFel } = await supabase.from('transaktioner').update({ byrans_kontering: vald, konterad_at: nu }).eq('id', transaktionId);
  if (uFel) throw new Error(`Kunde inte spara valet: ${uFel.message}`);
  if (dubblett) return;

  if (forut?.length) {
    const { error: dFel } = await supabase.from('verifikationer').delete().eq('transaktion_id', transaktionId).eq('user_id', userId).eq('kalla', 'ai');
    if (dFel) throw new Error(`Kunde inte byta verifikationen: ${dFel.message}`);
  }
  await bokfor(supabase, t, konto, momssats, betalsatt, 'Erik', motkonto, rensade, omvand, metod, { betalning });
}

/** Stoppar verifikationer som inte går jämnt ut — underlagets belopp rättas först. */
function jamntUt(plan: PlaneradVerifikation[]) {
  for (const v of plan) {
    const summa = ore(v.rader.reduce((s, r) => s + r.belopp, 0));
    if (summa) throw new Error(`Verifikationen går inte jämnt ut (${summa} kr) — underlagets belopp går inte ihop. Rätta beloppen eller momsen först.`);
  }
}

/** Raderna en kontering blir i verifikationen, debet positivt. */
export function verifikationsrader(
  t: Transaktion,
  konto: string,
  momssats: number,
  betalsatt: Betalsatt,
  motkontoOverride?: string,
  momsdelar?: Momsdel[] | null,
  omvand?: Omvand | null,
): { konto: string; belopp: number }[] {
  // Verifikationen är alltid i kronor — ett belopp i euro bokfört som kronor är värre än inget
  t = iKronor(t);
  if (arUtlandsk(t)) throw new Error(`Beloppet är i ${t.valuta} och har inte räknats om till kronor — kör om underlaget`);
  const motkonto = motkontoOverride ?? (arKortkop(t) ? KREDITKORT : betalkonto(betalsattFor(t, betalsatt), t.riktning));
  if (!motkonto) throw new Error('Betalkonto saknas');
  const delar: Momsdel[] = rensaMomsdelar(momsdelar) ?? [{ konto, momssats, belopp: Number(t.belopp), moms: null }];
  for (const k of new Set([konto, ...delar.map((d) => d.konto ?? konto)])) {
    if (!slaUppKonto(k)) throw new Error(`${k} finns inte i kontoplanen — välj ett annat konto eller kör om underlaget`);
  }
  const bok = medMoms(t, delar, konto, omvand ?? null);
  // Ett förslag från före den nya kontoplanen: där visade kontot inte att köpet hade omvänd moms
  if (omvand && !bok.some((d) => d.omvand)) throw new Error(`${konto} används inte för köp med omvänd moms — välj kontot för sådana köp eller kör om underlaget`);
  return byggRader(t, bok, motkonto);
}

const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const datumUr = (v: unknown) => (typeof v === 'string' && DATUM.test(v.trim()) ? v.trim() : null);

/**
 * Faktureringsmetoden: gäller transaktionen en faktura (eller kreditfaktura)
 * hos en kund med faktureringsmetoden bokförs fakturan mot leverantörsskuld
 * (köp) eller kundfordran (försäljning) på fakturadatumet, och betalningen som
 * en egen verifikation därifrån mot betalkontot. Betaldagen är betaldatumet om underlaget visar det, annars
 * förfallodagen, annars fakturadatumet — systemet har inga bankrader, så en
 * faktura räknas som betald i tid (Eriks beslut 2026-11-08).
 *
 * Null — en enda verifikation mot betalkontot som vid kontantmetoden — när
 * kunden har kontantmetoden, när underlaget inte är en faktura (kvitton och
 * kortköp betalas direkt), när fakturadatumet saknas, när fakturan redan var
 * betald på fakturadatumet, eller när byrån valt ett eget motkonto.
 */
export function fakturametod(
  t: Pick<Transaktion, 'riktning' | 'uppgifter'>,
  metod: string | null | undefined,
  motkontoOverride?: string,
): { fakturadatum: string; betaldag: string; skuldkonto: string } | null {
  // Ett kreditkortsköp är redan en skuld — det blir en verifikation, som vid kontantmetoden
  if (metod !== 'faktureringsmetoden' || motkontoOverride || arKortkop(t)) return null;
  const u = t.uppgifter ?? {};
  if (!/faktura/i.test(String(u.dokumenttyp ?? ''))) return null;
  const fakturadatum = datumUr(u.fakturadatum);
  if (!fakturadatum) return null;
  const betaldatum = datumUr(u.betaldatum);
  if (betaldatum && betaldatum <= fakturadatum) return null;
  const forfallo = datumUr(u.forfallodatum);
  const betaldag = betaldatum ?? (forfallo && forfallo > fakturadatum ? forfallo : fakturadatum);
  return { fakturadatum, betaldag, skuldkonto: t.riktning === 'ut' ? LEVERANTORSSKULD : KUNDFORDRAN };
}

/**
 * Stripe drog sin avgift före utbetalningen: betalkontot får det som kom in,
 * och avgiften står på 1580 tills Stripes faktura bokförs därifrån.
 */
function medStripeavgift(rader: { konto: string; belopp: number }[], bank: string | null, avgift = 0) {
  const pa = rader.find((r) => r.konto === bank);
  if (!pa || !(avgift > 0) || pa.belopp <= avgift || bank === KORTINLOSARE) return rader;
  return rader.flatMap((r) => (r === pa ? [{ ...r, belopp: ore(r.belopp - avgift) }, { konto: KORTINLOSARE, belopp: avgift }] : [r]));
}

export interface PlaneradVerifikation {
  datum: string;
  /** Betalningen av en faktura vid faktureringsmetoden, eller av en faktura som var obetald vid årsskiftet vid kontantmetoden. */
  betalning: boolean;
  rader: { konto: string; belopp: number }[];
  /**
   * Kontantmetoden: fakturan är inte betald än, så verifikationen görs inte.
   * Raderna visar vad den blir; datumet är tomt (./kontantfaktura).
   */
  vantar?: boolean;
}

/**
 * Verifikationerna en kontering blir: en, eller två vid faktureringsmetoden
 * (fakturan och betalningen). Samma i bokföringen, i Flöde och när en ny
 * kontering jämförs med den bokförda (./ersatt).
 *
 * Vid kontantmetoden bokförs en faktura på betaldagen (./kontantfaktura). Utan
 * `betalning` används underlagets betaldatum, så det Flöde visar innan banken
 * matchats kan säga att fakturan väntar fast banken visar att den är betald.
 */
export function planeradeVerifikationer(
  t: Transaktion,
  konto: string,
  momssats: number,
  betalsatt: Betalsatt,
  metod: string | null | undefined,
  motkontoOverride?: string,
  momsdelar?: Momsdel[] | null,
  omvand?: Omvand | null,
  betalning?: Betalningslage,
): PlaneradVerifikation[] {
  betalsatt = betalsattFor(t, betalsatt);
  // Importmoms ur en tullräkning: inget betalas, så det finns ingen faktura att vänta på
  if (konto in IMPORTMOMS) return [{ datum: t.datum ?? '', betalning: false, rader: verifikationsrader(t, konto, momssats, betalsatt, motkontoOverride, momsdelar, omvand) }];
  const kontant = kontantfaktura(t, metod, motkontoOverride);
  if (kontant) {
    const betaldag = betalning ? betalning.betaldag : underlagetsBetaldatum(t);
    const dag = betalning?.idag ?? idag();
    // Betald under året (eller väntar, och året är inte slut): en verifikation mot betalkontot
    const bank = betalkonto(betalsatt, t.riktning);
    if (betaldag ? betaldag <= kontant.arsslut : dag <= kontant.arsslut) {
      const rader = verifikationsrader(t, konto, momssats, betalsatt, undefined, momsdelar, omvand);
      return [{ datum: betaldag ?? '', betalning: false, ...(betaldag ? {} : { vantar: true }), rader: medStripeavgift(rader, bank, betalning?.stripeavgift) }];
    }
    // Obetald vid årsskiftet: kundfordran eller leverantörsskulden i bokslutet, betalningen för sig
    if (!bank) throw new Error('Betalkonto saknas');
    const rader = verifikationsrader(t, konto, momssats, betalsatt, kontant.skuldkonto, momsdelar, omvand);
    const skuld = ore(rader.filter((r) => r.konto === kontant.skuldkonto).reduce((s, r) => s + r.belopp, 0));
    return [
      { datum: kontant.arsslut, betalning: false, rader },
      { datum: betaldag ?? '', betalning: true, ...(betaldag ? {} : { vantar: true }), rader: medStripeavgift([{ konto: kontant.skuldkonto, belopp: -skuld }, { konto: bank, belopp: skuld }], bank, betalning?.stripeavgift) },
    ];
  }
  const faktura = fakturametod(t, metod, motkontoOverride);
  if (!faktura) {
    // Datumet prövas när den bokförs (bokfor) — en kontering utan datum går ändå att visa
    return [{ datum: t.datum ?? '', betalning: false, rader: verifikationsrader(t, konto, momssats, betalsatt, motkontoOverride, momsdelar, omvand) }];
  }
  const bank = betalkonto(betalsatt, t.riktning);
  if (!bank) throw new Error('Betalkonto saknas');
  const rader = verifikationsrader(t, konto, momssats, betalsatt, faktura.skuldkonto, momsdelar, omvand);
  const skuld = ore(rader.filter((r) => r.konto === faktura.skuldkonto).reduce((s, r) => s + r.belopp, 0));
  return [
    { datum: faktura.fakturadatum, betalning: false, rader },
    { datum: faktura.betaldag, betalning: true, rader: [{ konto: faktura.skuldkonto, belopp: -skuld }, { konto: bank, belopp: skuld }] },
  ];
}

/**
 * Bokför en transaktion som verifikation — två vid faktureringsmetoden.
 * Används både när Flöde är grönt och när Erik väljer ett förslag.
 * Momsen räknas på samma sätt som i konteringen, så att det som bokförs är det
 * som visades.
 *
 * En faktura vid kontantmetoden som inte är betald blir ingen verifikation än
 * (./kontantfaktura). `redan` är de verifikationer transaktionen redan har
 * (betalning eller inte) — de görs inte igen. Ger antalet nya verifikationer.
 */
export async function bokfor(
  supabase: SupabaseClient,
  t: Transaktion,
  konto: string,
  momssats: number,
  betalsatt: Betalsatt,
  signatur: string,
  motkontoOverride?: string,
  momsdelar?: Momsdel[] | null,
  omvand?: Omvand | null,
  metod?: string | null,
  { betalning, redan = [] }: { betalning?: Betalningslage; redan?: boolean[] } = {},
): Promise<number> {
  if (!t.datum) throw new Error('Transaktionen saknar datum');
  await laddaRegelverk(supabase);
  // Har beloppet ändrats sedan konteringen räknas kronorna om här
  t = await raknaOmTillKronor(supabase, t);
  const plan = planeradeVerifikationer(t, konto, momssats, betalsatt, metod, motkontoOverride, momsdelar, omvand, betalning)
    .filter((v) => !v.vantar && !redan.includes(v.betalning));
  jamntUt(plan);

  const text =[t.motpart, t.beskrivning].filter(Boolean).join(' — ') || null;
  const sparade: string[] = [];
  const angra = async () => { if (sparade.length) await supabase.from('verifikationer').delete().in('id', sparade); };
  for (const v of plan) {
    const id = crypto.randomUUID();
    const { error } = await supabase.from('verifikationer').insert({
      id,
      user_id: t.user_id,
      customer_email: t.customer_email,
      underlag_id: t.underlag_id,
      transaktion_id: t.id,
      kalla: 'ai',
      // Numret sätts i databasen: nästa V-nummer för kunden och året (triggern verifikation_nasta_nummer)
      serie: 'V',
      datum: v.datum,
      text: v.betalning ? `Betalning${text ? ` — ${text}` : ''}` : text,
      // En transaktion har högst en av varje (unikt index på transaktion_id, betalning)
      betalning: v.betalning,
      registrerad: svenskDag(new Date()),
      signatur,
      summa: v.rader.filter((r) => r.belopp > 0).reduce((s, r) => s + r.belopp, 0),
      balanserad: true,
    });
    if (error) { await angra(); throw new Error(`Kunde inte spara verifikationen: ${error.message}`); }
    sparade.push(id);

    const { error: radFel } = await supabase.from('verifikation_rader').insert(v.rader.map((r, radnr) => ({
      verifikation_id: id,
      radnr,
      konto: r.konto,
      kontonamn: kontonamn(r.konto) || null,
      belopp: r.belopp,
      datum: v.datum,
      text: null,
      objekt: [],
      borttagen: false,
      tillagd: false,
    })));
    if (radFel) { await angra(); throw new Error(`Kunde inte spara konteringsraderna: ${radFel.message}`); }
  }
  return plan.length;
}
