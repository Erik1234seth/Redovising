'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  EU_LAND, byggPsFil, normaliseraVat, periodiskSammanstallning, psPerioder, psPeriodkod, psTelefon, vatFel,
  type PsPost, type PsRad,
} from '@/lib/moms/periodisk';
import { vardag } from '@/lib/deadlines';
import { DragFil } from './_dragfil';
import { Varningar } from './_varningar';
import type { Ver } from './_verifikationer';

/**
 * Periodisk sammanställning i Rapporter: försäljningen till EU-företag (regelverk/konton.ts) per
 * köpare, uppdelad på månader eller kvartal i räkenskapsåret, med en fil per
 * period till Skatteverkets e-tjänst Filöverföring.
 *
 * Köpare utan VAT-nummer letas upp automatiskt när rapporten öppnas —
 * kundregistret först, sedan webben, och bara nummer som VIES godkänner
 * sparas (se /api/admin/periodisk/vat). Det som inte hittas skrivs in för
 * hand; ett nummer räcker för alla verifikationer med samma köpare.
 */

const hela = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 0 });
const kr = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Sista dagen att lämna: den 25:e månaden efter perioden, eller närmaste vardag efter. */
function sistaDag(tom: string): string {
  const ar = Number(tom.slice(0, 4)); const m = Number(tom.slice(5, 7));
  return vardag(m === 12 ? `${ar + 1}-01-25` : `${ar}-${String(m + 1).padStart(2, '0')}-25`);
}

const nyckel = (namn: string) => namn.toLowerCase().replace(/[^a-z0-9åäöæøü]/g, '');
/** Bara ett referensnummer, som "294633538771" — inget namn att söka på. */
const harNamn = (kopare: string) => /[a-zåäöæøü]{3}/i.test(kopare);
const ejHittat = (info?: string | null) => !!info && /^(ej hittat|Sökningen misslyckades)/.test(info);

type Andring = { vat: string | null; kalla: 'hand' | 'auto' | null; info: string | null };

