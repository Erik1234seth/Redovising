'use client';

import { Fragment, useMemo, useState } from 'react';
import type { Periodtyp } from '@/lib/moms/eskd';
import { EU_LAND, byggPsFil, normaliseraVat, periodiskSammanstallning, psPeriodkod, psTelefon, vatFel, type PsPost } from '@/lib/moms/periodisk';
import { DragFil } from './_dragfil';
import { Varningar } from './_varningar';
import type { Ver } from './_verifikationer';

/**
 * Periodisk sammanställning i Rapporter: försäljningen på 3108 och 3308 per
 * köpare för den valda perioden, och filen till Skatteverkets e-tjänst
 * Filöverföring. Saknas köparens VAT-nummer skrivs det in här — ett nummer
 * räcker för alla verifikationer med samma köpare.
 */

const hela = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 0 });
const kr = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Sista dagen att lämna: den 25:e månaden efter perioden. */
function sistaDag(tom: string): string {
  const ar = Number(tom.slice(0, 4)); const m = Number(tom.slice(5, 7));
  return m === 12 ? `${ar + 1}-01-25` : `${ar}-${String(m + 1).padStart(2, '0')}-25`;
}

export function PeriodiskSammanstallning({ verifikationer, fran, tom, typ, momsnr, namn, telefon, epost, markerad }: {
  verifikationer: Ver[];
  fran: string;
  tom: string;
  /** Den valda periodens längd. Ett helt år visas, men går inte att lämna. */
  typ: Periodtyp;
  momsnr: string | null;
  namn: string;
  telefon: string | null;
  epost: string | null;
  /** Personkortets kryss "Ska ha periodisk sammanfattning". */
  markerad: boolean;
}) {
  // Nummer som skrivits in här sedan sidan laddades
  const [egna, setEgna] = useState<Map<string, string | null>>(new Map());
  const [utkast, setUtkast] = useState<Record<string, string>>({});
  const [sparar, setSparar] = useState('');
  const [fel, setFel] = useState('');
  const [oppna, setOppna] = useState<Set<string>>(new Set());
  const [visaFil, setVisaFil] = useState(false);

  const vers = useMemo(() => (egna.size ? verifikationer.map((v) => (v.id && egna.has(v.id)
    ? { ...v, kundVat: egna.get(v.id) ?? null, kundVatKalla: egna.get(v.id) ? 'hand' as const : null } : v)) : verifikationer), [verifikationer, egna]);
  const ps = useMemo(() => periodiskSammanstallning(vers, fran, tom), [vers, fran, tom]);

  const kod = psPeriodkod(fran, typ);
  const tel = psTelefon(telefon);
  const varningar = [...ps.varningar];
  if (ps.harVaror && typ === 'kvartal') varningar.push('Perioden har varor (3108). Varor redovisas per månad om Skatteverket inte godkänt kvartal — välj en månad.');
  if (ps.rader.length && !markerad) varningar.push('Kunden är inte markerad för periodisk sammanfattning på personkortet.');
  const saknas = [!momsnr && 'kundens momsregistreringsnummer', !tel && 'kundens telefonnummer'].filter(Boolean) as string[];
  const fil = kod && momsnr && tel && ps.rader.length
    ? byggPsFil({ momsnr, period: kod, namn, telefon: tel, epost, rader: ps.rader }) : null;
  const filnamn = kod ? `PS${(momsnr ?? '').replace(/[^A-Za-z0-9]/g, '')}${kod.replace('-', 'K')}.txt` : '';

  const spara = async (p: PsPost, varde: string) => {
    if (!p.id) return;
    const vat = normaliseraVat(varde);
    const problem = vat ? vatFel(vat) : null;
    if (problem) { setFel(`${vat} ${problem}`); return; }
    setSparar(p.id); setFel('');
    try {
      const res = await fetch('/api/admin/verifikationer/kund-vat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: p.id, vat }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Kunde inte spara');
      setEgna((m) => new Map(m).set(p.id, data.vat ?? null));
      setUtkast((u) => { const n = { ...u }; delete n[p.id]; return n; });
    } catch (err) {
      setFel(err instanceof Error ? err.message : 'Kunde inte spara');
    } finally {
      setSparar('');
    }
  };

  const laddaNer = () => {
    if (!fil) return;
    const url = URL.createObjectURL(new Blob([fil.bytes], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url; a.download = filnamn; a.click();
    URL.revokeObjectURL(url);
  };

  const kalla = (p: PsPost) => p.vatKalla === 'flode' ? 'från Flöde' : p.vatKalla === 'namn' ? `samma köpare som ${p.vatFran}` : 'inskrivet';
  const falt = 'bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-900 w-40 focus:outline-none focus:border-blue-500';
  const vaxla = (k: string) => setOppna((o) => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  return (
    <section>
      <div className="flex items-center gap-2 flex-wrap mb-1">
        <h3 className="text-slate-900 text-base font-semibold mr-auto">Periodisk sammanställning</h3>
        {ps.rader.length > 0 && kod && (
          <>
            <button onClick={() => setVisaFil(!visaFil)} disabled={!fil}
              className="px-3 py-1.5 text-xs bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-900 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed">
              {visaFil ? 'Dölj filen' : 'Visa filen'}
            </button>
            <button onClick={laddaNer} disabled={!fil} title="Ladda upp filen i Skatteverkets e-tjänst Filöverföring"
              className="px-3 py-1.5 text-xs bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed">
              Ladda ner fil
            </button>
          </>
        )}
      </div>
      <p className="text-slate-500 text-xs mb-2">
        {fran} – {tom} · försäljning till företag i andra EU-länder (3108 varor, 3308 tjänster).
        {kod
          ? <> Lämnas senast {sistaDag(tom)} i e-tjänsten Filöverföring.</>
          : <> Tjänster lämnas per kvartal och varor per månad — välj en period ovan för att få filen.</>}
      </p>
      {saknas.length > 0 && ps.rader.length > 0 && kod && (
        <p className="text-red-600 text-xs mb-2">Filen behöver {saknas.join(' och ')} — fyll i på personkortet.</p>
      )}
      <Varningar varningar={varningar} className="mb-2" />
      {fel && <p className="text-red-600 text-xs mb-2">{fel}</p>}

      {ps.poster.length === 0 ? (
        <p className="text-slate-500 text-sm">Ingen EU-försäljning i perioden — då lämnas ingen sammanställning.</p>
      ) : (
        <>
          {ps.rader.length > 0 && (
            <table className="w-full text-sm mb-3">
              <thead>
                <tr className="text-slate-500 text-[11px] uppercase tracking-widest border-b border-slate-200">
                  <th className="text-left font-medium pb-1.5 pr-3">Köparens VAT-nummer</th>
                  <th className="text-left font-medium pb-1.5 pr-3">Köpare</th>
                  <th className="text-right font-medium pb-1.5 pl-3 w-28">Varor</th>
                  <th className="text-right font-medium pb-1.5 pl-3 w-28">Tjänster</th>
                </tr>
              </thead>
              <tbody>
                {ps.rader.map((r) => { const oppen = oppna.has(r.vat); return (
                  <Fragment key={r.vat}>
                    <tr onClick={() => vaxla(r.vat)} title={oppen ? 'Dölj verifikationerna' : 'Visa verifikationerna'}
                      className={`border-t border-slate-100 cursor-pointer hover:bg-slate-50 ${oppen ? 'bg-slate-50' : ''}`}>
                      <td className="py-1.5 pr-3 tabular-nums text-slate-900">
                        <span className="inline-block w-3 text-slate-400 text-[10px]">{oppen ? '▾' : '▸'}</span>{r.vat}
                        <span className="ml-2 text-xs text-slate-400">{EU_LAND[r.vat.slice(0, 2)]}</span>
                      </td>
                      <td className="py-1.5 pr-3 text-slate-700">{[...new Set(r.poster.map((p) => p.kopare))].join(', ')}</td>
                      <td className="py-1.5 pl-3 text-right tabular-nums">{r.varor ? hela.format(r.varor) : ''}</td>
                      <td className="py-1.5 pl-3 text-right tabular-nums">{r.tjanster ? hela.format(r.tjanster) : ''}</td>
                    </tr>
                    {oppen && r.poster.map((p) => (
                      <tr key={p.id || p.nr} className="text-slate-600 text-xs bg-slate-50">
                        <td className="py-0.5 pr-3 pl-6 text-slate-400">{p.datum} {p.nr} · {kalla(p)}</td>
                        <td className="py-0.5 pr-3 truncate max-w-0">{p.text}</td>
                        <td className="py-0.5 pl-3 text-right tabular-nums">{p.varor ? kr.format(p.varor) : ''}</td>
                        <td className="py-0.5 pl-3 text-right tabular-nums">{p.tjanster ? kr.format(p.tjanster) : ''}</td>
                      </tr>
                    ))}
                  </Fragment>
                ); })}
                <tr className="border-t-2 border-slate-300 font-semibold text-slate-900">
                  <td className="py-2 pr-3" colSpan={2}>Summa · ska stämma med momsdeklarationens ruta 35 och 39</td>
                  <td className="py-2 pl-3 text-right tabular-nums">{ps.summa.varor ? hela.format(ps.summa.varor) : ''}</td>
                  <td className="py-2 pl-3 text-right tabular-nums">{ps.summa.tjanster ? hela.format(ps.summa.tjanster) : ''}</td>
                </tr>
              </tbody>
            </table>
          )}

          {ps.utanVat.length > 0 && (
            <div className="border border-amber-200 bg-amber-50 rounded-lg px-3 py-2">
              <p className="text-xs font-semibold text-amber-800 mb-1">Saknar köparens VAT-nummer</p>
              <table className="w-full text-xs">
                <tbody>
                  {ps.utanVat.map((p) => (
                    <tr key={p.id || p.nr} className="border-t border-amber-100 first:border-0">
                      <td className="py-1 pr-3 text-slate-500 whitespace-nowrap tabular-nums">{p.datum} {p.nr}</td>
                      <td className="py-1 pr-3 text-slate-800">{p.text}</td>
                      <td className="py-1 pr-3 text-right tabular-nums whitespace-nowrap">{kr.format(p.varor + p.tjanster)}</td>
                      <td className="py-1 text-right whitespace-nowrap">
                        <form onSubmit={(e) => { e.preventDefault(); void spara(p, utkast[p.id] ?? ''); }} className="inline-flex gap-1">
                          <input value={utkast[p.id] ?? ''} onChange={(e) => setUtkast((u) => ({ ...u, [p.id]: e.target.value }))}
                            placeholder="t.ex. DE123456789" className={falt} disabled={sparar === p.id || !p.id} />
                          <button type="submit" disabled={sparar === p.id || !(utkast[p.id] ?? '').trim()}
                            className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-white rounded-lg disabled:opacity-40">
                            {sparar === p.id ? '…' : 'Spara'}
                          </button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-[11px] text-amber-700 mt-1">Numret står oftast på fakturan. Det används för alla verifikationer med samma köpare.</p>
            </div>
          )}
        </>
      )}

      {fil && (
        <div className="flex items-center gap-3 flex-wrap mt-3">
          <DragFil namn={filnamn} mime="text/plain" bytes={fil.bytes} />
          <span className="text-[11px] text-slate-500">Dra filen till Skatteverkets fönster</span>
        </div>
      )}
      {visaFil && fil && (
        <pre className="mt-2 bg-slate-50 border border-slate-200 rounded-lg p-3 text-[11px] text-slate-700 overflow-x-auto whitespace-pre">{fil.text}</pre>
      )}
    </section>
  );
}
