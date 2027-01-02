'use client';

import { Fragment, useMemo, useState } from 'react';
import type { SieIb } from '@/lib/sie/ingaende-balans';
import { RUTNAMN, type Ruta } from '@/lib/moms/eskd';
import { delar, perioder, raknaRakningar, type Period, type Sektion } from '@/lib/huvudbok';
import { momsForPeriod } from '@/lib/moms/period';
import { PeriodiskSammanstallning } from './_periodisk';
import { Varningar } from './_varningar';
import { kr, type Ver } from './_verifikationer';

/**
 * Resultaträkning, balansräkning och momsrapport för en period, räknade ur
 * huvudboken varje gång fliken öppnas. Det finns inget att uppdatera: en ny
 * verifikation syns i rapporterna direkt.
 *
 * Perioden är ett räkenskapsår, eller ett kvartal eller en månad i det.
 * Resultaträkningen visar perioden och året hittills. Balansräkningen visar
 * ingående balans vid årets början — samma som huvudboken — och utgående
 * balans vid periodens slut. Momsrapporten räknas som momsfilen.
 *
 * Grupperna följer BAS-kontoplanens klasser. 899x är bokslutets
 * resultatkonto och står inte i resultaträkningen; resultatet räknas fram.
 */

/** Rapporterna för en del av ett räkenskapsår, med momsen räknad som momsfilen. */
export function raknaRapporter(verifikationer: Ver[], sieIb: Record<string, SieIb>, ar: Period, del: Period) {
  return { ...raknaRakningar(verifikationer, sieIb, ar, del), moms: momsForPeriod(verifikationer, del.fran, del.tom) };
}