export function PeriodiskSammanstallning({ verifikationer, fran, tom, userId, momsnr, namn, telefon, epost, markerad, psPeriod, last }: {
  verifikationer: Ver[];
  /** Räkenskapsåret, som delas upp i månader eller kvartal. */
  fran: string;
  tom: string;
  /** Kundens profil, för den automatiska sökningen. */
  userId: string | null;
  momsnr: string | null;
  namn: string;
  telefon: string | null;
  epost: string | null;
  /** Personkortets kryss "Ska ha periodisk sammanfattning". */
  markerad: boolean;
  /** Månad eller kvartal som sparats på kunden (`profiles.ps_period`). */
  psPeriod?: 'månad' | 'kvartal' | null;
  /**
   * Låser rapporten till en enda period, som på sidan Inlämning: `fran`–`tom`
   * är då perioden, valet månad/kvartal döljs och filen visas direkt.
   */
  last?: 'månad' | 'kvartal';
}) {
  // Nummer som skrivits in eller hittats sedan sidan laddades
  const [andrat, setAndrat] = useState<Map<string, Andring>>(new Map());
  const [utkast, setUtkast] = useState<Record<string, string>>({});
  const [sparar, setSparar] = useState('');
  const [fel, setFel] = useState('');
  const [soker, setSoker] = useState('');
  const [oppna, setOppna] = useState<Set<string>>(new Set());
  const [visaFil, setVisaFil] = useState('');

  const vers = useMemo(() => (andrat.size ? verifikationer.map((v) => {
    const a = v.id ? andrat.get(v.id) : undefined;
    return a ? { ...v, kundVat: a.vat, kundVatKalla: a.vat ? a.kalla : null, kundVatInfo: a.info } : v;
  }) : verifikationer), [verifikationer, andrat]);
  const helaAret = useMemo(() => periodiskSammanstallning(vers, fran, tom), [vers, fran, tom]);

  // Månad eller kvartal: varor redovisas per månad, bara tjänster per kvartal. Valet sparas på kunden,
  // så att kön på sidan Inlämning räknar med samma perioder.
  const [valdTyp, setValdTyp] = useState<'månad' | 'kvartal' | null>(psPeriod ?? null);
  // Ändras valet på kundkortet följer rapporten med
  useEffect(() => { setValdTyp(psPeriod ?? null); }, [psPeriod]);
  const typ = last ?? valdTyp ?? (helaAret.harVaror ? 'månad' : 'kvartal');
  const byttTyp = (t: 'månad' | 'kvartal') => {
    const fore = valdTyp;
    setValdTyp(t);
    if (!userId) return;
    fetch('/api/admin/people', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ profileId: userId, psPeriod: t }),
    }).then((r) => { if (!r.ok) throw new Error(); }).catch(() => { setValdTyp(fore); setFel('Kunde inte spara valet månad/kvartal'); });
  };

  const perioder = useMemo(() => psPerioder(fran, tom, typ)
    .map((p) => ({ ...p, ps: periodiskSammanstallning(vers, p.fran, p.tom) }))
    .filter((p) => p.ps.poster.length), [vers, fran, tom, typ]);

  // Köparna att leta nummer åt: har ett namn och har inte redan letats efter
  const attSoka = (igen: boolean) => {
    const grupper = new Map<string, { namn: string; ids: string[]; ledtradar: string[] }>();
    for (const p of helaAret.utanVat) {
      if (!p.id || !harNamn(p.kopare) || (!igen && ejHittat(p.info))) continue;
      const g = grupper.get(nyckel(p.kopare)) ?? { namn: p.kopare, ids: [], ledtradar: [] };
      g.ids.push(p.id); g.ledtradar.push(`${p.datum} ${p.text} ${kr.format(p.varor + p.tjanster)} kr`);
      grupper.set(nyckel(p.kopare), g);
    }
    return [...grupper.values()];
  };

  const sok = async (igen = false) => {
    const kopare = attSoka(igen);
    if (!userId || !kopare.length || soker) return;
    setSoker(`Letar efter VAT-nummer för ${kopare.length} ${kopare.length === 1 ? 'köpare' : 'köpare'}: ${kopare.map((k) => k.namn).join(', ')}`);
    setFel('');
    try {
      const res = await fetch('/api/admin/periodisk/vat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId, kopare }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Sökningen misslyckades');
      setAndrat((m) => {
        const n = new Map(m);
        for (const s of data.svar as { namn: string; vat: string | null; kalla: string }[]) {
          const g = kopare.find((k) => k.namn === s.namn);
          for (const id of g?.ids ?? []) n.set(id, { vat: s.vat, kalla: s.vat ? 'auto' : null, info: s.kalla });
        }
        return n;
      });
    } catch (err) {
      setFel(err instanceof Error ? err.message : 'Sökningen misslyckades');
    } finally {
      setSoker('');
    }
  };

  // Automatiskt när rapporten öppnas, en gång per sida
  const sokt = useRef(false);
  useEffect(() => {
    if (sokt.current || !userId || !attSoka(false).length) return;
    sokt.current = true;
    void sok();
  });

  /** Tar bort ett automatiskt hittat nummer från alla verifikationer med samma köpare. */
  const taBort = async (ids: string[]) => {
    setFel('');
    for (const id of ids) {
      const res = await fetch('/api/admin/verifikationer/kund-vat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, vat: '' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setFel(data.error || 'Kunde inte ta bort'); return; }
      setAndrat((m) => new Map(m).set(id, { vat: null, kalla: null, info: data.kalla ?? null }));
    }
  };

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
      setAndrat((m) => new Map(m).set(p.id, { vat: data.vat ?? null, kalla: 'hand', info: null }));
      setUtkast((u) => { const n = { ...u }; delete n[p.id]; return n; });
    } catch (err) {
      setFel(err instanceof Error ? err.message : 'Kunde inte spara');
    } finally {
      setSparar('');
    }
  };

  const tel = psTelefon(telefon);
  const saknas = [!momsnr && 'kundens momsregistreringsnummer', !tel && 'kundens telefonnummer'].filter(Boolean) as string[];
  const filFor = (p: { fran: string; ps: { rader: PsRad[] } }) => {
    const kod = psPeriodkod(p.fran, typ);
    if (!kod || !momsnr || !tel || !p.ps.rader.length) return null;
    return { ...byggPsFil({ momsnr, period: kod, namn, telefon: tel, epost, rader: p.ps.rader }),
      filnamn: `PS${momsnr.replace(/[^A-Za-z0-9]/g, '')}${kod.replace('-', 'K')}.txt` };
  };
  const laddaNer = (fil: { bytes: Uint8Array<ArrayBuffer>; filnamn: string }) => {
    const url = URL.createObjectURL(new Blob([fil.bytes], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url; a.download = fil.filnamn; a.click();
    URL.revokeObjectURL(url);
  };

  const kalla = (p: PsPost) => p.vatKalla === 'flode' ? 'från Flöde'
    : p.vatKalla === 'namn' ? `samma köpare som ${p.vatFran}`
    : p.vatKalla === 'auto' ? `hittat automatiskt: ${p.info ?? ''}` : 'inskrivet för hand';
  const vaxla = (k: string) => setOppna((o) => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const knapp = 'px-2.5 py-1 text-xs rounded-lg border disabled:opacity-40 disabled:cursor-not-allowed';
  const varningar = helaAret.varningar.filter((v) => !/saknar köparens VAT-nummer/.test(v));
  if (helaAret.rader.length && !markerad) varningar.push('Kunden är inte markerad för periodisk sammanfattning på personkortet.');
  if (helaAret.harVaror && typ === 'kvartal') varningar.push('Året har varor. Varor redovisas per månad om inte Skatteverket godkänt kvartal.');
  const provade = helaAret.utanVat.filter((p) => ejHittat(p.info)).length;
  // De automatiskt hittade, en rad per köpare, så att de går att titta igenom
  const hittade = [...helaAret.poster.filter((p) => p.vatKalla === 'auto' && p.vat).reduce((m, p) => {
    const g = m.get(p.vat!) ?? { vat: p.vat!, kopare: p.kopare, info: p.info ?? '', ids: [] as string[] };
    g.ids.push(p.id);
    return m.set(p.vat!, g);
  }, new Map<string, { vat: string; kopare: string; info: string; ids: string[] }>()).values()];
  const lank = (info: string) => info.match(/https?:\/\/[^\s)]+/)?.[0];

  return (
    <section>
      <div className="flex items-center gap-2 flex-wrap mb-1">
        <h3 className="text-slate-900 text-base font-semibold mr-auto">Periodisk sammanställning</h3>
        {!last && (
        <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden text-xs">
          {(['månad', 'kvartal'] as const).map((t) => (
            <button key={t} onClick={() => byttTyp(t)}
              className={`px-3 py-1.5 ${typ === t ? 'bg-slate-800 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'}`}>
              {t === 'månad' ? 'Månadsvis' : 'Kvartalsvis'}
            </button>
          ))}
        </div>
        )}
      </div>
      <p className="text-slate-500 text-xs mb-2">
        {fran} – {tom} · försäljning till företag i andra EU-länder, varor och tjänster.
        Tjänster lämnas per kvartal och varor per månad, senast den 25:e månaden efter, i e-tjänsten Filöverföring.
      </p>
      {saknas.length > 0 && helaAret.rader.length > 0 && (
        <p className="text-red-600 text-xs mb-2">Filerna behöver {saknas.join(' och ')} — fyll i på personkortet.</p>
      )}
      <Varningar varningar={varningar} className="mb-2" />
      {fel && <p className="text-red-600 text-xs mb-2">{fel}</p>}
      {soker && <p className="text-blue-700 text-xs mb-2 animate-pulse">{soker}…</p>}

      {helaAret.poster.length === 0 ? (
        <p className="text-slate-500 text-sm">Ingen EU-försäljning under året — då lämnas ingen sammanställning.</p>
      ) : (
        <>
          {helaAret.utanVat.length > 0 && (
            <div className="border border-amber-200 bg-amber-50 rounded-lg px-3 py-2 mb-4">
              <div className="flex items-center gap-2 mb-1">
                <p className="text-xs font-semibold text-amber-800 mr-auto">
                  {helaAret.utanVat.length} {helaAret.utanVat.length === 1 ? 'försäljning saknar' : 'försäljningar saknar'} köparens VAT-nummer och kommer inte med i filerna
                </p>
                {provade > 0 && !soker && userId && (
                  <button onClick={() => void sok(true)} className={`${knapp} bg-white border-amber-300 text-amber-800 hover:bg-amber-100`}>Sök igen</button>
                )}
              </div>
              <table className="w-full text-xs">
                <tbody>
                  {helaAret.utanVat.map((p) => (
                    <tr key={p.id || p.nr} className="border-t border-amber-100 align-top">
                      <td className="py-1 pr-3 text-slate-500 whitespace-nowrap tabular-nums">{p.datum} {p.nr}</td>
                      <td className="py-1 pr-3 text-slate-800">
                        {p.text}
                        {p.info && <span className="block text-[11px] text-amber-700">{p.info}</span>}
                        {!harNamn(p.kopare) && <span className="block text-[11px] text-amber-700">Inget köparnamn att söka på — titta i banken eller fakturan</span>}
                      </td>
                      <td className="py-1 pr-3 text-right tabular-nums whitespace-nowrap">{kr.format(p.varor + p.tjanster)}</td>
                      <td className="py-1 text-right whitespace-nowrap">
                        <form onSubmit={(e) => { e.preventDefault(); void spara(p, utkast[p.id] ?? ''); }} className="inline-flex gap-1">
                          <input value={utkast[p.id] ?? ''} onChange={(e) => setUtkast((u) => ({ ...u, [p.id]: e.target.value }))}
                            placeholder="t.ex. DE123456789" disabled={sparar === p.id || !p.id}
                            className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-900 w-36 focus:outline-none focus:border-blue-500" />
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
            </div>
          )}

          {hittade.length > 0 && (
            <div className="border border-blue-200 bg-blue-50 rounded-lg px-3 py-2 mb-4">
              <p className="text-xs font-semibold text-blue-900 mb-1">Hittade automatiskt — titta att det är rätt företag</p>
              <table className="w-full text-xs">
                <tbody>
                  {hittade.map((h) => {
                    const url = lank(h.info);
                    const bekraftat = /VIES: (?!giltigt|svarade)/.test(h.info);
                    return (
                      <tr key={h.vat} className="border-t border-blue-100 first:border-0 align-top">
                        <td className="py-1 pr-3 text-slate-800">{h.kopare}</td>
                        <td className="py-1 pr-3 tabular-nums text-slate-900 whitespace-nowrap">{h.vat}</td>
                        <td className="py-1 pr-3 text-[11px] text-slate-600">
                          {bekraftat ? `VIES bekräftar namnet: ${h.info.split('VIES: ')[1]}` : 'Giltigt i VIES, men landets register visar inte namnet'}
                          {url && <> · <a href={url} target="_blank" rel="noreferrer" className="text-blue-700 underline">källan</a></>}
                        </td>
                        <td className="py-1 text-right">
                          <button onClick={() => void taBort(h.ids)} title="Ta bort numret — skriv in rätt nummer för hand"
                            className={`${knapp} bg-white border-blue-200 text-blue-800 hover:bg-blue-100`}>Fel nummer</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <table className="w-full text-sm">
            <thead>
              <tr className="text-slate-500 text-[11px] uppercase tracking-widest border-b border-slate-200">
                <th className="text-left font-medium pb-1.5 pr-3">Period</th>
                <th className="text-left font-medium pb-1.5 pr-3">Senast</th>
                <th className="text-right font-medium pb-1.5 pl-3 w-24">Varor</th>
                <th className="text-right font-medium pb-1.5 pl-3 w-24">Tjänster</th>
                <th className="text-right font-medium pb-1.5 pl-3">Fil</th>
              </tr>
            </thead>
            <tbody>
              {perioder.map((p) => {
                // En låst period är öppen med filen synlig från start; klick fäller ihop
                const oppen = last ? !oppna.has(p.id) : oppna.has(p.id);
                const filSyns = last ? visaFil !== p.id : visaFil === p.id;
                const fil = filFor(p);
                const utan = p.ps.utanVat.length;
                const sen = sistaDag(p.tom);
                return (
                  <Fragment key={p.id}>
                    <tr onClick={() => vaxla(p.id)} className={`border-t border-slate-100 cursor-pointer hover:bg-slate-50 ${oppen ? 'bg-slate-50' : ''}`}>
                      <td className="py-1.5 pr-3 text-slate-900">
                        <span className="inline-block w-3 text-slate-400 text-[10px]">{oppen ? '▾' : '▸'}</span>
                        <span className="first-letter:uppercase inline-block">{p.namn}</span>
                        <span className="ml-2 text-xs text-slate-400">{p.ps.rader.length} {p.ps.rader.length === 1 ? 'köpare' : 'köpare'}</span>
                        {utan > 0 && <span className="ml-2 text-xs text-amber-700">{utan} utan VAT-nummer</span>}
                      </td>
                      <td className="py-1.5 pr-3 text-xs tabular-nums text-slate-500">{sen}</td>
                      <td className="py-1.5 pl-3 text-right tabular-nums">{p.ps.summa.varor ? hela.format(p.ps.summa.varor) : ''}</td>
                      <td className="py-1.5 pl-3 text-right tabular-nums">{p.ps.summa.tjanster ? hela.format(p.ps.summa.tjanster) : ''}</td>
                      <td className="py-1.5 pl-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <button onClick={() => setVisaFil(visaFil === p.id ? '' : p.id)} disabled={!fil}
                          className={`${knapp} bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-900 mr-1`}>{filSyns ? 'Dölj' : 'Visa'}</button>
                        <button onClick={() => fil && laddaNer(fil)} disabled={!fil} title="Ladda upp filen i Skatteverkets e-tjänst Filöverföring"
                          className={`${knapp} bg-blue-50 hover:bg-blue-100 border-blue-200 text-blue-700`}>Ladda ner</button>
                      </td>
                    </tr>
                    {oppen && p.ps.rader.map((r) => (
                      <Fragment key={r.vat}>
                        <tr className="text-xs bg-slate-50">
                          <td className="py-1 pr-3 pl-6 tabular-nums text-slate-900" colSpan={2}>
                            {r.vat} <span className="text-slate-400">{EU_LAND[r.vat.slice(0, 2)]}</span>
                            <span className="ml-2 text-slate-600">{[...new Set(r.poster.map((x) => x.kopare))].join(', ')}</span>
                          </td>
                          <td className="py-1 pl-3 text-right tabular-nums">{r.varor ? hela.format(r.varor) : ''}</td>
                          <td className="py-1 pl-3 text-right tabular-nums">{r.tjanster ? hela.format(r.tjanster) : ''}</td>
                          <td />
                        </tr>
                        {r.poster.map((x) => (
                          <tr key={x.id || x.nr} className="text-[11px] bg-slate-50 text-slate-500">
                            <td className="pb-1 pr-3 pl-10" colSpan={2}>{x.datum} {x.nr} · {x.text} · <span className="text-slate-400">{kalla(x)}</span></td>
                            <td className="pb-1 pl-3 text-right tabular-nums">{x.varor ? kr.format(x.varor) : ''}</td>
                            <td className="pb-1 pl-3 text-right tabular-nums">{x.tjanster ? kr.format(x.tjanster) : ''}</td>
                            <td />
                          </tr>
                        ))}
                      </Fragment>
                    ))}
                    {oppen && !p.ps.rader.length && (
                      <tr className="text-xs bg-slate-50"><td colSpan={5} className="py-1 pl-6 text-slate-500">Ingen köpare med VAT-nummer än — perioden får ingen fil.</td></tr>
                    )}
                    {filSyns && fil && (
                      <tr><td colSpan={5} className="pb-2">
                        <div className="flex items-center gap-3 flex-wrap mt-1">
                          <DragFil namn={fil.filnamn} mime="text/plain" bytes={fil.bytes} />
                          <span className="text-[11px] text-slate-500">Dra filen till Skatteverkets fönster</span>
                        </div>
                        <pre className="mt-1 bg-slate-50 border border-slate-200 rounded-lg p-3 text-[11px] text-slate-700 overflow-x-auto whitespace-pre">{fil.text}</pre>
                      </td></tr>
                    )}
                  </Fragment>
                );
              })}
              {!last && (
              <tr className="border-t-2 border-slate-300 font-semibold text-slate-900">
                <td className="py-2 pr-3" colSpan={2}>Hela året · ska stämma med momsdeklarationernas ruta 35 och 39</td>
                <td className="py-2 pl-3 text-right tabular-nums">{helaAret.summa.varor ? hela.format(helaAret.summa.varor) : ''}</td>
                <td className="py-2 pl-3 text-right tabular-nums">{helaAret.summa.tjanster ? hela.format(helaAret.summa.tjanster) : ''}</td>
                <td />
              </tr>
              )}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
