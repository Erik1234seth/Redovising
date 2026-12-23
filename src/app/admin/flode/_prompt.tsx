'use client';

import { useCallback, useEffect, useState } from 'react';

/**
 * Prompten i Flöde: hur AI:n läser underlagen, bokför och skriver frågorna till
 * kunden. Den är lång, så den visas ett avsnitt i taget (rubrikerna som börjar
 * med #). Sist ligger den korta prompten som bokför när kunden svarat.
 */

type Del = 'flode' | 'kundsvar';
interface Version { version: number | null; at: string | null; text: string }
interface PromptText { del: Del; versioner: Version[] }
interface Avsnitt { del: Del; titel: string; text: string }

const API = '/api/admin/flode/prompt';
const TID = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function delaUpp(del: Del, text: string): Avsnitt[] {
  if (del === 'kundsvar') return [{ del, titel: 'När kunden svarat', text: text.trim() }];
  return text.split(/\n(?=# )/).map((t) => {
    const rubrik = t.match(/^# (.+)/)?.[1].trim().toLowerCase() ?? 'inledning';
    return { del, titel: rubrik[0].toUpperCase() + rubrik.slice(1), text: t.trim() };
  });
}
const ihop = (avsnitt: Avsnitt[], del: Del) => avsnitt.filter((a) => a.del === del).map((a) => a.text.trim()).filter(Boolean).join('\n\n');

export function FlodesPrompt({ onOsparat }: { onOsparat: (osparat: boolean) => void }) {
  const [prompter, setPrompter] = useState<PromptText[] | null>(null);
  const [avsnitt, setAvsnitt] = useState<Avsnitt[]>([]);
  const [vald, setVald] = useState(0);
  const [sparar, setSparar] = useState(false);
  const [sparad, setSparad] = useState(false);
  const [fel, setFel] = useState('');

  const ladda = useCallback(async () => {
    const res = await fetch(API);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || 'Kunde inte hämta prompten');
    const p = d.prompter as PromptText[];
    setPrompter(p);
    setAvsnitt(p.flatMap((x) => delaUpp(x.del, x.versioner[0].text)));
  }, []);
  useEffect(() => { ladda().catch((e) => setFel(e.message)); }, [ladda]);

  const original = (prompter ?? []).flatMap((p) => delaUpp(p.del, p.versioner[0].text));
  const andrade = (prompter ?? []).filter((p) => ihop(avsnitt, p.del) !== ihop(original, p.del));
  const arAndrat = (a: Avsnitt) => original.find((o) => o.del === a.del && o.titel === a.titel)?.text !== a.text;
  const osparat = andrade.length > 0;
  useEffect(() => {
    onOsparat(osparat);
    return () => onOsparat(false);
  }, [onOsparat, osparat]);

  const nu = avsnitt[Math.min(vald, avsnitt.length - 1)];
  const versioner = prompter?.find((p) => p.del === nu?.del)?.versioner ?? [];

  /** Lägger in en tidigare version i rutan. Den gäller först när man sparar. */
  function taFram(i: number) {
    if (osparat && !window.confirm('Ersätta texten du har ändrat?')) return;
    const nya = delaUpp(nu.del, versioner[i].text);
    setAvsnitt((l) => (nu.del === 'flode' ? [...nya, ...l.filter((a) => a.del !== 'flode')] : [...l.filter((a) => a.del !== nu.del), ...nya]));
    setSparad(false);
  }

  async function spara() {
    setSparar(true); setFel('');
    try {
      for (const p of andrade) {
        const res = await fetch(API, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ del: p.del, text: ihop(avsnitt, p.del), version: p.versioner[0].version }),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || 'Det gick inte att spara');
      }
      await ladda();
      setSparad(true);
    } catch (err) {
      setFel(err instanceof Error ? err.message : String(err));
    } finally {
      setSparar(false);
    }
  }

  if (!nu) return <p className={`px-5 py-4 text-sm ${fel ? 'text-red-600' : 'text-slate-500'}`}>{fel || 'Laddar…'}</p>;
  return (
    <div className="h-full flex flex-col">
      <div className="flex-1 min-h-0 flex flex-col sm:flex-row">
        <select value={vald} onChange={(e) => setVald(Number(e.target.value))} aria-label="Avsnitt"
          className="sm:hidden m-3 mb-0 h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900">
          {avsnitt.map((a, i) => <option key={i} value={i}>{a.titel}</option>)}
        </select>
        <nav aria-label="Avsnitt" className="hidden sm:block w-48 shrink-0 overflow-y-auto border-r border-slate-100 p-2">
          {avsnitt.map((a, i) => (
            <button key={i} type="button" onClick={() => setVald(i)} aria-current={a === nu}
              className={`w-full text-left px-3 py-2 rounded-lg text-sm transition ${a === nu ? 'bg-sky-100 text-sky-950 font-medium' : 'text-slate-700 hover:bg-slate-100'}`}>
              {a.titel}{arAndrat(a) && <span className="ml-1.5 text-amber-600" title="Ändrat, inte sparat">•</span>}
            </button>
          ))}
        </nav>
        <textarea key={vald} value={nu.text} spellCheck={false} aria-label={nu.titel} autoFocus
          onChange={(e) => { const text = e.target.value; setSparad(false); setAvsnitt((l) => l.map((a) => (a === nu ? { ...a, text } : a))); }}
          className="flex-1 min-h-0 min-w-0 px-5 py-4 text-sm leading-6 text-slate-900 bg-transparent resize-none focus:outline-none" />
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3 border-t border-slate-200">
        {versioner.length > 1 && (
          <select value="" onChange={(e) => taFram(Number(e.target.value))} aria-label="Ta fram en tidigare version"
            className="border border-slate-300 rounded-lg px-2 py-1.5 text-sm text-slate-700 bg-white">
            <option value="" disabled>Tidigare versioner</option>
            {versioner.map((v, i) => (
              <option key={v.version ?? 'ursprunglig'} value={i}>{v.at ? TID.format(new Date(v.at)) : 'Den ursprungliga'}{i === 0 ? ' (gäller nu)' : ''}</option>
            ))}
          </select>
        )}
        {fel ? <p className="text-sm text-red-600 flex-1 min-w-48">{fel}</p>
          : sparad ? <p role="status" className="text-sm text-emerald-700">Sparat. Gäller från nästa körning.</p> : null}
        <button type="button" onClick={spara} disabled={!osparat || sparar}
          className="ml-auto bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-3 py-1.5 rounded-lg disabled:opacity-40">{sparar ? 'Sparar…' : 'Spara'}</button>
      </div>
    </div>
  );
}
