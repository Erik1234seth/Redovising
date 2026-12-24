'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { slangOsparat } from '../_regelverk';

/**
 * Anteckningarna om kunden i Flöde: "hyran är till 30 % privat", "Spotify är
 * för salongen". AI:n läser dem i varje körning för kunden
 * (/api/admin/flode/anteckningar).
 */

export interface Anteckning { id: string; text: string; at: string }

const API = '/api/admin/flode/anteckningar';
const DATUM = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'short', year: 'numeric' });
const FALT = 'w-full px-3 py-2 text-sm leading-6 text-slate-900 placeholder:text-slate-400 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500';

/** Kundens anteckningar. Hämtas av sidan, så att antalet kan stå på knappen. */
export function useAnteckningar(userId: string | null) {
  const [svar, setSvar] = useState<{ userId: string; anteckningar: Anteckning[]; fel: string } | null>(null);
  const nu = useRef(userId);
  useEffect(() => { nu.current = userId; }, [userId]);
  const ladda = useCallback(async () => {
    if (!userId) return;
    // Ett svar som kommer efter att man bytt kund kastas
    const satt = (s: { anteckningar: Anteckning[]; fel: string }) => { if (nu.current === userId) setSvar({ userId, ...s }); };
    try {
      const d = await (await fetch(`${API}?userId=${encodeURIComponent(userId)}`)).json();
      if (d.error) throw new Error(d.error);
      satt({ anteckningar: d.anteckningar, fel: '' });
    } catch (err) {
      satt({ anteckningar: [], fel: err instanceof Error ? err.message : String(err) });
    }
  }, [userId]);
  useEffect(() => { ladda(); }, [ladda]);
  const aktuellt = svar?.userId === userId ? svar : null;
  return { anteckningar: aktuellt?.anteckningar ?? null, fel: aktuellt?.fel ?? '', ladda };
}

/** Kundens svar i appen sparas med en rad till AI:n först. Den visas inte här. */
const kundensSvar = (text: string) => text.startsWith('Kundens svar i appen');
const visad = (text: string) => (kundensSvar(text) ? text.split('\n').slice(1).join('\n') : text);

export function Anteckningar({ userId, anteckningar, laddfel, onAndrad, onOsparat }: {
  userId: string;
  anteckningar: Anteckning[] | null;
  laddfel: string;
  onAndrad: () => Promise<void>;
  onOsparat: (osparat: boolean) => void;
}) {
  const [ny, setNy] = useState('');
  const [andrar, setAndrar] = useState<{ id: string; fore: string; text: string } | null>(null);
  const [taBort, setTaBort] = useState<string | null>(null);
  const [upptagen, setUpptagen] = useState(false);
  const [fel, setFel] = useState('');
  const [sparad, setSparad] = useState(false);

  const osparat = !!ny.trim() || (!!andrar && andrar.text !== andrar.fore);
  useEffect(() => {
    onOsparat(osparat);
    return () => onOsparat(false);
  }, [onOsparat, osparat]);

  async function kor(metod: 'POST' | 'PATCH' | 'DELETE', body: object, efter: () => void) {
    setUpptagen(true); setFel(''); setSparad(false);
    try {
      const res = await fetch(API, { method: metod, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId, ...body }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Det gick inte att spara');
      efter();
      setSparad(metod !== 'DELETE');
      await onAndrad();
    } catch (err) {
      setFel(err instanceof Error ? err.message : String(err));
    } finally {
      setUpptagen(false);
    }
  }
  const laggTill = () => kor('POST', { text: ny }, () => setNy(''));
  const spara = () => kor('PATCH', { id: andrar!.id, text: andrar!.text, fore: andrar!.fore }, () => setAndrar(null));
  const avbryt = () => { if (!andrar || andrar.text === andrar.fore || slangOsparat()) setAndrar(null); };
  const medKommando = (gor: () => void) => (e: React.KeyboardEvent) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !upptagen) gor(); };

  return (
    <div className="px-5 py-4">
      <textarea value={ny} onChange={(e) => { setNy(e.target.value); setSparad(false); }} onKeyDown={medKommando(() => ny.trim() && laggTill())}
        rows={4} autoFocus maxLength={4000} aria-label="Ny anteckning" className={FALT}
        placeholder={'T.ex. Hyran till Fastighets AB är för hemmet, 30 % är kontoret.\nEller: Spotify är till hälften privat.'} />
      <div className="flex items-center gap-3 mt-2">
        <button type="button" onClick={laggTill} disabled={upptagen || !ny.trim()}
          className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-3 py-1.5 rounded-lg disabled:opacity-40">Spara anteckning</button>
        {sparad && <span role="status" className="text-sm text-emerald-700">Sparat. Gäller från nästa körning.</span>}
      </div>
      {(fel || laddfel) && <p className="mt-2 text-sm text-red-600">{fel || laddfel}</p>}

      <div className="mt-5 border-t border-slate-200">
        {!anteckningar ? <p className="py-4 text-sm text-slate-500">Laddar…</p>
          : !anteckningar.length ? !laddfel && <p className="py-4 text-sm text-slate-500">Inga anteckningar om kunden än.</p>
          : (
            <ul className="divide-y divide-slate-100">
              {anteckningar.map((a) => (
                <li key={a.id} className="py-3">
                  {andrar?.id === a.id ? (
                    <>
                      <textarea value={andrar.text} onChange={(e) => setAndrar({ ...andrar, text: e.target.value })} autoFocus maxLength={4000} aria-label="Ändra anteckningen"
                        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); avbryt(); } else medKommando(spara)(e); }}
                        rows={Math.max(3, Math.min(12, andrar.text.split('\n').length + Math.ceil(andrar.text.length / 70)))} className={FALT} />
                      <div className="flex items-center gap-2 mt-2">
                        <button type="button" onClick={spara} disabled={upptagen || !andrar.text.trim() || andrar.text === andrar.fore}
                          className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-3 py-1.5 rounded-lg disabled:opacity-40">Spara</button>
                        <button type="button" onClick={() => setAndrar(null)} className="text-sm text-slate-600 px-2 py-1.5">Avbryt</button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="text-sm leading-6 text-slate-900 whitespace-pre-wrap break-words">{visad(a.text)}</p>
                      <div className="flex items-center gap-3 mt-1 text-xs text-slate-500">
                        <span className="mr-auto">{kundensSvar(a.text) ? 'Kundens svar i appen, ' : ''}{DATUM.format(new Date(a.at))}</span>
                        {taBort === a.id ? (
                          <>
                            <span className="text-slate-700">Ta bort?</span>
                            <button type="button" onClick={() => kor('DELETE', { id: a.id }, () => setTaBort(null))} disabled={upptagen} className="py-1 font-medium text-red-700 hover:underline">Ja, ta bort</button>
                            <button type="button" onClick={() => setTaBort(null)} className="py-1 hover:underline">Avbryt</button>
                          </>
                        ) : (
                          <>
                            {!kundensSvar(a.text) && (
                              <button type="button" onClick={() => { if (!andrar || andrar.text === andrar.fore || slangOsparat()) setAndrar({ id: a.id, fore: a.text, text: a.text }); }}
                                className="py-1 text-blue-700 hover:underline">Ändra</button>
                            )}
                            <button type="button" onClick={() => setTaBort(a.id)} className="py-1 hover:text-red-700">Ta bort</button>
                          </>
                        )}
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
      </div>
    </div>
  );
}
