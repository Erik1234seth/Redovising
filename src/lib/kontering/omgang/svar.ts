import type { SupabaseClient } from '@supabase/supabase-js';
import { BETAL_OCH_MOMS } from '@regelverk/konton';
import { kontonamn, laddaRegelverk } from '@regelverk/las';
import { rensaFraga, type NyFraga } from '@/lib/kundfragor/skriv';
import { omdomeAv, planeradeVerifikationer, provaSvaret, type Kontering, type Transaktion } from '../kontera';
import type { Kronor } from '../kronor';
import type { Svar, SvarFraga, SvarTransaktion } from './anrop';
import type { Filpost, Hoppad, Kontext } from './forbered';

/**
 * Svaret från omgången, prövat i kod.
 *
 * AI:n har valt konto och moms enligt reglerna. Koden räknar om till kronor,
 * kontrollerar siffrorna och bygger verifikationsraderna (../kontera).
 *
 * Grön blir en transaktion när statusen är Godkänd, den inte är en möjlig
 * dubblett och siffrorna går ihop. Allt annat går till Granska.
 *
 * Kontrollerna över hela svaret: varje fil som skickades ska ha fått svar,
 * och hänvisningar till rader och filer ska finnas. Grannsidorna (G1, G2 …)
 * är sammanhang ur delarna bredvid: de får inget svar här, men en sida kan
 * vara del_av en av dem (./forbered).
 */

export interface ResultatTransaktion {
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
  /** Omräkningen när underlaget är i en annan valuta. */
  kronor: Kronor | null;
  /**
   * refText är dubbletten som byrån ser den — datum, belopp och motpart, eller filens namn.
   * refUnderlag och refNr är transaktionen i en annan fil i omgången som AI:n pekade ut ("F3.2").
   */
  dublett: SvarTransaktion['dublett'] & {
    transaktionId: string | null; refText: string; verifikationId?: string | null;
    refUnderlag?: string | null; refNr?: number | null;
  };
  saknas: SvarTransaktion['saknas'];
  /** Bara i körningar från före 2026-12-21. */
  preliminara?: { konto: string; kontonamn: string; nar: string }[];
  /** Kunden har svarat och transaktionen har bokförts klart, eller försökts (../kundsvar). */
  omkord?: { at: string; antal: number; lost: boolean };
  antaganden: string;
  kontering: (Pick<Kontering, 'konto' | 'momssats' | 'momsdelar' | 'omvand' | 'motivering' | 'regler' | 'flaggor' | 'omdome'> & {
    kontonamn: string;
    /** Betalkontot när det varken är företagskontot eller privat (../kontera). */
    motkonto?: string | null;
    /** Saknas i körningar från före 2026-12-21. */
    status?: Kontering['status'];
    /** Beslutsloggen. Saknas i körningar från före 2026-12-23. */
    logg?: Kontering['logg'];
  }) | null;
  verifikation: { konto: string; kontonamn: string; belopp: number }[] | null;
  /**
   * Faktureringsmetoden: fakturan bokförs mot 2440/1500 på fakturadatumet
   * (verifikation ovan) och betalningen för sig på betaldagen.
   */
  faktura?: { datum: string; betalning: { datum: string; rader: { konto: string; kontonamn: string; belopp: number }[] } } | null;
  fel: string | null;
  /** Byrån har godkänt en gul kontering som den är. */
  godkand?: { at: string } | null;
  /** Byrån har ändrat transaktionen i Flöde och bokfört den med sitt val (./prov redigeraProv). */
  andrad?: { at: string } | null;
  /** Transaktionen i bokföringen, när svaret skrivits dit (./skriv). */
  transaktionId?: string;
  /** Samma affär som något som redan finns: filen kopplades dit i stället för att bli en egen transaktion (./skriv). */
  kopplad?: string;
}

