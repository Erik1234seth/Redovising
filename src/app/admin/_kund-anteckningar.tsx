'use client';

import { useCallback, useEffect, useState } from 'react';
import { fullDate } from './_pipeline';

interface Anteckning { id: string; text: string; at: string }

/**
 * Byråns egna anteckningar om kunden, överst i Kundkontext. Fritext med datum,
 * nyast först. AI:n läser dem inte — instruktioner till AI:n skrivs i inkorgen.
 */
export function KundAnteckningar({ personKey }: { personKey: string }) {
  const [anteckningar, setAnteckningar] = useState<Anteckning[] | null>(null);
  const [text, setText] = useState('');
  const [upptagen, setUpptagen] = useState(false);
  const [fel, setFel] = useState('');
  const [taBort, setTaBort] = useState<string | null>(null);

  const ladda = useCallback(async () => {
    const res = await fetch(`/api/admin/people/anteckningar?key=${encodeURIComponent(personKey)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setFel(data.error ?? 'Kunde inte hämta anteckningarna'); setAnteckningar([]); return; }
    setAnteckningar(data.anteckningar ?? []);
  }, [personKey]);

  useEffect(() => { ladda(); }, [ladda]);

  async function kor(body: object, efter?: () => void) {
    setUpptagen(true); setFel('');
    try {
      const res = await fetch('/api/admin/people/anteckningar', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'Något gick fel');
      efter?.();
      await ladda();
    } catch (e) {
      setFel(e instanceof Error ? e.message : 'Något gick fel');
    } finally {
      setUpptagen(false);
    }
  }

  const spara = () => kor({ action: 'ny', key: personKey, text }, () => setText(''));

  return (
    <section>
      <h3 className="text-xs font-semibold text-slate-600 uppercase tracking-widest mb-4">Anteckningar</h3>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && text.trim() && !upptagen) spara(); }}
        rows={3}
        placeholder="T.ex. Ringde 12/12, skickar kvittona för november efter helgerna."
        className="w-full px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
      />
      <div className="flex items-center gap-2 mt-2">
        <button
          onClick={spara}
          disabled={upptagen || !text.trim()}
          className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold rounded-lg"
        >
          {upptagen ? 'Sparar…' : 'Spara anteckning'}
        </button>
        <span className="text-slate-400 text-xs ml-1">Bara för byrån, AI:n läser dem inte.</span>
      </div>
      {fel && <p className="text-xs text-red-600 mt-2">{fel}</p>}

      {anteckningar === null ? (
        <p className="text-slate-500 text-sm mt-4">Hämtar…</p>
      ) : anteckningar.length > 0 && (
        <ul className="mt-4 space-y-2">
          {anteckningar.map((a) => (
            <li key={a.id} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
              <div className="flex items-center gap-3 mb-1">
                <span className="text-xs text-slate-500">{fullDate(a.at)}</span>
                <span className="flex-1" />
                {taBort === a.id ? (
                  <>
                    <button onClick={() => kor({ action: 'bort', id: a.id }, () => setTaBort(null))} disabled={upptagen}
                      className="text-xs font-semibold text-red-600 hover:underline">Ta bort</button>
                    <button onClick={() => setTaBort(null)} className="text-xs text-slate-500 hover:underline">Avbryt</button>
                  </>
                ) : (
                  <button onClick={() => setTaBort(a.id)} className="text-xs text-slate-400 hover:text-red-600">Ta bort</button>
                )}
              </div>
              <p className="text-slate-900 text-sm whitespace-pre-wrap break-words">{a.text}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
