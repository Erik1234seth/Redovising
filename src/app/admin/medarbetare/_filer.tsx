'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { Filkund, Kundfil } from '@/lib/agent/kundfiler';
import { avkodaText, lasKalkylblad } from '@/lib/underlag/kalkylblad';
import { filadress } from '../_derek-text';
import { useNummersok } from '../_nummersok';
import { Ikon, IKON } from './_ikon';

/**
 * Kundernas filer i chatten: Kundfilsvaljare (under plusknappen) och Filvisare,
 * som visar en fil bredvid samtalet eller listan.
 */

const DAG = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'short', year: 'numeric' });
const andelse = (namn: string) => namn.match(/\.([a-z0-9]{1,5})$/i)?.[1]?.toLowerCase() ?? '';

type Visning = 'bild' | 'pdf' | 'tabell' | 'text' | 'annan';
function visning(f: Kundfil): Visning {
  const a = andelse(f.fil_namn);
  const mime = f.mime ?? '';
  if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(a) || /^image\/(jpeg|png|gif|webp)$/.test(mime)) return 'bild';
  if (a === 'pdf' || mime === 'application/pdf') return 'pdf';
  if (['xlsx', 'xls', 'ods', 'csv', 'tsv'].includes(a)) return 'tabell';
  if (['txt', 'md', 'json'].includes(a) || mime.startsWith('text/')) return 'text';
  return 'annan';
}

const Snurra = () => <span className="w-5 h-5 rounded-full border-2 border-slate-300 border-t-slate-600 animate-spin" />;

async function hamta<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || 'Kunde inte hämta filerna');
  return d as T;
}

// ---------- Förhandsvisningen ----------

const MAX_RADER = 300;
interface Blad { namn: string; rader: string[][]; fler: number }