export interface GammalTransaktion {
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

export interface ResultatFil {
  fil: string;
  underlagId: string;
  namn: string;
  sort: string | null;
  vad: string;
  /** Modellens korta namn på filen (./anrop, `titel`). Tom i svar från före 2026-11-29. */
  titel: string;
  delAv: string;
  transaktioner: ResultatTransaktion[];
  gammalt: GammalTransaktion[];
  /** Vad som hände med filen när svaret skrevs till bokföringen (./skriv). */
  skrivet?: string;
}

export interface Resultat {
  filer: ResultatFil[];
  anteckningar: string[];
  /** Frågorna till kunden. `kop` pekar ut affärerna: "F3.1". Sparas som förslag när körningen skrivs (./skriv). */
  kundfragor?: (NyFraga & { kop: string[] })[];
  /** Frågorna om när en faktura betalades, en per faktura. */
  betalfragor?: { kop: string; fraga: string; forklaring?: string | null }[];
  /** Det som inte stämde med svaret som helhet. */
  kontroller: string[];
  hoppade: Hoppad[];
}

const ore = (n: number) => Math.round(n * 100) / 100;
/** Fälten modellen lämnade tomma tas bort, så att uppgifterna ser ut som förut. */
function rensaUppgifter(u: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(u ?? {}).filter(([, v]) => v !== null && v !== '' && !(Array.isArray(v) && !v.length)));
}

/**
 * Kursen slås upp på valutakoden, så ett tecken som "$" eller "€" blir en kod.
 * Ett ensamt dollartecken tolkas som USD — det vanligaste.
 */
function valutakod(v: string | null | undefined): string {
  const s = (v || 'SEK').trim().toUpperCase();
  return ({ $: 'USD', 'US$': 'USD', '€': 'EUR', '£': 'GBP', KR: 'SEK', 'KR.': 'SEK' } as Record<string, string>)[s] ?? s;
}

/** Det som redan finns för underlagen: transaktionerna, förslagen, valet och bokföringen. */
export async function gamlaKonteringar(supabase: SupabaseClient, underlagIds: string[]): Promise<Map<string, GammalTransaktion[]>> {
  const ut = new Map<string, GammalTransaktion[]>();
  if (!underlagIds.length) return ut;
  const { data: tx } = await supabase.from('transaktioner')
    .select('id, underlag_id, radnr, datum, belopp, valuta, riktning, motpart, beskrivning, dublett_av, byrans_kontering')
    .in('underlag_id', underlagIds).order('radnr');
  const ids = (tx ?? []).map((t) => t.id as string);
  const [{ data: forslag }, { data: verif }] = ids.length
    ? await Promise.all([
      supabase.from('konteringar').select('transaktion_id, modell, konto, momssats, omdome').in('transaktion_id', ids),
      supabase.from('verifikationer').select('transaktion_id, verifikation_rader(konto, borttagen)').in('transaktion_id', ids),
    ])
    : [{ data: [] }, { data: [] }];
  for (const t of tx ?? []) {
    const bokfort = (verif ?? []).filter((v) => v.transaktion_id === t.id)
      .flatMap((v) => ((v.verifikation_rader ?? []) as { konto: string; borttagen: boolean }[]).filter((r) => !r.borttagen && !BETAL_OCH_MOMS.test(r.konto)).map((r) => r.konto));
    const rad: GammalTransaktion = {
      id: t.id,
      datum: t.datum,
      belopp: Number(t.belopp),
      valuta: t.valuta,
      riktning: t.riktning,
      motpart: t.motpart,
      beskrivning: t.beskrivning,
      dublett: !!t.dublett_av,
      forslag: (forslag ?? []).filter((k) => k.transaktion_id === t.id).map((k) => ({ modell: k.modell, konto: k.konto, momssats: k.momssats, omdome: k.omdome })),
      vald: (t.byrans_kontering as { konto?: string } | null)?.konto ?? null,
      bokfort: [...new Set(bokfort)],
    };
    ut.set(t.underlag_id, [...(ut.get(t.underlag_id) ?? []), rad]);
  }
  return ut;
}

