'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KontoData, LeverantorData, Post, RegelData, Slag } from '@/lib/regelverk';

/**
 * Rutan där en regel, ett konto eller en leverantör ändras. Öppnas på sidan
 * Regelverk och från beslutsloggen i Flöde. Det som sparas gäller alla kunder
 * från nästa körning (@/lib/regelverk).
 */

/** Skickas till fönstret när något ändrats från knapparna i Flöde (regelverket, kundens svar), så att det öppna flödet laddas om. */
export const LADDA_OM_FLODE = 'admin:ladda-om-flode';
/** Frågan innan osparad text kastas. */
export const slangOsparat = () => window.confirm('Du har inte sparat. Stäng ändå?');

const FALT = 'mt-1 w-full border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900 bg-white focus:outline-none focus:border-blue-500';

export const SLAGNAMN: Record<Slag, { en: string; ny: string }> = {
  regel: { en: 'Regel', ny: 'Ny regel' },
  konto: { en: 'Konto', ny: 'Nytt konto' },
  leverantor: { en: 'Leverantör', ny: 'Ny leverantör' },
};

const TOM: Record<Slag, Record<string, string>> = {
  regel: { kategori: '', villkor: '', regel: '', typ: '' },
  konto: { namn: '', beskrivning: '', falt: '', ne: '', ps: '' },
  leverantor: { namn: '', nummer: '', land: '', instruktion: '', regler: '' },
};

const tillFalt = (p: Post): Record<string, string> =>
  Object.fromEntries(Object.entries(p.data).map(([k, v]) => [k, Array.isArray(v) ? v.join(', ') : String(v ?? '')]));

/** Vad posten heter i listor och i historiken. */
export function postnamn(slag: Slag, nyckel: string, data: RegelData | KontoData | LeverantorData | null): string {
  if (slag === 'leverantor') return (data as LeverantorData | null)?.namn ?? 'Leverantör';
  if (slag === 'konto') return `${nyckel} ${(data as KontoData | null)?.namn ?? ''}`.trim();
  return `${nyckel} ${(data as RegelData | null)?.kategori ?? ''}`.trim();
}

/** Hela regelverket från servern. */
export function useRegelverk() {
  const [poster, setPoster] = useState<Post[] | null>(null);
  const [fel, setFel] = useState('');
  const ladda = useCallback(async () => {
    try {
      const d = await (await fetch('/api/admin/regelverk')).json();
      if (d.error) throw new Error(d.error);
      setPoster(d.poster);
      setFel('');
    } catch (err) {
      setFel(err instanceof Error ? err.message : String(err));
    }
  }, []);
  useEffect(() => { ladda(); }, [ladda]);
  return { poster, fel, ladda };
}

