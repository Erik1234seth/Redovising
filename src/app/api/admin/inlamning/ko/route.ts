import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import type { InlamningKund, InlamningPeriod, MomsPeriod } from '@/lib/admin-types';
import { BOKFORING_START, aktuellaPerioder, psperiod, type Deadlineperiod, type DeklTyp } from '@/lib/deadlines';
import { eskdOrgNr } from '@/lib/moms/eskd';
import { personnummer12 } from '@/lib/ne/ne';
import { PS_KONTON, arImporterad, momsdag, psKolumn } from '@regelverk/konton';
import { flaggaBokforing } from '@/lib/inlamning-status';

/**
 * Kön på sidan Inlämning: allt som inte är inlämnat och har deadline inom 30
 * dagar, plus det som är försenat. En kund per period, per deklarationstyp.
 *
 * - Moms och NE: perioderna ur `aktuellaPerioder`, som Inlämning-fliken i kundkortet.
 * - Periodisk sammanställning: kunder med krysset på kundkortet, de perioder
 *   där de har sålt till andra EU-länder (kontona i regelverk/konton.ts). Ingen
 *   försäljning, ingen sammanställning. Månad eller kvartal som valts bredvid
 *   krysset (`profiles.ps_period`); är inget valt blir det månad om kunden säljer varor.
 *
 * GET           → { listor: { moms, ps, ne }, idag }
 * GET ?antal=1  → { moms, ps, ne } med antal och om något är försenat, för toppmenyn
 */

const DAGAR = 30;
const TYPER: DeklTyp[] = ['moms', 'ps', 'ne'];

const stockholm = (d: Date) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(d);

type Profil = {
  id: string; email: string | null; full_name: string | null; company_name: string | null;
  org_nr: string | null; moms_period: string | null; ps_period: string | null; periodisk_sammanfattning: boolean | null;
};

/** EU-försäljningen per kund: vilka månader den finns i, och om något är varor. */
async function euForsaljning(supabase: ReturnType<typeof createServerClient>, fran: string, profiler: Profil[]) {
  const perKund = new Map<string, { manader: Set<string>; varor: boolean }>();
  const viaMejl = new Map(profiler.filter((p) => p.email).map((p) => [p.email!.toLowerCase(), p.id]));
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('verifikation_rader')
      .select('konto, belopp, borttagen, tillagd, verifikationer!inner(user_id, customer_email, datum, kalla, transaktion_id, transaktioner(uppgifter))')
      .in('konto', PS_KONTON).gte('verifikationer.datum', fran).range(from, from + 999);
    if (error) throw new Error(`Kunde inte läsa EU-försäljningen: ${error.message}`);
    for (const r of data ?? []) {
      if (r.borttagen || r.tillagd || !Number(r.belopp)) continue;
      const v = (Array.isArray(r.verifikationer) ? r.verifikationer[0] : r.verifikationer) as unknown as { user_id: string | null; customer_email: string | null; datum: string | null; kalla: string; transaktion_id: string | null; transaktioner: { uppgifter: Record<string, unknown> | null } | null } | null;
      const id = v?.user_id ?? (v?.customer_email ? viaMejl.get(v.customer_email.toLowerCase()) : undefined);
      if (!id || !v?.datum) continue;
      const kolumn = psKolumn(r.konto, arImporterad({ kalla: v.kalla, transaktionId: v.transaktion_id }));
      if (!kolumn) continue;
      const k = perKund.get(id) ?? { manader: new Set<string>(), varor: false };
      k.manader.add((momsdag([r.konto], v.transaktioner?.uppgifter) ?? v.datum).slice(0, 7));
      if (kolumn === 'varor') k.varor = true;
      perKund.set(id, k);
    }
    if ((data ?? []).length < 1000) break;
  }
  return perKund;
}

