'use client';

import { useCallback, useEffect, useState } from 'react';

/**
 * Alla mottagare i utskicket, en rad per mottagare med status och vad som
 * hänt. De som inte fått mejlet än kan tas bort ur kön, och läggas tillbaka.
 */

interface Rad {
  id: string;
  email: string;
  namn: string | null;
  telefon: string | null;
  ort: string | null;
  status: string;
  fel: string | null;
  skickad_at: string | null;
  levererad_at: string | null;
  oppnad_at: string | null;
  klickad_at: string | null;
  svarat_at: string | null;
  avregistrerad_at: string | null;
  borttagen_at: string | null;
  till_ringlistan_at: string | null;
}

const STATUS: Record<string, { text: string; farg: string }> = {
  vantar: { text: 'Väntar', farg: 'bg-slate-100 text-slate-600' },
  skickar: { text: 'Skickas nu', farg: 'bg-sky-50 text-sky-700' },
  skickad: { text: 'Skickad', farg: 'bg-emerald-50 text-emerald-700' },
  studsad: { text: 'Studsade', farg: 'bg-amber-50 text-amber-800' },
  anmald: { text: 'Anmäld som skräppost', farg: 'bg-amber-100 text-amber-900' },
  avregistrerad: { text: 'Avregistrerad', farg: 'bg-slate-100 text-slate-600' },
  fel: { text: 'Fel', farg: 'bg-amber-50 text-amber-800' },
  borttagen: { text: 'Borttagen', farg: 'bg-slate-100 text-slate-400 line-through' },
};

const VISA = [
  ['', 'Alla'], ['vantar', 'Väntar'], ['skickad', 'Skickade'], ['oppnad', 'Öppnade'], ['svarat', 'Svarade'],
  ['studsad', 'Studsade'], ['anmald', 'Anmälda som skräppost'], ['avregistrerad', 'Avregistrerade'],
  ['fel', 'Fel'], ['borttagen', 'Borttagna'],
];