export function RegelverkRuta({ slag, nyckel, onStang, onSparad, onKorOm, inbaddad }: {
  slag: Slag;
  /** Regel-ID, kontonumret eller leverantörens id. Null lägger till en ny. */
  nyckel: string | null;
  onStang: () => void;
  onSparad: () => void;
  /** Från Flöde: kör om filen, så att det syns direkt om ändringen hjälpte. */
  onKorOm?: () => Promise<void>;
  /** Ligger i en annan ruta (knapparna i Flöde): utan egen bakgrund, med Tillbaka i stället för kryss. */
  inbaddad?: { tillbaka: string; onOsparat: (osparat: boolean) => void };
}) {
  const { poster, fel: laddfel } = useRegelverk();
  const post = useMemo(() => (nyckel ? poster?.find((p) => p.slag === slag && p.nyckel === nyckel) ?? null : null), [poster, slag, nyckel]);
  const [falt, setFalt] = useState<Record<string, string> | null>(nyckel ? null : TOM[slag]);
  const [konto, setKonto] = useState('');
  const [arbetar, setArbetar] = useState<'' | 'sparar' | 'raderar' | 'kor'>('');
  const [fel, setFel] = useState('');
  const [sparad, setSparad] = useState(false);
  const [fraga, setFraga] = useState(false);

  useEffect(() => { if (post) setFalt((f) => f ?? tillFalt(post)); }, [post]);

  const andrad = !!falt && JSON.stringify(falt) !== JSON.stringify(post ? tillFalt(post) : TOM[slag]);
  // En ruta med osparad text stängs bara med knappen
  const stangUtanfor = useCallback(() => { if (!andrad || sparad) onStang(); }, [andrad, sparad, onStang]);
  const arInbaddad = !!inbaddad;
  useEffect(() => {
    if (arInbaddad) return;
    const t = (e: KeyboardEvent) => { if (e.key === 'Escape') stangUtanfor(); };
    window.addEventListener('keydown', t);
    return () => window.removeEventListener('keydown', t);
  }, [arInbaddad, stangUtanfor]);
  const onOsparat = inbaddad?.onOsparat;
  const osparat = andrad && !sparad;
  useEffect(() => {
    onOsparat?.(osparat);
    return () => onOsparat?.(false);
  }, [onOsparat, osparat]);
  const ram = useRef<HTMLDivElement>(null);
  useEffect(() => { if (arInbaddad && nyckel) ram.current?.focus(); }, [arInbaddad, nyckel]);
  const tillbaka = () => { if (!osparat || slangOsparat()) onStang(); };

  /** Andra regler, konton och leverantörer vars text nämner den här. */
  const namnsI = useMemo(() => (!nyckel || slag === 'leverantor' ? [] : (poster ?? [])
    .filter((p) => !(p.slag === slag && p.nyckel === nyckel) && new RegExp(`(^|\\D)${nyckel}(\\D|$)`).test(Object.values(p.data).flat().join(' ')))
    .map((p) => (p.slag === 'leverantor' ? p.data.namn : p.nyckel))), [poster, slag, nyckel]);
  const kategorier = useMemo(() => [...new Set((poster ?? []).flatMap((p) => (p.slag === 'regel' ? [p.data.kategori] : [])))].sort((a, b) => a.localeCompare(b, 'sv')), [poster]);

  const satt = (namn: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const v = e.target.value;
    setFalt((f) => ({ ...f!, [namn]: v }));
  };

  async function anropa(metod: 'PUT' | 'DELETE', body: object) {
    const res = await fetch('/api/admin/regelverk', { method: metod, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || 'Det gick inte att spara');
  }
  async function gor(vad: 'sparar' | 'raderar' | 'kor', jobb: () => Promise<void>) {
    setArbetar(vad);
    setFel('');
    try { await jobb(); } catch (err) { setFel(err instanceof Error ? err.message : String(err)); } finally { setArbetar(''); }
  }
  const spara = () => gor('sparar', async () => {
    await anropa('PUT', { slag, nyckel: nyckel ?? konto.trim(), data: falt, andradAt: post?.andradAt ?? null });
    onSparad();
    if (onKorOm) setSparad(true); else onStang();
  });
  const taBort = () => gor('raderar', async () => {
    await anropa('DELETE', { slag, nyckel });
    onSparad();
    onStang();
  });
  const korOm = () => gor('kor', async () => { await onKorOm!(); onStang(); });

  const rubrik = !nyckel ? SLAGNAMN[slag].ny : `${SLAGNAMN[slag].en} ${post ? postnamn(slag, nyckel, post.data) : slag === 'leverantor' ? '' : nyckel}`;
  const area = (namn: string, etikett: string, rader: number, hjalp?: string) => (
    <label className="block">
      <span className="text-sm font-medium text-slate-700">{etikett}</span>
      {hjalp && <span className="block text-xs text-slate-500">{hjalp}</span>}
      <textarea value={falt![namn]} onChange={satt(namn)} rows={Math.max(rader, Math.min(14, Math.ceil(falt![namn].length / 85) + falt![namn].split('\n').length))} className={FALT} />
    </label>
  );
  const inp = (namn: string, etikett: string, o: { lista?: string; plats?: string } = {}) => (
    <label className="block">
      <span className="text-sm font-medium text-slate-700">{etikett}</span>
      <input value={falt![namn]} onChange={satt(namn)} list={o.lista} placeholder={o.plats} className={FALT} />
    </label>
  );

  const innehall = (
    <>
        {inbaddad ? (
          <div className="px-5 pt-3 pb-1">
            <button type="button" onClick={tillbaka} className="text-sm text-blue-700 hover:underline">← {inbaddad.tillbaka}</button>
            <h3 className="mt-2 font-semibold text-slate-900">{rubrik}</h3>
          </div>
        ) : (
          <div className="flex items-baseline gap-3 px-5 py-4 border-b border-slate-200">
            <h2 className="font-semibold text-slate-900">{rubrik}</h2>
            <button onClick={onStang} className="ml-auto text-slate-400 hover:text-slate-700 text-xl leading-none" aria-label="Stäng">×</button>
          </div>
        )}

        {laddfel ? <p className="px-5 py-4 text-sm text-red-600">{laddfel}</p>
          : poster && nyckel && !post && !falt ? <p className="px-5 py-4 text-sm text-slate-600">Den finns inte längre i regelverket. Har den tagits bort kan den läggas tillbaka under Historik.</p>
          : !falt ? <p className="px-5 py-4 text-sm text-slate-500">Laddar…</p>
          : sparad ? (
            <div className="px-5 py-5 space-y-1 text-sm">
              <p className="text-slate-900 font-medium">Sparat. Ändringen gäller alla kunder från nästa körning.</p>
              <p className="text-slate-600">Kör om filen för att se om det blir rätt. Det som bokförts från filen ersätts, även det som ändrats för hand.</p>
            </div>
          ) : (
            <div className="px-5 py-4 space-y-4">
              {slag === 'regel' && (
                <>
                  {inp('kategori', 'Kategori', { lista: 'regelkategorier' })}
                  <datalist id="regelkategorier">{kategorier.map((k) => <option key={k} value={k} />)}</datalist>
                  {area('villkor', 'När gäller regeln?', 2)}
                  {area('regel', 'Vad ska AI:n göra?', 4)}
                </>
              )}
              {slag === 'konto' && (
                <>
                  {!nyckel && (
                    <label className="block w-32">
                      <span className="text-sm font-medium text-slate-700">Kontonummer</span>
                      <input value={konto} onChange={(e) => setKonto(e.target.value)} inputMode="numeric" maxLength={4} autoFocus className={FALT} />
                    </label>
                  )}
                  {inp('namn', 'Namn')}
                  {area('beskrivning', 'När ska kontot användas?', 3)}
                  {post?.last && <p className="text-xs text-slate-500">Systemet räknar betalning, moms eller momsruta på det här kontot. Texterna går att ändra, men kontot går inte att ta bort.</p>}
                  {!nyckel && <p className="text-xs text-slate-500">Momsruta och NE-rad följer kontonumret. Ska kontot ha omvänd moms eller en egen momsruta behöver det också läggas in i koden.</p>}
                </>
              )}
              {slag === 'leverantor' && (
                <>
                  {inp('namn', 'Namn')}
                  <div className="grid gap-4 sm:grid-cols-2">
                    {inp('nummer', 'Organisationsnummer eller VAT-nummer')}
                    {inp('land', 'Land')}
                  </div>
                  {area('instruktion', 'Hur ska fakturorna bokföras?', 5)}
                  {inp('regler', 'Regler det bygger på', { plats: 'LÖP-034, LÖP-073 (kan lämnas tomt)' })}
                </>
              )}
              {namnsI.length > 0 && <p className="text-xs text-slate-500">Nämns också i {namnsI.slice(0, 12).join(', ')}{namnsI.length > 12 ? ` och ${namnsI.length - 12} till` : ''}.</p>}
            </div>
          )}

        {fel && <p className="px-5 pb-3 text-sm text-red-600">{fel}</p>}
        {fraga ? (
          <div className="flex flex-wrap items-center gap-3 px-5 py-3 border-t border-slate-200">
            <span className="text-sm text-slate-700 flex-1">Ta bort {SLAGNAMN[slag].en.toLowerCase()}{slag === 'konto' ? 't' : 'n'} för alla kunder? Det går att ångra under Historik.</span>
            <button onClick={() => setFraga(false)} className="text-sm text-slate-600 px-2 py-1.5">Avbryt</button>
            <button onClick={taBort} disabled={!!arbetar} className="text-sm font-medium text-white bg-red-600 hover:bg-red-700 px-3 py-1.5 rounded-lg disabled:opacity-40">{arbetar === 'raderar' ? 'Tar bort…' : 'Ta bort'}</button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3 px-5 py-3 border-t border-slate-200">
            {post && !post.last && !sparad && <button onClick={() => setFraga(true)} className="text-sm text-slate-500 hover:text-red-700">Ta bort</button>}
            {!sparad && falt && <span className="text-xs text-slate-500">Gäller alla kunder från nästa körning</span>}
            <button onClick={onStang} className="ml-auto text-sm text-slate-600 px-2 py-1.5">{inbaddad ? 'Avbryt' : 'Stäng'}</button>
            {sparad ? (
              <button onClick={korOm} disabled={!!arbetar} className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-3 py-1.5 rounded-lg disabled:opacity-40">{arbetar === 'kor' ? 'Skickar…' : 'Kör om filen'}</button>
            ) : (
              <button onClick={spara} disabled={!!arbetar || !andrad || (!!nyckel && !post)} className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-3 py-1.5 rounded-lg disabled:opacity-40">{arbetar === 'sparar' ? 'Sparar…' : 'Spara'}</button>
            )}
          </div>
        )}
    </>
  );

  if (inbaddad) {
    return (
      <div ref={ram} tabIndex={-1} className="focus:outline-none" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); tillbaka(); } }}>
        {innehall}
      </div>
    );
  }
  return (
    <div role="dialog" aria-modal="true" aria-label={rubrik} className="fixed inset-0 z-50 bg-slate-900/40 flex items-start justify-center p-4 overflow-y-auto" onClick={stangUtanfor}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl my-8" onClick={(e) => e.stopPropagation()}>{innehall}</div>
    </div>
  );
}