export async function GET(request: NextRequest) {
  const supabase = createServerClient();
  const baraAntal = request.nextUrl.searchParams.get('antal') === '1';
  try {
    const nu = new Date();
    const idag = stockholm(nu);
    const grans = stockholm(new Date(nu.getTime() + DAGAR * 86_400_000));

    const [{ data: profiler, error: pFel }, { data: gjorda, error: iFel }] = await Promise.all([
      supabase.from('profiles').select('id, email, full_name, company_name, org_nr, moms_period, ps_period, periodisk_sammanfattning'),
      supabase.from('inlamningar').select('profile_id, typ, period'),
    ]);
    if (pFel) throw new Error(pFel.message);
    if (iFel) throw new Error(iFel.message);

    const inlamnade = new Set((gjorda ?? []).map((g) => `${g.profile_id}|${g.typ}|${g.period}`));
    const kvar = (id: string, p: Deadlineperiod) => !inlamnade.has(`${id}|${p.typ}|${p.period}`) && p.deadline <= grans;

    // Perioder som tog slut efter juni har deadline efter BOKFORING_START
    const euFran = `${Number(BOKFORING_START.slice(0, 4))}-${String(Math.max(1, Number(BOKFORING_START.slice(5, 7)) - 4)).padStart(2, '0')}-01`;
    const eu = await euForsaljning(supabase, euFran, (profiler ?? []) as Profil[]);

    const listor: Record<DeklTyp, InlamningKund[]> = { moms: [], ps: [], ne: [] };
    for (const p of (profiler ?? []) as Profil[]) {
      const namn = p.full_name?.trim() || p.company_name?.trim() || p.email || 'Okänd';
      const bas = { profileId: p.id, email: p.email, namn, foretag: p.company_name?.trim() || null, momsPeriod: p.moms_period as MomsPeriod | null, orgNr: p.org_nr };
      const mina = new Set((gjorda ?? []).filter((g) => g.profile_id === p.id && g.typ === 'moms').map((g) => g.period));
      const rad = (d: Deadlineperiod, flaggor: string[]): InlamningPeriod => ({ ...d, forsenad: d.deadline < idag, inlamning: null, flaggor: [...flaggor] });

      // Moms
      if (p.moms_period) {
        const perioder = aktuellaPerioder('moms', p.moms_period as MomsPeriod, mina, idag).filter((d) => kvar(p.id, d));
        if (perioder.length) {
          const fel = eskdOrgNr(p.org_nr) ? [] : ['Organisationsnummer saknas'];
          listor.moms.push({ ...bas, perioder: perioder.map((d) => rad(d, fel)) });
        }
      }

      // NE
      const ne = aktuellaPerioder('ne', null, new Set((gjorda ?? []).filter((g) => g.profile_id === p.id && g.typ === 'ne').map((g) => g.period)), idag)
        .filter((d) => kvar(p.id, d));
      if (ne.length) {
        const fel = personnummer12(p.org_nr) ? [] : ['Personnummer saknas'];
        listor.ne.push({ ...bas, perioder: ne.map((d) => rad(d, fel)) });
      }

      // Periodisk sammanställning: bara kunder med krysset på kundkortet
      const sald = p.periodisk_sammanfattning ? eu.get(p.id) : undefined;
      if (sald) {
        const vald = p.ps_period === 'månad' || p.ps_period === 'kvartal' ? p.ps_period : null;
        const psTyp = vald ?? (sald.varor ? 'månad' : 'kvartal');
        const nycklar = new Map<string, Deadlineperiod>();
        for (const m of sald.manader) {
          const ar = Number(m.slice(0, 4)); const manad = Number(m.slice(5, 7));
          const d = psperiod(psTyp, ar, psTyp === 'kvartal' ? Math.ceil(manad / 3) : manad);
          nycklar.set(d.period, d);
        }
        const perioder = [...nycklar.values()]
          .filter((d) => d.tom < idag && d.deadline >= BOKFORING_START && kvar(p.id, d))
          .sort((a, b) => a.fran.localeCompare(b.fran));
        if (perioder.length) {
          const fel = eskdOrgNr(p.org_nr) ? [] : ['Organisationsnummer saknas, det behövs för momsnumret'];
          if (!vald) fel.push(`Månadsvis eller kvartalsvis är inte valt på kundkortet — visar ${psTyp === 'månad' ? 'månadsvis' : 'kvartalsvis'} tills vidare`);
          listor.ps.push({ ...bas, psTyp, perioder: perioder.map((d) => rad(d, fel)) });
        }
      }
    }

    if (baraAntal) {
      return NextResponse.json(Object.fromEntries(TYPER.map((t) => {
        const perioder = listor[t].flatMap((k) => k.perioder);
        return [t, { antal: perioder.length, forsenade: perioder.filter((x) => x.forsenad).length }];
      })));
    }

    await flaggaBokforing(supabase, [...listor.moms, ...listor.ps, ...listor.ne]);
    return NextResponse.json({ listor, idag });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Internt fel';
    console.error('[admin/inlamning/ko]', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