const dag = (d: string | null) => (d ? new Date(d).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' }) : '');

/** "skickad 6 dec · öppnade 7 dec · svarade 7 dec" */
function handelser(r: Rad): string {
  return [
    r.skickad_at && `skickad ${dag(r.skickad_at)}`,
    r.oppnad_at && `öppnade ${dag(r.oppnad_at)}`,
    r.klickad_at && `klickade ${dag(r.klickad_at)}`,
    r.svarat_at && `svarade ${dag(r.svarat_at)}`,
    r.avregistrerad_at && `avregistrerade sig ${dag(r.avregistrerad_at)}`,
    r.till_ringlistan_at && 'i ringlistan',
    r.borttagen_at && `borttagen ${dag(r.borttagen_at)}`,
    r.fel && (r.status === 'fel' || r.status === 'studsad' || r.status === 'vantar') && r.fel,
  ].filter(Boolean).join(' · ');
}

export default function Mottagare({ version, onAndrat }: { version: number; onAndrat: () => void }) {
  const [sok, setSok] = useState('');
  const [sokord, setSokord] = useState('');
  const [visa, setVisa] = useState('');
  const [sida, setSida] = useState(0);
  const [data, setData] = useState<{ rader: Rad[]; antal: number; perSida: number } | null>(null);
  const [fel, setFel] = useState('');
  const [upptagen, setUpptagen] = useState('');

  // Sökningen körs en stund efter att man slutat skriva
  useEffect(() => {
    const t = setTimeout(() => { setSokord(sok.trim()); setSida(0); }, 300);
    return () => clearTimeout(t);
  }, [sok]);

  const ladda = useCallback(async () => {
    const p = new URLSearchParams({ sok: sokord, visa, sida: String(sida) });
    try {
      const d = await fetch(`/api/admin/kampanj/mottagare?${p}`).then((r) => r.json());
      if (d.error) { setFel(d.error); return; }
      setFel('');
      setData(d);
    } catch { setFel('Kunde inte hämta mottagarna'); }
  }, [sokord, visa, sida]);
  useEffect(() => { ladda(); }, [ladda, version]);

  const andra = async (id: string, action: 'ta-bort' | 'lagg-tillbaka') => {
    setUpptagen(id); setFel('');
    try {
      const res = await fetch('/api/admin/kampanj/mottagare', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, id }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || d.error) throw new Error(d.error || 'Något gick fel');
      await ladda();
      onAndrat();
    } catch (e) { setFel(e instanceof Error ? e.message : 'Något gick fel'); }
    finally { setUpptagen(''); }
  };

  const sidor = data ? Math.max(1, Math.ceil(data.antal / data.perSida)) : 1;

  return (
    <section className="bg-white rounded-xl border border-slate-200 p-4">
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="mr-auto">
          <h2 className="text-sm font-semibold text-slate-900">Mottagare</h2>
          <p className="text-xs text-slate-500">Ta bort någon ur kön så får de inget mejl. De som tagits bort kan läggas tillbaka.</p>
        </div>
        <input value={sok} onChange={(e) => setSok(e.target.value)} placeholder="Sök namn, mejl eller ort"
          className="w-60 bg-white text-slate-900 placeholder:text-slate-400 border border-slate-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-blue-500" />
        <select value={visa} onChange={(e) => { setVisa(e.target.value); setSida(0); }}
          className="bg-white text-slate-900 border border-slate-300 rounded-lg px-2 py-1.5 text-sm">
          {VISA.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
      </div>

      {fel && <p className="text-amber-800 text-sm bg-amber-50 rounded-lg px-3 py-2 mb-3">{fel}</p>}

      {!data ? <p className="text-sm text-slate-400">Hämtar…</p> : data.rader.length === 0 ? <p className="text-sm text-slate-400">Ingen hittades.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                <th className="py-1.5 pr-3">Namn</th><th className="pr-3">Mejl</th><th className="pr-3">Ort</th>
                <th className="pr-3">Status</th><th className="pr-3">Händelser</th><th />
              </tr>
            </thead>
            <tbody>
              {data.rader.map((r) => {
                const st = STATUS[r.status] ?? { text: r.status, farg: 'bg-slate-100 text-slate-600' };
                return (
                  <tr key={r.id} className="border-b border-slate-100 last:border-0 align-top">
                    <td className="py-1.5 pr-3 text-slate-900">{r.namn ?? '—'}</td>
                    <td className="py-1.5 pr-3 text-slate-600 break-all">{r.email}</td>
                    <td className="py-1.5 pr-3 text-slate-600">{r.ort ?? ''}</td>
                    <td className="py-1.5 pr-3 whitespace-nowrap">
                      <span className={`text-xs px-2 py-0.5 rounded-full ${st.farg}`}>{st.text}</span>
                    </td>
                    <td className="py-1.5 pr-3 text-xs text-slate-500">{handelser(r)}</td>
                    <td className="py-1.5 text-right whitespace-nowrap">
                      {(r.status === 'vantar' || r.status === 'fel') && (
                        <button onClick={() => andra(r.id, 'ta-bort')} disabled={!!upptagen}
                          className="text-xs text-slate-500 hover:text-slate-900 hover:underline disabled:opacity-40">
                          {upptagen === r.id ? 'Tar bort…' : 'Ta bort'}
                        </button>
                      )}
                      {r.status === 'borttagen' && (
                        <button onClick={() => andra(r.id, 'lagg-tillbaka')} disabled={!!upptagen}
                          className="text-xs text-blue-700 hover:underline disabled:opacity-40">
                          {upptagen === r.id ? 'Lägger tillbaka…' : 'Lägg tillbaka'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {data && data.antal > 0 && (
        <div className="flex items-center gap-3 mt-3 text-xs text-slate-500">
          <span className="mr-auto">{data.antal} mottagare</span>
          <button onClick={() => setSida((s) => s - 1)} disabled={sida === 0}
            className="px-2 py-1 rounded border border-slate-300 bg-white text-slate-700 disabled:opacity-40">Föregående</button>
          <span>Sida {sida + 1} av {sidor}</span>
          <button onClick={() => setSida((s) => s + 1)} disabled={sida + 1 >= sidor}
            className="px-2 py-1 rounded border border-slate-300 bg-white text-slate-700 disabled:opacity-40">Nästa</button>
        </div>
      )}
    </section>
  );
}