/** En transaktion ur svaret, prövad som om den konterats ensam. */
async function provaTransaktion(
  supabase: SupabaseClient,
  userId: string,
  underlagId: string,
  id: string,
  nr: number,
  s: SvarTransaktion,
  kontext: Kontext,
  finns: (ref: string) => { ok: boolean; transaktionId: string | null; verifikationId?: string | null },
): Promise<ResultatTransaktion> {
  const uppgifter = rensaUppgifter(s.uppgifter);
  const ref = s.dublett.status === 'unik' ? null : finns(s.dublett.ref.trim().toUpperCase());
  const bas = {
    nr,
    datum: /^\d{4}-\d{2}-\d{2}$/.test(s.datum) ? s.datum : null,
    beskrivning: s.beskrivning,
    motpart: s.motpart,
    belopp: Math.abs(Number(s.belopp) || 0),
    moms: Math.abs(Number(s.moms) || 0),
    valuta: valutakod(s.valuta),
    riktning: s.riktning,
    vat_nummer: s.vat_nummer,
    anteckning: s.anteckning,
    uppgifter,
    dublett: { ...s.dublett, transaktionId: ref?.transaktionId ?? null, verifikationId: ref?.verifikationId ?? null, refText: '' },
    saknas: s.saknas ?? [],
    antaganden: '',
  };

  let t: Transaktion = {
    id,
    user_id: userId,
    customer_email: null,
    underlag_id: underlagId,
    datum: bas.datum,
    beskrivning: bas.beskrivning || null,
    motpart: bas.motpart || null,
    belopp: bas.belopp,
    moms: bas.moms || null,
    valuta: bas.valuta,
    riktning: bas.riktning,
    anteckning: bas.anteckning || null,
    detaljer: null,
    vat_nummer: bas.vat_nummer || null,
    uppgifter,
    // En tveksam dubblett flaggas av konteringen själv
    dublettkoll: s.dublett.status === 'tveksam' ? { status: 'tveksam', motivering: s.dublett.motivering, avFil: s.dublett.ref || null } : null,
    tillrackligt: null,
    kalla: 'underlag',
    kronor: null,
  };

  if (!(bas.belopp > 0)) return { ...bas, kronor: null, kontering: null, verifikation: null, fel: 'Beloppet är 0 — inget att bokföra' };

  try {
    const provad = await provaSvaret(supabase, t, kontext.betalsatt, s.kontering);
    t = provad.t;
    const { k } = provad;

    const flaggor = [...k.flaggor];
    if (bas.saknas.length) flaggor.push({ typ: 'saknas', allvar: 'granskning', text: `Saknas: ${bas.saknas.map((x) => x.vad).join(', ')}` });
    else if (k.status === 'Komplettering') flaggor.push({ typ: 'saknas', allvar: 'granskning', text: 'Väntar på uppgifter från kunden.' });
    if (s.dublett.status === 'dublett') flaggor.push({ typ: 'dublett', allvar: 'stopp', text: 'Samma affär som något som redan finns — filen kopplas dit och bokförs inte igen.' });
    if (ref && !ref.ok) flaggor.push({ typ: 'dublett', allvar: 'granskning', text: 'Dubbletten pekar på en rad som inte finns.' });

    let verifikation: ResultatTransaktion['verifikation'] = null;
    let faktura: ResultatTransaktion['faktura'] = null;
    let fel: string | null = null;
    if (k.konto) {
      try {
        const plan = planeradeVerifikationer(t, k.konto, k.momssats ?? 0, kontext.betalsatt,
          kontext.redovisningsmetod, k.motkonto ?? undefined, k.momsdelar, k.omvand);
        const visa = (rader: { konto: string; belopp: number }[]) => rader.map((r) => ({ konto: r.konto, kontonamn: kontonamn(r.konto), belopp: ore(r.belopp) }));
        const rader = plan[0].rader;
        verifikation = visa(rader);
        if (plan[1]) faktura = { datum: plan[0].datum, betalning: { datum: plan[1].datum, rader: visa(plan[1].rader) } };
        const summa = ore(rader.reduce((x, r) => x + r.belopp, 0));
        // Ett underlag som inte går ihop har redan sin flagga (prova)
        if (Math.abs(summa) > 0.005 && !flaggor.some((f) => f.typ === 'summa')) flaggor.push({ typ: 'balans', allvar: 'stopp', text: `Verifikationen går inte jämnt ut (${summa} kr).` });
      } catch (err) {
        fel = `Verifikationen gick inte att bygga: ${err instanceof Error ? err.message : err}`;
        flaggor.push({ typ: 'verifikation', allvar: 'stopp', text: fel });
      }
    }

    return {
      ...bas,
      // Med betalvägen när den skiljer sig från kundens vanliga
      uppgifter: t.uppgifter ?? {},
      kronor: t.kronor,
      kontering: {
        status: k.status,
        konto: k.konto,
        kontonamn: k.konto ? kontonamn(k.konto) : '',
        motkonto: k.motkonto,
        momssats: k.momssats,
        momsdelar: k.momsdelar,
        omvand: k.omvand,
        motivering: k.motivering,
        logg: k.logg,
        regler: k.regler,
        flaggor,
        omdome: omdomeAv(flaggor),
      },
      verifikation,
      faktura,
      fel,
    };
  } catch (err) {
    return { ...bas, kronor: t.kronor, kontering: null, verifikation: null, fel: err instanceof Error ? err.message : String(err) };
  }
}

