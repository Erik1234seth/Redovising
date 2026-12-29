'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ByransFraga, ByransVy } from '@/lib/bokslut/svar';
import { svarKort, svaretsFalt } from '@/lib/bokslut/typer';
import { Forhandsvisning } from './_forhandsvisning';

/**
 * Frågorna inför bokslutet, i bokslutsfliken: vilka kunden får och varför, och
 * vad hen svarat. Byrån kan ta bort en fråga som inte behövs, se sidan som
 * kunden ser den och skicka länken. (/api/admin/bokslutsfragor)
 */

const DAG = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'long', timeZone: 'Europe/Stockholm' });
const knapp = 'rounded-lg border px-3 py-1.5 text-sm font-medium transition disabled:opacity-50';

async function api(query: string, method = 'GET', body?: unknown) {
  const res = await fetch(`/api/admin/bokslutsfragor${query}`, { method, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'Något gick fel');
  return json;
}

export function Bokslutsfragor({ userId, onError }: { userId: string; onError: (message: string) => void }) {
  const [vy, setVy] = useState<ByransVy | null>(null);
  const [fel, setFel] = useState('');
  const [visa, setVisa] = useState(false);
  const [fragaOm, setFragaOm] = useState(false);
  const [arbetar, setArbetar] = useState(false);

  const ladda = useCallback(async () => {
    try { setVy(await api(`?userId=${encodeURIComponent(userId)}`)); setFel(''); } catch (err) { setFel(err instanceof Error ? err.message : String(err)); }
  }, [userId]);
  useEffect(() => { ladda(); }, [ladda]);
  const stang = useCallback(() => setVisa(false), []);

  const gor = async (vad: () => Promise<unknown>) => {
    setArbetar(true);
    try { await vad(); await ladda(); } catch (err) { onError(err instanceof Error ? err.message : String(err)); } finally { setArbetar(false); }
  };

  if (fel) return <p className="mt-8 text-sm text-red-600">{fel}</p>;
  if (!vy) return <p className="mt-8 text-sm text-slate-500">Hämtar frågorna inför bokslutet…</p>;

  const aktiva = vy.fragor.filter((f) => !f.dold);
  const dolda = vy.fragor.filter((f) => f.dold);
  const svarade = aktiva.filter((f) => f.svar).length;

  return (
    <section className="mt-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900">Frågor till kunden inför bokslutet {vy.ar}</h3>
          <p className="mt-0.5 text-sm text-slate-600">
            {vy.skickadAt
              ? `Skickade ${DAG.format(new Date(vy.skickadAt))} till ${vy.tillEmail}. ${svarade} av ${aktiva.length} besvarade.${vy.paminnelser ? ` ${vy.paminnelser === 1 ? 'En påminnelse' : `${vy.paminnelser} påminnelser`} skickad${vy.paminnelser === 1 ? '' : 'e'}.` : ''}`
              : `${aktiva.length} frågor. Inget är skickat.`}
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setVisa(true)} className={`${knapp} border-slate-300 bg-white text-slate-800 hover:border-slate-400`}>Visa som kunden</button>
          {!vy.skickadAt && <button type="button" disabled={arbetar || !aktiva.length} onClick={() => setFragaOm(true)} className={`${knapp} border-blue-600 bg-blue-600 text-white hover:bg-blue-700`}>Skicka till kunden</button>}
        </div>
      </div>

      {fragaOm && !vy.skickadAt && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-slate-800">
          <span className="mr-auto">Kunden får ett mejl med en länk till {aktiva.length} frågor. Skicka nu?</span>
          <button type="button" onClick={() => setFragaOm(false)} className={`${knapp} border-slate-300 bg-white text-slate-800`}>Avbryt</button>
          <button type="button" disabled={arbetar} onClick={() => gor(async () => { await api('', 'POST', { userId }); setFragaOm(false); })} className={`${knapp} border-blue-600 bg-blue-600 text-white`}>{arbetar ? 'Skickar…' : 'Ja, skicka'}</button>
        </div>
      )}
      {vy.varningar.map((v) => <p key={v} className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">{v}</p>)}

      <ul className="mt-4 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
        {aktiva.map((f) => <Rad key={f.id} f={f} filer={vy.filer} arbetar={arbetar} onDold={(dold) => gor(() => api('', 'PATCH', { userId, id: f.id, dold }))} />)}
      </ul>
      {dolda.length > 0 && (
        <details className="mt-3 text-sm text-slate-600">
          <summary className="cursor-pointer py-1 font-medium">{dolda.length === 1 ? 'En fråga ställs inte' : `${dolda.length} frågor ställs inte`}</summary>
          <ul className="mt-1 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
            {dolda.map((f) => <Rad key={f.id} f={f} filer={vy.filer} arbetar={arbetar} onDold={(dold) => gor(() => api('', 'PATCH', { userId, id: f.id, dold }))} />)}
          </ul>
        </details>
      )}
      {visa && <Forhandsvisning userId={userId} onStang={stang} bokslut />}
    </section>
  );
}

function Rad({ f, filer, arbetar, onDold }: { f: ByransFraga; filer: Record<string, string>; arbetar: boolean; onDold: (dold: boolean) => void }) {
  return (
    <li className="flex items-start justify-between gap-4 px-4 py-3">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-slate-900">{f.fraga}</p>
        {f.svar ? (
          <div className="mt-1 text-sm text-slate-800">
            {/* "Vet inte" och egna svar måste någon på byrån läsa */}
            <p className={f.svar.vetEj || f.svar.eget !== undefined ? 'font-medium text-amber-800' : ''}>{svarKort(f.svar)}</p>
            {svaretsFalt(f, f.svar).map((s) => (
              <div key={s.etikett} className="mt-1.5">
                <span className="text-slate-500">{s.etikett}</span>
                {s.text && <p className="whitespace-pre-wrap break-words">{s.text}</p>}
                {s.rader?.map((r, i) => <p key={i} className="break-words">{r}</p>)}
                {s.filer?.map((id) => <a key={id} href={`/api/admin/underlag/${id}/ladda-ner`} className="block break-all text-blue-700 hover:underline">{filer[id] ?? 'Filen är borttagen'}</a>)}
              </div>
            ))}
          </div>
        ) : <p className="mt-0.5 text-sm text-slate-500">{f.varfor}</p>}
      </div>
      {!f.svar && <button type="button" disabled={arbetar} onClick={() => onDold(!f.dold)} className="shrink-0 py-0.5 text-sm text-slate-500 underline hover:text-slate-900 disabled:opacity-50">{f.dold ? 'Ställ frågan' : 'Ställ inte'}</button>}
    </li>
  );
}