export function Rapporter({ verifikationer, sieIb, startAr, forlangt, kundnamn, userId = null, momsnr = null, telefon = null, epost = null, periodisk = false, psPeriod = null }: {
  /** Kundens profil — den periodiska sammanställningen letar upp VAT-nummer åt den. */
  userId?: string | null;
  verifikationer: Ver[];
  sieIb: Record<string, SieIb>;
  startAr: number | null;
  forlangt: boolean;
  kundnamn: string;
  /** Till filen för periodisk sammanställning. */
  momsnr?: string | null;
  telefon?: string | null;
  epost?: string | null;
  /** Personkortets kryss för periodisk sammanfattning. */
  periodisk?: boolean;
  /** Periodisk sammanställning per månad eller kvartal, sparat på kunden. */
  psPeriod?: 'månad' | 'kvartal' | null;
}) {
  const lista = useMemo(() => perioder(verifikationer, startAr, forlangt), [verifikationer, startAr, forlangt]);
  const [arId, setArId] = useState('');
  const ar = lista.find((x) => x.id === arId) ?? lista[0];
  const val = useMemo(() => (ar ? delar(ar) : []), [ar]);
  const [delId, setDelId] = useState('ar');
  const del = val.find((d) => d.id === delId) ?? val[0];
  const [visaKonton, setVisaKonton] = useState(false);
  /** Raderna som fällts ut med ett klick: "sektion|grupp", eller "moms|ruta". */
  const [oppna, setOppna] = useState<Set<string>>(new Set());
  const vaxla = (nyckel: string) => setOppna((o) => { const n = new Set(o); if (n.has(nyckel)) n.delete(nyckel); else n.add(nyckel); return n; });

  const rapport = useMemo(() => (ar && del ? raknaRapporter(verifikationer, sieIb, ar, del) : null), [verifikationer, sieIb, ar, del]);

  if (!ar || !rapport || !del) return <p className="text-slate-500 text-sm">Inga verifikationer att räkna rapporter av än.</p>;

  const rrKolumner = rapport.helaAret ? [ar.namn] : ['Perioden', 'Året hittills'];
  const brKolumner = [`Ingående ${ar.fran}`, 'Förändring', `Utgående ${del.tom}`];
  const momsRutor = (Object.keys(rapport.moms.rutor) as Ruta[]).filter((r) => r !== '49').sort();

  const exportera = async () => {
    const XLSX = await import('xlsx');
    const ark = (rubrik: string, kolumner: string[], sektioner: Sektion[][]) => {
      const rader: (string | number)[][] = [[rubrik, kundnamn], [`${del.fran} – ${del.tom}`], [], ['Konto', 'Benämning', ...kolumner]];
      for (const grupp of sektioner) for (const s of grupp) {
        rader.push([s.rubrik]);
        for (const g of s.grupper) {
          for (const k of g.konton) rader.push([k.konto, k.namn, ...k.v]);
          rader.push(['', `Summa ${g.namn.toLowerCase()}`, ...g.v]);
        }
        if (s.summa) rader.push(['', s.summa.namn, ...s.summa.v]);
        rader.push([]);
      }
      return XLSX.utils.aoa_to_sheet(rader);
    };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ark('Resultaträkning', rrKolumner, [rapport.rr]), 'Resultaträkning');
    XLSX.utils.book_append_sheet(wb, ark('Balansräkning', brKolumner, [rapport.tillgangar, rapport.skulder]), 'Balansräkning');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Momsrapport', kundnamn], [`${del.fran} – ${del.tom}`], [], ['Ruta', 'Benämning', 'Belopp'],
      ...momsRutor.map((r) => [r, RUTNAMN[r], rapport.moms.rutor[r] ?? 0]),
      ['49', RUTNAMN['49'], rapport.moms.rutor['49'] ?? 0],
    ]), 'Moms');
    XLSX.writeFile(wb, `Rapporter ${del.id === 'ar' ? ar.namn.replace(/\s.*$/, '') : del.namn} ${kundnamn}.xlsx`);
  };

  const select = 'bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-blue-500';
  const belopp = (n: number) => (Math.abs(n) >= 0.005 ? kr.format(n) : '');

  const tabell = (kolumner: string[], sektioner: Sektion[]) => (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-slate-500 text-[11px] uppercase tracking-widest border-b border-slate-200">
          <th className="text-left font-medium pb-1.5 pr-3">Post</th>
          {kolumner.map((k) => <th key={k} className="text-right font-medium pb-1.5 pl-3 w-36">{k}</th>)}
        </tr>
      </thead>
      <tbody>
        {sektioner.map((s) => (
          <Fragment key={s.rubrik}>
            {s.grupper.length > 0 && (
              <tr><td colSpan={kolumner.length + 1} className="pt-4 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{s.rubrik}</td></tr>
            )}
            {s.grupper.map((g) => { const oppen = visaKonton || oppna.has(`${s.rubrik}|${g.namn}`); return (
              <Fragment key={g.namn}>
                {!visaKonton && (
                  <tr onClick={() => vaxla(`${s.rubrik}|${g.namn}`)} title={oppen ? 'Dölj kontona' : 'Visa hur mycket som kommer från varje konto'}
                    className={`border-t border-slate-100 text-slate-900 cursor-pointer hover:bg-slate-50 ${oppen ? 'bg-slate-50' : ''}`}>
                    <td className="py-1.5 pr-3">
                      <span className="inline-block w-3 text-slate-400 text-[10px]">{oppen ? '▾' : '▸'}</span>
                      {g.namn}
                      {!oppen && g.konton.some((k) => k.konto) && (
                        <span className="ml-2 text-xs tabular-nums text-slate-400">{g.konton.filter((k) => k.konto).map((k) => k.konto).join(', ')}</span>
                      )}
                    </td>
                    {g.v.map((x, i) => <td key={i} className="py-1.5 pl-3 text-right tabular-nums">{belopp(x)}</td>)}
                  </tr>
                )}
                {oppen && g.konton.map((k) => (
                  <tr key={`${k.konto}${k.namn}`} className={`text-slate-600 text-xs ${visaKonton ? '' : 'bg-slate-50'}`}>
                    <td className="py-0.5 pr-3 pl-6"><span className="tabular-nums text-slate-400 mr-2">{k.konto}</span>{k.namn || '—'}</td>
                    {k.v.map((x, i) => <td key={i} className="py-0.5 pl-3 text-right tabular-nums">{belopp(x)}</td>)}
                  </tr>
                ))}
                {visaKonton && (
                  <tr className="border-b border-slate-100 text-slate-900">
                    <td className="py-1.5 pr-3">Summa {g.namn.toLowerCase()}</td>
                    {g.v.map((x, i) => <td key={i} className="py-1.5 pl-3 text-right tabular-nums">{belopp(x)}</td>)}
                  </tr>
                )}
              </Fragment>
            ); })}
            {s.summa && (
              <tr className="border-t-2 border-slate-300 font-semibold text-slate-900">
                <td className="py-2 pr-3">{s.summa.namn}</td>
                {s.summa.v.map((x, i) => <td key={i} className="py-2 pl-3 text-right tabular-nums">{kr.format(x)}</td>)}
              </tr>
            )}
          </Fragment>
        ))}
      </tbody>
    </table>
  );

  return (
    <div className="space-y-8">
      <div className="flex gap-2 flex-wrap items-center">
        <select value={ar.id} onChange={(e) => { setArId(e.target.value); setDelId('ar'); }} className={select}>
          {lista.map((x) => <option key={x.id} value={x.id}>Räkenskapsår {x.namn}</option>)}
        </select>
        <select value={del.id} onChange={(e) => setDelId(e.target.value)} className={select}>
          {val.map((d) => <option key={d.id} value={d.id}>{d.namn}</option>)}
        </select>
        <label className="flex items-center gap-1.5 text-sm text-slate-700 mr-auto">
          <input type="checkbox" checked={visaKonton} onChange={(e) => setVisaKonton(e.target.checked)} />
          Visa konton
        </label>
        <button onClick={exportera} className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-sm font-semibold">
          Ladda ner Excel
        </button>
      </div>
      <div className="-mt-5">
        <p className="text-slate-400 text-xs">{del.fran} – {del.tom} · {rapport.kalla}</p>
        <Varningar varningar={rapport.varningar} className="mt-1" />
      </div>

      <section>
        <h3 className="text-slate-900 text-base font-semibold mb-1">Resultaträkning</h3>
        <div className="overflow-x-auto">{tabell(rrKolumner, rapport.rr)}</div>
      </section>

      <section>
        <h3 className="text-slate-900 text-base font-semibold mb-1">Balansräkning</h3>
        {rapport.differens !== 0 && (
          <p className="text-red-600 text-xs mb-2">
            Balansräkningen går inte ihop: tillgångarna och eget kapital och skulder skiljer {kr.format(rapport.differens)} kr
            {rapport.differens === rapport.ibDifferens
              ? '. Hela skillnaden kommer från den ingående balansen — årets bokföring går jämnt ut.'
              : rapport.ibDifferens ? `, varav ${kr.format(rapport.ibDifferens)} kr från den ingående balansen.` : '.'}
          </p>
        )}
        <div className="overflow-x-auto">{tabell(brKolumner, [...rapport.tillgangar, ...rapport.skulder])}</div>
      </section>

      <section>
        <h3 className="text-slate-900 text-base font-semibold mb-1">Momsrapport</h3>
        <p className="text-slate-500 text-xs mb-2">
          {del.fran} – {del.tom} · {rapport.moms.antal} {rapport.moms.antal === 1 ? 'verifikation' : 'verifikationer'}.
          Momsfilen till Skatteverket laddas ner under Verifikationer.
        </p>
        <Varningar varningar={rapport.moms.varningar} className="mb-2" />
        {momsRutor.length === 0 ? (
          <p className="text-slate-500 text-sm">Ingen moms att redovisa i perioden.</p>
        ) : (
          <table className="w-full text-sm">
            <tbody>
              {momsRutor.map((r) => { const oppen = oppna.has(`moms|${r}`); const konton = rapport.moms.perKonto[r] ?? []; return (
                <Fragment key={r}>
                  <tr onClick={() => vaxla(`moms|${r}`)} title={oppen ? 'Dölj kontona' : 'Visa hur mycket som kommer från varje konto'}
                    className={`border-t border-slate-100 cursor-pointer hover:bg-slate-50 ${oppen ? 'bg-slate-50' : ''}`}>
                    <td className="py-1 pr-3 text-slate-500 w-12 tabular-nums"><span className="inline-block w-3 text-slate-400 text-[10px]">{oppen ? '▾' : '▸'}</span>{r}</td>
                    <td className="py-1 pr-3 text-slate-700">
                      {RUTNAMN[r]}
                      {!oppen && konton.length > 0 && <span className="ml-2 text-xs tabular-nums text-slate-400">{konton.map((k) => k.konto).join(', ')}</span>}
                    </td>
                    <td className="py-1 pl-3 text-right tabular-nums w-36 text-slate-900">{kr.format(rapport.moms.rutor[r] ?? 0)}</td>
                  </tr>
                  {oppen && konton.map((k) => (
                    <tr key={k.konto} className="text-slate-600 text-xs bg-slate-50">
                      <td />
                      <td className="py-0.5 pr-3 pl-3"><span className="tabular-nums text-slate-400 mr-2">{k.konto}</span>{k.kontonamn || '—'}</td>
                      <td className="py-0.5 pl-3 text-right tabular-nums">{kr.format(k.belopp)}</td>
                    </tr>
                  ))}
                </Fragment>
              ); })}
              <tr className="border-t-2 border-slate-300 font-semibold text-slate-900">
                <td className="py-2 pr-3 tabular-nums">49</td>
                <td className="py-2 pr-3">{(rapport.moms.rutor['49'] ?? 0) < 0 ? 'Moms att få tillbaka' : 'Moms att betala'}</td>
                <td className="py-2 pl-3 text-right tabular-nums">{kr.format(Math.abs(rapport.moms.rutor['49'] ?? 0))}</td>
              </tr>
            </tbody>
          </table>
        )}
      </section>

      <PeriodiskSammanstallning verifikationer={verifikationer} fran={ar.fran} tom={ar.tom} userId={userId}
        momsnr={momsnr} namn={kundnamn} telefon={telefon} epost={epost} markerad={periodisk} psPeriod={psPeriod} />
    </div>
  );
}