/** Kalkylblad och textfiler, som webbläsaren inte kan visa själv. */
function Innehall({ fil, tabell }: { fil: Kundfil; tabell: boolean }) {
  const [blad, setBlad] = useState<Blad[] | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [vald, setVald] = useState(0);
  const [fel, setFel] = useState(false);

  useEffect(() => {
    const av = new AbortController();
    (async () => {
      const res = await fetch(filadress(fil.id), { signal: av.signal });
      if (!res.ok) throw new Error('Filen gick inte att hämta');
      const data = new Uint8Array(await res.arrayBuffer());
      if (!tabell) { setText(avkodaText(data)); return; }
      const XLSX = await import('xlsx');
      const bok = ['csv', 'tsv'].includes(andelse(fil.fil_namn))
        ? XLSX.read(avkodaText(data), { type: 'string', raw: true })
        : await lasKalkylblad(XLSX, data);
      const alla = bok.SheetNames.map((namn) => {
        const rader = XLSX.utils.sheet_to_json<string[]>(bok.Sheets[namn], { header: 1, raw: false, defval: '', blankrows: false });
        return { namn, rader: rader.slice(0, MAX_RADER), fler: Math.max(0, rader.length - MAX_RADER) };
      });
      if (!av.signal.aborted) setBlad(alla);
    })().catch(() => { if (!av.signal.aborted) setFel(true); });
    return () => av.abort();
  }, [fil.id, fil.fil_namn, tabell]);

  if (fel) return <Utan fil={fil} text="Filen gick inte att visa här." />;
  if (text != null) return <pre className="h-full overflow-auto bg-white p-5 text-[13px] leading-6 text-slate-700 whitespace-pre-wrap break-words mb-rulla">{text}</pre>;
  if (!blad) return <div className="h-full flex items-center justify-center"><Snurra /></div>;
  const b = blad[vald];
  return (
    <div className="h-full flex flex-col bg-white">
      {blad.length > 1 && (
        <div className="shrink-0 flex gap-1 overflow-x-auto px-3 py-2 border-b border-slate-100 mb-rulla">
          {blad.map((x, i) => (
            <button key={x.namn} onClick={() => setVald(i)}
              className={`shrink-0 px-2.5 py-1 rounded-lg text-[13px] transition ${i === vald ? 'bg-slate-100 text-slate-900' : 'text-slate-500 hover:text-slate-800'}`}>{x.namn}</button>
          ))}
        </div>
      )}
      <div className="flex-1 min-h-0 overflow-auto mb-rulla">
        <table className="text-[12.5px] text-slate-700 tabular-nums">
          <tbody>
            {b?.rader.map((r, i) => (
              <tr key={i} className="border-b border-slate-100">
                {r.map((c, j) => <td key={j} className="px-3 py-1.5 whitespace-nowrap">{c}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        {!b?.rader.length && <p className="p-5 text-sm text-slate-500">Bladet är tomt.</p>}
        {!!b?.fler && <p className="px-3 py-3 text-[13px] text-slate-500">{b.fler} rader till. Öppna filen för att se alla.</p>}
      </div>
    </div>
  );
}

function Utan({ fil, text }: { fil: Kundfil; text: string }) {
  return (
    <div className="h-full flex flex-col items-center justify-center gap-3 px-6 text-center">
      <p className="text-sm text-slate-500">{text}</p>
      <a href={filadress(fil.id)} target="_blank" rel="noreferrer" className="px-4 py-2 rounded-full bg-white border border-slate-200 text-sm font-medium text-slate-800 hover:bg-slate-50">Öppna filen</a>
    </div>
  );
}

/** En kunds fil: vad den är överst, och själva filen under. */
export function Filvisare({ id, onStang }: { id: string; onStang: () => void }) {
  const [fil, setFil] = useState<Kundfil | null>(null);
  const [fel, setFel] = useState('');
  const [bildfel, setBildfel] = useState(false);

  useEffect(() => {
    const av = new AbortController();
    setFil(null); setFel(''); setBildfel(false);
    hamta<{ fil: Kundfil }>(`/api/admin/agent/kundfiler?id=${encodeURIComponent(id)}`, av.signal)
      .then((d) => setFil(d.fil))
      .catch((e: Error) => { if (!av.signal.aborted) setFel(e.message); });
    return () => av.abort();
  }, [id]);

  const v = fil && visning(fil);
  const knapp = 'shrink-0 p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition';
  return (
    <div className="h-full flex flex-col bg-slate-50">
      <div className="h-14 shrink-0 flex items-center gap-1 pl-4 pr-2 bg-white border-b border-slate-200/70">
        <div className="flex-1 min-w-0">
          <p className="text-[14px] font-medium text-slate-900 truncate" title={fil?.fil_namn}>{fil?.namn ?? (fel ? 'Filen' : '')}</p>
          {fil && (
            <p className="text-[12px] text-slate-500 truncate">
              {fil.kund && (fil.kund_email
                ? <Link href={`/admin/person/${encodeURIComponent(fil.kund_email)}`} target="_blank" className="hover:text-slate-800 hover:underline">{fil.kund}</Link>
                : fil.kund)}
              {fil.kund && ' · '}inkom {DAG.format(new Date(fil.inkom))}{fil.ovrigt && ' · övrig fil'}
            </p>
          )}
        </div>
        {fil && (
          <a href={filadress(fil.id)} target="_blank" rel="noreferrer" title="Öppna i ny flik" aria-label="Öppna i ny flik" className={knapp}>
            <Ikon d={IKON.nyflik} className="w-[18px] h-[18px]" />
          </a>
        )}
        <button onClick={onStang} title="Stäng" aria-label="Stäng filen" className={knapp}>
          <Ikon d={IKON.kryss} className="w-[18px] h-[18px]" />
        </button>
      </div>
      <div className="flex-1 min-h-0">
        {fel ? <p className="p-6 text-sm text-slate-500">{fel}</p>
          : !fil ? <div className="h-full flex items-center justify-center"><Snurra /></div>
          : v === 'pdf' ? (
            <div className="relative h-full">
              <div className="absolute inset-0 flex items-center justify-center"><Snurra /></div>
              <iframe key={fil.id} src={`${filadress(fil.id)}#toolbar=0&navpanes=0&view=FitH`} title={fil.namn} className="relative w-full h-full border-0" />
            </div>
          )
          : v === 'bild' && !bildfel ? (
            <div className="h-full overflow-auto p-4 flex mb-rulla">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img key={fil.id} src={filadress(fil.id)} alt={fil.namn} onError={() => setBildfel(true)} className="m-auto max-w-full rounded-md bg-white shadow-sm" />
            </div>
          )
          : v === 'tabell' || v === 'text' ? <Innehall key={fil.id} fil={fil} tabell={v === 'tabell'} />
          : <Utan fil={fil} text="Den här filtypen går inte att förhandsvisa." />}
      </div>
    </div>
  );
}

// ---------- Välj från kund ----------

/**
 * Sök bland kunderna och deras filer och välj en eller flera. Överst i listan
 * kommer kunderna som matchar; väljer man en visas bara den kundens filer.
 */
export function Kundfilsvaljare({ plats, redan, kund, onKund, onVal, onStang }: {
  /** Så många filer ryms i meddelandet. */
  plats: number;
  /** Underlag som redan är bifogade. */
  redan: string[];
  /** Kunden som är vald. Minns mellan gångerna i samma chatt. */
  kund: Filkund | null;
  onKund: (k: Filkund | null) => void;
  onVal: (filer: Kundfil[]) => void;
  onStang: () => void;
}) {
  const [kunder, setKunder] = useState<Filkund[]>([]);
  const [filer, setFiler] = useState<Kundfil[] | null>(null);
  const [sok, setSok] = useState('');
  const [valda, setValda] = useState<Kundfil[]>([]);
  const [visad, setVisad] = useState<string | null>(null);
  const [fel, setFel] = useState('');
  const falt = useRef<HTMLInputElement>(null);

  const q = sok.trim().toLowerCase();
  const { nr, traffar, status } = useNummersok(kund ? '' : q);
  /** Kundens filer hämtas en gång och filtreras här; bland alla kunder söker servern. */
  const fraga = kund ? `kund=${kund.id}` : nr ? null : q ? `sok=${encodeURIComponent(q)}` : '';
  useEffect(() => {
    if (fraga === null) return;
    const av = new AbortController();
    setFiler(null); setFel('');
    const timer = setTimeout(() => {
      hamta<{ filer: Kundfil[] }>(`/api/admin/agent/kundfiler${fraga ? `?${fraga}` : ''}`, av.signal)
        .then((d) => setFiler(d.filer))
        .catch((e: Error) => { if (!av.signal.aborted) setFel(e.message); });
    }, fraga.startsWith('sok=') ? 220 : 0);
    return () => { clearTimeout(timer); av.abort(); };
  }, [fraga]);
  useEffect(() => {
    hamta<{ kunder: Filkund[] }>('/api/admin/agent/kundfiler').then((d) => setKunder(d.kunder)).catch(() => {});
  }, []);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (visad) setVisad(null); else onStang(); } };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [visad, onStang]);

  const kundtraffar = useMemo(() => (kund || !q ? [] : kunder.filter((k) =>
    traffar.some((t) => t.id === k.id) || `${k.namn} ${k.email ?? ''}`.toLowerCase().includes(q)).slice(0, 5)), [kund, q, kunder, traffar]);
  const lista = useMemo(() => (kund && q ? filer?.filter((f) => `${f.namn} ${f.fil_namn}`.toLowerCase().includes(q)) : filer) ?? null, [filer, kund, q]);

  const byt = (k: Filkund | null) => { onKund(k); setSok(''); falt.current?.focus(); };
  const vaxla = (f: Kundfil) => setValda((v) => v.some((x) => x.id === f.id) ? v.filter((x) => x.id !== f.id) : v.length < plats ? [...v, f] : v);
  const rubrik = 'px-3 pt-3 pb-1 text-xs font-medium text-slate-500';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center sm:p-6 bg-slate-900/25 mb-tona" onMouseDown={(e) => { if (e.target === e.currentTarget) onStang(); }}>
      <div role="dialog" aria-modal="true" aria-label="Välj filer från kunder"
        className={`relative w-full h-full sm:h-[min(720px,100%)] flex bg-white sm:rounded-3xl overflow-hidden shadow-2xl transition-[max-width] duration-200 ${visad ? 'sm:max-w-[1120px]' : 'sm:max-w-[600px]'}`}>
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="shrink-0 flex items-center gap-2 pl-5 pr-3 pt-4 pb-3">
            <h2 className="flex-1 text-[16px] font-semibold text-slate-900">Välj filer från kunder</h2>
            <button onClick={onStang} aria-label="Stäng" className="p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition">
              <Ikon d={IKON.kryss} className="w-[18px] h-[18px]" />
            </button>
          </div>
          <div className="shrink-0 mx-5 mb-2 flex items-center gap-2 rounded-xl bg-slate-100 pl-3 pr-2 min-h-11">
            <Ikon d={IKON.sok} className="w-[18px] h-[18px] shrink-0 text-slate-500" />
            {kund && (
              <span className="shrink-0 max-w-[50%] flex items-center gap-1 rounded-lg bg-white border border-slate-200 pl-2.5 pr-1 py-1 text-[13px] text-slate-800">
                <span className="truncate">{kund.namn}</span>
                <button onClick={() => byt(null)} aria-label="Visa alla kunder" title="Visa alla kunder" className="p-0.5 rounded text-slate-500 hover:text-slate-800">
                  <Ikon d={IKON.kryss} className="w-3.5 h-3.5" bredd={2.2} />
                </button>
              </span>
            )}
            <input ref={falt} value={sok} onChange={(e) => setSok(e.target.value)} autoFocus aria-label="Sök"
              onKeyDown={(e) => {
                if (e.key === 'Backspace' && !sok && kund) byt(null);
                if (e.key === 'Enter' && kundtraffar[0] && (!nr || (!status && kundtraffar.length === 1))) byt(kundtraffar[0]);
              }}
              placeholder={kund ? 'Sök bland filerna' : 'Sök kund, person- eller org.nr eller fil'} autoComplete="off"
              className="flex-1 min-w-0 bg-transparent py-2 text-[15px] text-slate-900 placeholder:text-slate-500 focus:outline-none" />
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-3 mb-rulla">
            {!!kundtraffar.length && (
              <>
                <p className={rubrik}>Kunder</p>
                {kundtraffar.map((k) => (
                  <button key={k.id} onClick={() => byt(k)} className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left hover:bg-slate-50 transition">
                    <span className="w-9 h-9 shrink-0 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center"><Ikon d={IKON.person} className="w-[18px] h-[18px]" /></span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-[14px] text-slate-900 truncate">{k.namn}</span>
                      <span className="block text-[12.5px] text-slate-500 truncate">{k.email}</span>
                    </span>
                    <Ikon d={IKON.chevron} className="w-4 h-4 text-slate-400" bredd={2} />
                  </button>
                ))}
              </>
            )}
            {nr ? <p role="status" className={rubrik}>{status || (kundtraffar.length ? 'Välj kund för att visa filer.' : 'Ingen kund med det numret.')}</p>
              : <p className={rubrik}>{kund || q ? 'Filer' : 'Senast inkomna'}</p>}
            {!nr && fel && <p className="px-3 py-2 text-sm text-slate-600">{fel}</p>}
            {!nr && !lista && !fel && [0, 1, 2, 3, 4].map((i) => <div key={i} className="mx-3 my-2.5 h-9 rounded-lg bg-slate-100 animate-pulse" />)}
            {!nr && lista && !lista.length && <p className="px-3 py-2 text-sm text-slate-500">{q ? 'Ingen fil matchar sökningen.' : 'Kunden har inga filer än.'}</p>}
            {!nr && lista?.map((f) => {
              const finns = redan.includes(f.id);
              const vald = finns || valda.some((x) => x.id === f.id);
              const av = finns || !f.lasbar || (!vald && valda.length >= plats);
              const typ = andelse(f.fil_namn).toUpperCase();
              return (
                <div key={f.id} className={`flex items-center rounded-xl transition ${visad === f.id ? 'bg-slate-100' : 'hover:bg-slate-50'}`}>
                  <button role="checkbox" aria-checked={vald} disabled={av} onClick={() => vaxla(f)} title={f.fil_namn}
                    className="flex-1 min-w-0 flex items-center gap-3 pl-3 py-2 text-left disabled:cursor-default">
                    <span className={`w-5 h-5 shrink-0 rounded-md border flex items-center justify-center transition ${vald ? 'bg-slate-900 border-slate-900 text-white' : 'border-slate-300 bg-white'} ${av ? 'opacity-40' : ''}`}>
                      {vald && <Ikon d={IKON.bock} className="w-3.5 h-3.5" bredd={3} />}
                    </span>
                    <Ikon d={visning(f) === 'bild' ? IKON.bild : IKON.dokument} className={`w-5 h-5 shrink-0 text-slate-400 ${f.lasbar ? '' : 'opacity-50'}`} bredd={1.6} />
                    <span className="flex-1 min-w-0">
                      <span className={`block text-[14px] truncate ${f.lasbar ? 'text-slate-900' : 'text-slate-500'}`}>{f.namn}</span>
                      <span className="block text-[12.5px] text-slate-500 truncate">
                        {[!kund && f.kund, `inkom ${DAG.format(new Date(f.inkom))}`, f.ovrigt && 'övrig fil', finns && 'redan bifogad', !f.lasbar && `Derek kan inte läsa ${typ || 'filtypen'}`].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </button>
                  <button onClick={() => setVisad(visad === f.id ? null : f.id)} aria-label={`Förhandsvisa ${f.namn}`} title="Förhandsvisa"
                    className="shrink-0 p-2.5 mr-1 rounded-lg text-slate-400 hover:text-slate-800 transition">
                    <Ikon d={IKON.oga} className="w-[18px] h-[18px]" />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="shrink-0 flex items-center gap-3 px-5 py-3 border-t border-slate-100">
            <span className="flex-1 text-[13px] text-slate-500">
              {valda.length >= plats ? `Fler än så ryms inte i meddelandet (${plats} ${plats === 1 ? 'fil' : 'filer'})` : valda.length ? `${valda.length} ${valda.length === 1 ? 'fil vald' : 'filer valda'}` : ''}
            </span>
            <button onClick={() => onVal(valda)} disabled={!valda.length}
              className="px-5 py-2 rounded-full bg-slate-900 text-white text-sm font-medium hover:bg-slate-700 disabled:bg-slate-200 disabled:text-slate-500 transition">
              Lägg till
            </button>
          </div>
        </div>
        {visad && (
          <div className="absolute inset-0 md:static md:w-[52%] md:shrink-0 md:border-l border-slate-200">
            <Filvisare id={visad} onStang={() => setVisad(null)} />
          </div>
        )}
      </div>
    </div>
  );
}