/** Tolkar och prövar svaret för en del av omgången. */
export async function provaSvar(
  supabase: SupabaseClient,
  userId: string,
  filer: Filpost[],
  svar: Svar,
  kontext: Kontext,
  hoppade: Hoppad[],
): Promise<Resultat> {
  await laddaRegelverk(supabase);
  const kontroller: string[] = [];
  // Grannsidorna (G1, G2 …) kan pekas på som sida eller dubblett men får inget eget svar — de läses i sin egen del
  const perFil = new Map(filer.map((f) => [f.fil.toUpperCase(), f]));
  const egna = filer.filter((f) => !f.granne);
  const svarPerFil = new Map<string, Svar['filer'][number]>();
  for (const f of svar.filer ?? []) {
    const nr = String(f.fil ?? '').trim().toUpperCase();
    if (perFil.get(nr)?.granne) continue;
    if (!perFil.has(nr)) { kontroller.push(`Svaret har en fil ${f.fil} som inte skickades.`); continue; }
    if (svarPerFil.has(nr)) { kontroller.push(`${nr} finns två gånger i svaret — den första gäller.`); continue; }
    svarPerFil.set(nr, f);
  }

  const finns = (ref: string) => {
    if (/^K\d+$/.test(ref)) return { ok: ref in kontext.kNummer, transaktionId: kontext.kNummer[ref] ?? null };
    if (/^G\d+$/.test(ref)) return { ok: perFil.has(ref), transaktionId: null };
    // En transaktion i en annan fil i omgången: "F3.2"
    const rad = /^(F\d+)\.\d+$/.exec(ref);
    if (rad) return { ok: perFil.has(rad[1]) && !perFil.get(rad[1])!.granne, transaktionId: null };
    if (/^BOK\d+$/.test(ref)) return { ok: ref in (kontext.vNummer ?? {}), transaktionId: null, verifikationId: kontext.vId?.[ref] ?? null };
    return { ok: false, transaktionId: null };
  };

  const gammalt = await gamlaKonteringar(supabase, egna.map((f) => f.underlagId));
  const resultat: ResultatFil[] = [];
  for (const f of egna) {
    const s = svarPerFil.get(f.fil.toUpperCase());
    if (!s) kontroller.push(`${f.fil} (${f.namn}) fick inget svar — skickas med nästa gång.`);
    const delAv = (s?.del_av ?? '').trim().toUpperCase();
    if (delAv && (!perFil.has(delAv) || delAv === f.fil.toUpperCase())) kontroller.push(`${f.fil} sägs vara en sida av ${s?.del_av}, som inte finns i omgången.`);
    // Ett komplement (kontoutdrag, skattekontoutdrag …) kan också ge transaktioner
    const medTx = s?.sort === 'underlag' || s?.sort === 'komplement';
    if (s && !medTx && s.transaktioner.length) kontroller.push(`${f.fil} är sorterad som ${s.sort} men har transaktioner — de räknas inte.`);
    if (s && delAv && s.transaktioner.length) kontroller.push(`${f.fil} är en sida av ${delAv} men har egna transaktioner — de räknas inte.`);

    const tx = s && medTx && !delAv ? s.transaktioner : [];
    const transaktioner = await Promise.all(tx.map((t, i) => provaTransaktion(supabase, userId, f.underlagId, `${f.fil}-${i + 1}`, i + 1, t, kontext, finns)));
    resultat.push({
      fil: f.fil,
      underlagId: f.underlagId,
      namn: f.namn,
      sort: s?.sort ?? null,
      vad: s?.vad ?? '',
      titel: s?.titel ?? '',
      delAv,
      transaktioner,
      gammalt: gammalt.get(f.underlagId) ?? [],
    });
  }
  // Dubbletterna som byrån ser dem: den gamla transaktionen eller filen, inte ett radnummer
  const refIds = [...new Set(resultat.flatMap((f) => f.transaktioner).map((t) => t.dublett.transaktionId).filter((x): x is string => !!x))];
  const { data: refRader } = refIds.length
    ? await supabase.from('transaktioner').select('id, datum, belopp, valuta, motpart, beskrivning').in('id', refIds)
    : { data: [] };
  const refPer = new Map((refRader ?? []).map((r) => [r.id as string, r]));
  for (const t of resultat.flatMap((f) => f.transaktioner)) {
    if (t.dublett.status === 'unik') continue;
    const r = t.dublett.transaktionId ? refPer.get(t.dublett.transaktionId) : null;
    const ref = t.dublett.ref.trim().toUpperCase();
    const [filNr, radNr] = ref.split('.');
    const fil = perFil.get(filNr);
    const verifikation = kontext.vNummer?.[ref];
    // En transaktion i en annan fil i omgången: just den raden, inte filen
    const malRad = radNr && fil && !fil.granne
      ? resultat.find((x) => x.underlagId === fil.underlagId)?.transaktioner.find((x) => x.nr === Number(radNr))
      : undefined;
    if (malRad && fil) { t.dublett.refUnderlag = fil.underlagId; t.dublett.refNr = malRad.nr; }
    t.dublett.refText = r
      ? `${r.datum ?? 'okänt datum'} ${Number(r.belopp)} ${r.valuta || 'SEK'} ${r.motpart || r.beskrivning || ''}`.trim()
      : malRad && fil ? `${malRad.datum ?? 'okänt datum'} ${malRad.belopp} ${malRad.valuta || 'SEK'} ${malRad.motpart || malRad.beskrivning || ''} i filen ${fil.namn}`.replace(/\s+/g, ' ')
        : fil ? `filen ${fil.namn}` : verifikation ? `verifikation ${verifikation}` : 'okänd rad';
  }

  // Frågorna till kunden: varje affär står i högst en, och bara affärer som finns och inte är dubbletter
  const affarer = resultat.flatMap((f) => f.transaktioner.filter((t) => t.dublett.status !== 'dublett').map((t) => `${f.fil}.${t.nr}`));
  const kvar = new Set(affarer);
  const kopen = (f: SvarFraga) => [...new Set((f.kop ?? []).map((k) => String(k).trim().toUpperCase()).map((k) => (k.includes('.') ? k : `${k}.1`)))];
  // Frågan om betaldagen gäller en faktura och står för sig: affären kan ha en annan fråga också
  const obetalda = new Set(affarer);
  const betalfragor = (svar.kundfragor ?? []).filter((f) => f.typ === 'betaldatum').flatMap((f) => {
    const [kop, ...fler] = kopen(f);
    const fraga = rensaFraga(f);
    return kop && !fler.length && fraga && obetalda.delete(kop) ? [{ kop, fraga: fraga.fraga, forklaring: fraga.forklaring }] : [];
  });
  const kundfragor = (svar.kundfragor ?? []).filter((f) => f.typ !== 'betaldatum').flatMap((f) => {
    const kop = kopen(f).filter((k) => kvar.delete(k));
    const fraga = rensaFraga(f);
    return kop.length && fraga ? [{ ...fraga, kop }] : [];
  });

  return { filer: resultat, kundfragor, betalfragor, anteckningar: (svar.anteckningar ?? []).filter((a) => String(a).trim()), kontroller, hoppade };
}
