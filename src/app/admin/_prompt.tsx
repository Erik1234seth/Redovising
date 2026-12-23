'use client';

import { useEffect, useMemo, useState } from 'react';

/**
 * Ändra prompt: AI-medarbetarens instruktioner, öppnade från ett utkast i
 * inkorgen. Instruktionerna är långa, så de visas ett avsnitt i taget
 * (rubrikerna som börjar med ##). Ändringen gäller alla svar från nästa
 * gång AI:n skriver.
 */

type Del = 'instruktioner' | 'fakta' | 'lankar';
interface PromptText { del: Del; text: string; version: number | null }
interface Avsnitt { del: Del; titel: string; text: string }

/** Avsnittet som styr hur ett utkast skrivs. Det öppnas först. */
const FORSTA = 'Mejl och sms till kunder';

function delaUpp(delar: PromptText[]): Avsnitt[] {
  return delar.flatMap((d): Avsnitt[] => {
    if (d.del === 'fakta') return [{ del: d.del, titel: 'Fakta om tjänsten', text: d.text }];
    if (d.del === 'lankar') return [{ del: d.del, titel: 'Länkar', text: d.text }];
    return d.text.split(/\n(?=## )/).map((t) => ({
      del: d.del, titel: t.match(/^## (.+)/)?.[1].trim() ?? 'Vem AI:n är', text: t.trim(),
    }));
  });
}

export function AndraPrompt({ onStang, onSkrivOm }: { onStang: () => void; onSkrivOm: () => void }) {
  const [delar, setDelar] = useState<PromptText[] | null>(null);
  const [tillfallig, setTillfallig] = useState<string | null>(null);
  const [avsnitt, setAvsnitt] = useState<Avsnitt[]>([]);
  const [vald, setVald] = useState(0);
  const [sparar, setSparar] = useState(false);
  const [fel, setFel] = useState('');

  useEffect(() => {
    fetch('/api/admin/agent/prompt').then(async (r) => {
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Kunde inte hämta prompten');
      const a = delaUpp(d.delar);
      setDelar(d.delar); setTillfallig(d.tillfallig); setAvsnitt(a);
      setVald(Math.max(0, a.findIndex((x) => x.titel === FORSTA)));
    }).catch((e) => setFel(e instanceof Error ? e.message : 'Kunde inte hämta prompten'));
  }, []);

  const original = useMemo(() => (delar ? delaUpp(delar) : []), [delar]);
  const andrat = avsnitt.some((a, i) => a.text !== original[i]?.text);
  const nu = avsnitt[vald];

  const stang = () => {
    if (sparar || (andrat && !window.confirm('Stäng utan att spara ändringen?'))) return;
    onStang();
  };

  const spara = async (skrivOm: boolean) => {
    setSparar(true); setFel('');
    try {
      for (const d of delar ?? []) {
        if (!avsnitt.some((a, i) => a.del === d.del && a.text !== original[i].text)) continue;
        const text = avsnitt.filter((a) => a.del === d.del).map((a) => a.text.trim()).filter(Boolean).join('\n\n');
        const res = await fetch('/api/admin/agent/prompt', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ del: d.del, text, version: d.version }),
        });
        const svar = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(svar.error || 'Det gick inte att spara');
      }
      onStang();
      if (skrivOm) onSkrivOm();
    } catch (e) {
      setFel(e instanceof Error ? e.message : 'Det gick inte att spara');
      setSparar(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Ändra prompt" className="fixed inset-0 z-[70] bg-slate-900/40 flex items-center justify-center p-3 sm:p-6"
      onClick={stang}
      // Inkorgens kortkommandon (c, j, k, u) ska inte gå igenom
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') stang(); }}>
      <div tabIndex={-1} onClick={(e) => e.stopPropagation()} className="bg-white rounded-2xl shadow-xl w-full max-w-5xl h-full max-h-[820px] flex flex-col focus:outline-none">
        <div className="flex items-start gap-3 px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="font-semibold text-slate-900">Ändra prompt</h2>
            <p className="text-xs text-slate-500 mt-0.5">Gäller alla svar som AI:n skriver från och med nu. Gäller det bara en kund, skriv en anteckning i stället.</p>
          </div>
          <button type="button" onClick={stang} className="ml-auto text-slate-400 hover:text-slate-700 text-xl leading-none" aria-label="Stäng">×</button>
        </div>

        {!nu ? <p className="flex-1 px-5 py-4 text-sm text-slate-500">{fel ? '' : 'Laddar…'}</p> : (
          <div className="flex-1 min-h-0 flex flex-col md:flex-row">
            <select value={vald} onChange={(e) => setVald(Number(e.target.value))} aria-label="Avsnitt"
              className="md:hidden m-3 mb-0 h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-900">
              {avsnitt.map((a, i) => <option key={i} value={i}>{a.titel}</option>)}
            </select>
            <nav className="hidden md:block w-60 shrink-0 overflow-y-auto border-r border-slate-100 p-2">
              {avsnitt.map((a, i) => (
                <button key={i} type="button" onClick={() => setVald(i)}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm transition ${i === vald ? 'bg-sky-100 text-sky-950 font-semibold' : 'text-slate-700 hover:bg-slate-100'}`}>
                  {a.titel}{a.text !== original[i].text && <span className="ml-1.5 text-amber-600" title="Ändrat, inte sparat">•</span>}
                </button>
              ))}
            </nav>
            <div className="flex-1 min-h-0 min-w-0 flex flex-col">
              <textarea key={vald} autoFocus value={nu.text} spellCheck={false} aria-label={nu.titel}
                onChange={(e) => setAvsnitt((l) => l.map((a, i) => (i === vald ? { ...a, text: e.target.value } : a)))}
                className="flex-1 min-h-0 w-full px-5 py-4 text-[14px] leading-6 text-slate-900 bg-transparent resize-none focus:outline-none" />
              {nu.del === 'fakta' && tillfallig && (
                <p className="shrink-0 max-h-32 overflow-y-auto px-5 py-3 border-t border-slate-100 text-xs text-slate-500">
                  Läggs till automatiskt till och med april: {tillfallig}
                </p>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 px-5 py-3 border-t border-slate-200">
          {fel && <p className="text-xs text-red-600 mr-auto">{fel}</p>}
          <button type="button" onClick={() => spara(false)} disabled={!andrat || sparar}
            className="ml-auto h-9 px-4 rounded-full text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40">Spara</button>
          <button type="button" onClick={() => spara(true)} disabled={!andrat || sparar}
            className="h-9 px-5 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold disabled:opacity-40">
            {sparar ? 'Sparar…' : 'Spara och skriv om utkastet'}
          </button>
        </div>
      </div>
    </div>
  );
}
