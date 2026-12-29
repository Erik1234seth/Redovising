'use client';

import { useEffect, useRef, useState } from 'react';
import { BRAND } from '@/components/Logo';
import { Filval, Frageram, Lugnknapp, Slut, Valknapp, falt as ruta, primar } from '@/components/Fragedelar';
import { provaSvar, radsumma, svarKort, svaretsFalt, type BesvaradFraga, type Bokslutssvar, type Falt, type Rad, type Val, type Varde } from '@/lib/bokslut/typer';

/**
 * Kundens frågor inför bokslutet: en i taget, och följdfälten syns bara för
 * den som svarar ja. Används av sidan själv (app/fragor/bokslut) och av byråns
 * förhandsvisning, som skickar in handlingar som inte sparar något.
 */

export interface Bokslutshandlingar {
  sparaSvar: (id: string, svar: Bokslutssvar) => Promise<unknown>;
  /** Laddar upp en fil och svarar med dess id. */
  laddaUpp: (frageId: string, faltId: string, fil: File) => Promise<string>;
}

const ACCEPT = 'image/*,application/pdf,.xlsx,.xls,.csv,.se,.si,.sie';
const kr = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 2 });
const etikettStil = 'block text-[16px] font-semibold text-slate-900';

type Utkast = Record<string, Varde>;
type Cell = Record<string, string | number>;

// Det kunden skrivit men inte sparat än ligger kvar i webbläsaren, så att en lång lagerlista inte försvinner
const las = (nyckel: string | null): Utkast | null => {
  try { return nyckel ? JSON.parse(localStorage.getItem(nyckel) ?? 'null') : null; } catch { return null; }
};
const skriv = (nyckel: string | null, u: Utkast | null) => {
  try { if (nyckel) { if (u) localStorage.setItem(nyckel, JSON.stringify(u)); else localStorage.removeItem(nyckel); } } catch { /* privat läge */ }
};

function Rader({ falt, rader, onChange }: { falt: Falt; rader: Cell[]; onChange: (r: Cell[]) => void }) {
  const kolumner = falt.kolumner ?? [];
  const summa = radsumma(falt, rader as Rad[]);
  const andra = (i: number, id: string, v: string) => onChange(rader.map((r, x) => (x === i ? { ...r, [id]: v } : r)));
  return (
    <div className="space-y-2.5">
      {rader.map((r, i) => (
        <fieldset key={i} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <legend className="sr-only">Rad {i + 1}</legend>
          <div className={`grid grid-cols-2 gap-2.5 ${kolumner.length === 3 ? 'sm:grid-cols-4' : ''}`}>
            {kolumner.map((k, n) => (
              <label key={k.id} className={`min-w-0 text-[14px] text-slate-600 ${n === 0 ? 'col-span-2' : ''}`}>
                {k.etikett}{k.typ === 'belopp' ? ' (kr)' : ''}
                <input type={k.typ === 'datum' ? 'date' : 'text'} inputMode={k.typ === 'tal' || k.typ === 'belopp' ? 'decimal' : undefined} maxLength={200}
                  value={typeof r[k.id] === 'number' ? String(r[k.id]).replace('.', ',') : r[k.id] ?? ''} onChange={(e) => andra(i, k.id, e.target.value)}
                  className={`mt-1 h-12 w-full min-w-0 rounded-lg border border-slate-300 bg-white text-[16px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#2a72b5] ${k.typ === 'datum' ? 'px-2' : 'px-3'}`} />
              </label>
            ))}
          </div>
          {rader.length > 1 && <button type="button" onClick={() => onChange(rader.filter((_, x) => x !== i))} className="mt-1.5 py-1 text-[14px] text-slate-500 underline hover:text-slate-900">Ta bort raden</button>}
        </fieldset>
      ))}
      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={() => onChange([...rader, {}])} className="py-2 text-[15px] font-semibold" style={{ color: BRAND.blue }}>+ Lägg till en rad</button>
        {!!summa && <span className="text-[15px] text-slate-900 tabular-nums">Totalt <b>{kr.format(summa)} kr</b></span>}
      </div>
    </div>
  );
}

function Faltet({ falt: f, varde, onChange, nya, setNya }: { falt: Falt; varde: Varde | undefined; onChange: (v: Varde) => void; nya: File[]; setNya: (f: File[]) => void }) {
  const id = `falt-${f.id}`;
  if (f.typ === 'intyg') {
    return (
      <label className="flex items-start gap-3 rounded-xl border border-slate-300 bg-white p-4 text-[16px] text-slate-900">
        <input type="checkbox" checked={varde === true} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#2a72b5]" />
        {f.etikett}
      </label>
    );
  }
  const grupp = f.typ === 'val' || f.typ === 'rader' || f.typ === 'fil';
  const rubrik = <>{f.etikett}{f.valfri && <span className="ml-2 font-normal text-slate-500">Valfritt</span>}</>;
  const sant = Array.isArray(varde) ? varde.length : 0;
  return (
    <div role={grupp ? 'group' : undefined} aria-labelledby={grupp ? `${id}-e` : undefined}>
      {grupp ? <p id={`${id}-e`} className={etikettStil}>{rubrik}</p> : <label htmlFor={id} className={etikettStil}>{rubrik}</label>}
      {f.hjalp && <p className="mt-0.5 text-[15px] text-slate-600">{f.hjalp}</p>}
      <div className="mt-2">
        {f.typ === 'text' && <textarea id={id} rows={2} maxLength={4000} value={(varde as string) ?? ''} onChange={(e) => onChange(e.target.value)} className={ruta} />}
        {f.typ === 'datum' && <input id={id} type="date" value={(varde as string) ?? ''} onChange={(e) => onChange(e.target.value)} className={ruta} />}
        {(f.typ === 'tal' || f.typ === 'belopp') && (
          <div className="relative">
            <input id={id} type="text" inputMode="decimal" maxLength={15} value={typeof varde === 'number' ? String(varde).replace('.', ',') : (varde as string) ?? ''} onChange={(e) => onChange(e.target.value)} className={`${ruta} pr-20`} />
            <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-[16px] text-slate-500">{f.typ === 'belopp' ? 'kr' : f.enhet}</span>
          </div>
        )}
        {f.typ === 'val' && (
          <div className="flex flex-wrap gap-2">
            {f.alternativ!.map((a) => (
              <button key={a} type="button" aria-pressed={varde === a} onClick={() => onChange(a)}
                className={`rounded-xl border px-4 py-3 text-[16px] font-medium transition ${varde === a ? 'border-[#2a72b5] bg-[#ecf3fc] text-[#0a233d]' : 'border-slate-300 bg-white text-slate-900 hover:border-[#2a72b5]'}`}>{a}</button>
            ))}
          </div>
        )}
        {f.typ === 'rader' && <Rader falt={f} rader={sant ? (varde as unknown as Cell[]) : [{}]} onChange={(r) => onChange(r as Rad[])} />}
        {f.typ === 'fil' && (
          <>
            <Filval filer={nya} setFiler={setNya} accept={ACCEPT} />
            {sant > 0 && <p className="mt-2 text-sm text-slate-600">Du har redan skickat {sant === 1 ? 'en fil' : `${sant} filer`}. <button type="button" onClick={() => onChange([])} className="underline hover:text-slate-900">Ta bort</button></p>}
          </>
        )}
      </div>
    </div>
  );
}

function Fraga({ fraga, nyckel, onSparad, sparaSvar, laddaUpp }: { fraga: BesvaradFraga; nyckel: string | null; onSparad: (svar: Bokslutssvar) => void } & Bokslutshandlingar) {
  const s = fraga.svar;
  const harFalt = (v?: Val) => !!v?.falt?.length;
  const [oppen, setOppen] = useState<string | null>(() => (s?.eget !== undefined ? 'eget' : harFalt(fraga.val.find((v) => v.text === s?.val)) ? s!.val! : null));
  const [utkast, setUtkast] = useState<Utkast>(() => s?.falt ?? {});
  const [nya, setNya] = useState<Record<string, File[]>>({});
  const [eget, setEget] = useState(s?.eget ?? '');
  const [sparar, setSparar] = useState(false);
  const [tryckt, setTryckt] = useState<string | null>(null);
  const [fel, setFel] = useState('');
  // En fil laddas bara upp en gång, också när svaret får sparas om
  const uppladdade = useRef(new Map<File, string>());
  const rubrik = useRef<HTMLHeadingElement>(null);
  useEffect(() => { rubrik.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const sparat = s ? null : las(nyckel);
    if (sparat) setUtkast(sparat);
  }, [nyckel, s]);

  const andra = (id: string, v: Varde) => {
    const nytt = { ...utkast, [id]: v };
    setUtkast(nytt);
    skriv(nyckel, nytt);
    setFel('');
  };

  async function spara(namn: string, svar: Bokslutssvar) {
    setFel('');
    try {
      const val = fraga.val.find((v) => v.text === svar.val);
      const filfalt = (val?.falt ?? []).filter((f) => f.typ === 'fil');
      const kvar = (id: string) => (Array.isArray(utkast[id]) ? utkast[id] as string[] : []);
      // Prövas innan något laddas upp, med filernas namn i stället för deras id
      provaSvar(fraga, { ...svar, falt: { ...svar.falt, ...Object.fromEntries(filfalt.map((f) => [f.id, [...kvar(f.id), ...(nya[f.id] ?? []).map((x) => x.name)]])) } });
      setTryckt(namn);
      setSparar(true);
      const falt = { ...svar.falt };
      for (const f of filfalt) {
        const ids = kvar(f.id).slice();
        for (const fil of nya[f.id] ?? []) {
          const id = uppladdade.current.get(fil) ?? await laddaUpp(fraga.id, f.id, fil);
          uppladdade.current.set(fil, id);
          ids.push(id);
        }
        falt[f.id] = ids;
      }
      const provat = provaSvar(fraga, { ...svar, falt });
      await sparaSvar(fraga.id, provat);
      skriv(nyckel, null);
      onSparad(provat);
    } catch (err) {
      setFel(err instanceof Error && err.message ? err.message : 'Svaret gick inte att spara. Försök igen.');
      setSparar(false);
    }
  }

  const knapp = (namn: string, svar: Bokslutssvar) => (
    <button type="button" disabled={sparar} onClick={() => spara(namn, svar)} className={primar} style={{ backgroundColor: BRAND.navy }}>{sparar ? 'Sparar…' : 'Spara svaret'}</button>
  );
  const felrad = <p role="alert" className="text-[15px] font-medium text-red-700 empty:hidden">{fel}</p>;

  return (
    <div className="max-w-xl mx-auto space-y-5">
      <div>
        <h1 ref={rubrik} tabIndex={-1} className="text-[24px] sm:text-[28px] font-extrabold leading-tight tracking-[-0.02em] text-balance outline-none" style={{ color: BRAND.navy }}>{fraga.fraga}</h1>
        {fraga.forklaring && <p className="mt-2 text-[16px] leading-relaxed text-slate-600">{fraga.forklaring}</p>}
        {!!fraga.kanda?.length && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-white px-4 py-3 text-[15px]">
            <p className="font-semibold text-slate-900">De här har vi redan:</p>
            <ul className="mt-1 space-y-0.5 text-slate-700">{fraga.kanda.map((k, i) => <li key={i}>{k}</li>)}</ul>
          </div>
        )}
      </div>
      <div className="space-y-2.5">
        {fraga.val.map((v) => {
          const pa = sparar ? tryckt === v.text : oppen ? oppen === v.text : s?.val === v.text;
          return (
            <div key={v.text}>
              <Valknapp pa={pa} sparar={sparar} onClick={() => { setFel(''); if (harFalt(v)) setOppen(v.text); else { setOppen(null); spara(v.text, { val: v.text }); } }}>{v.text}</Valknapp>
              {harFalt(v) && oppen === v.text && (
                <div className="mt-2 mb-4 space-y-5 rounded-xl border border-slate-200 bg-white p-4">
                  {v.falt!.map((f) => <Faltet key={f.id} falt={f} varde={utkast[f.id]} onChange={(x) => andra(f.id, x)} nya={nya[f.id] ?? []} setNya={(x) => { setNya({ ...nya, [f.id]: x }); setFel(''); }} />)}
                  {felrad}
                  {knapp(v.text, { val: v.text, falt: utkast })}
                </div>
              )}
            </div>
          );
        })}
        {oppen === 'eget' && (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
            <textarea autoFocus rows={3} maxLength={4000} value={eget} onChange={(e) => setEget(e.target.value)} aria-label="Ditt svar" placeholder="Skriv här" className={ruta} />
            {felrad}
            {knapp('eget', { eget })}
          </div>
        )}
        {!oppen && felrad}
        <div className="flex flex-wrap gap-1 -ml-3.5 pt-1">
          {oppen !== 'eget' && <Lugnknapp pa={false} sparar={sparar} onClick={() => { setFel(''); setOppen('eget'); }}>Skriv ett eget svar</Lugnknapp>}
          <Lugnknapp pa={sparar ? tryckt === 'vet_ej' : !!s?.vetEj && !oppen} sparar={sparar} onClick={() => { setOppen(null); spara('vet_ej', { vetEj: true }); }}>Jag vet inte</Lugnknapp>
        </div>
      </div>
    </div>
  );
}

/** Följdsvaren i sammanfattningen. */
function Falten({ fraga }: { fraga: BesvaradFraga }) {
  return svaretsFalt(fraga, fraga.svar).map((f) => (
    <span key={f.etikett} className="mt-1 block text-[15px] text-slate-600 break-words">
      {f.filer ? (f.filer.length === 1 ? 'En fil skickad' : `${f.filer.length} filer skickade`) : f.rader ? f.rader.map((r, i) => <span key={i} className="block">{r}</span>) : f.text === undefined ? f.etikett : `${f.etikett}${/[?.]$/.test(f.etikett) ? '' : ':'} ${f.text}`}
    </span>
  ));
}

export default function Bokslutsvy({ ar, fragor: hamtade, fel, onForsokIgen, gast, utkastNyckel, ...handlingar }: Bokslutshandlingar & {
  ar: number | null;
  /** Null medan de hämtas. */
  fragor: BesvaradFraga[] | null;
  fel?: string;
  onForsokIgen?: () => void;
  gast?: boolean;
  /** Skiljer kundens påbörjade svar från andras i samma webbläsare. Utan den sparas inget påbörjat. */
  utkastNyckel?: string;
}) {
  const [svaren, setSvaren] = useState<Record<string, Bokslutssvar>>({});
  const [valdNr, setNr] = useState<number | null>(null);
  const fragor = hamtade?.map((f) => (svaren[f.id] ? { ...f, svar: svaren[f.id] } : f)) ?? null;
  const antal = fragor?.length ?? 0;
  const forsta = fragor?.findIndex((f) => !f.svar) ?? 0;
  const nr = valdNr ?? (forsta < 0 ? antal : forsta);
  const fraga = fragor?.[nr];
  const kvar = fragor?.filter((f) => !f.svar).length ?? 0;

  const ga = (till: number) => { setNr(till); window.scrollTo({ top: 0 }); };
  function sparad(svar: Bokslutssvar) {
    setSvaren((s) => ({ ...s, [fraga!.id]: svar }));
    const nasta = fragor!.findIndex((f, i) => i > nr && !f.svar);
    ga(nasta < 0 ? antal : nasta);
  }

  return (
    <Frageram gast={gast} nr={nr} antal={antal} fel={fel} onForsokIgen={onForsokIgen} laddar={!fragor}>
      {!fragor ? null : fraga ? (
        <>
          <Fraga key={fraga.id} fraga={fraga} nyckel={utkastNyckel ? `bokslut:${utkastNyckel}:${ar}:${fraga.id}` : null} onSparad={sparad} {...handlingar} />
          <div className="max-w-xl mx-auto mt-8 flex items-center justify-between text-[15px] font-semibold text-slate-600">
            {nr > 0 ? <button onClick={() => ga(nr - 1)} className="py-2 hover:text-slate-900">Tillbaka</button> : <span />}
            <button onClick={() => ga(nr + 1)} className="py-2 hover:text-slate-900">{fraga.svar ? 'Nästa' : 'Svara senare'}</button>
          </div>
        </>
      ) : antal === 0 ? (
        <Slut gast={gast} rubrik="Inga frågor just nu" text="Vi hör av oss när det är dags för bokslutet." />
      ) : kvar ? (
        <Slut gast={gast} rubrik={kvar === 1 ? 'En fråga är kvar' : `${kvar} frågor är kvar`} text="Dina svar är sparade. Du kan svara på resten nu, eller komma tillbaka när det passar."
          knapp={<button onClick={() => ga(fragor.findIndex((f) => !f.svar))} className={primar} style={{ backgroundColor: BRAND.navy }}>Fortsätt svara</button>} />
      ) : (
        <Slut klar gast={gast} rubrik="Tack för dina svar" text={`Nu räknar vi på ditt bokslut för ${ar}. Du får ett mejl när det är klart att godkänna och skriva under.`}>
          <ul className="mt-8 text-left border-y border-slate-200 divide-y divide-slate-200">
            {fragor.map((f, i) => (
              <li key={f.id} className="py-3 flex items-start justify-between gap-4">
                <span className="min-w-0"><span className="block text-sm text-slate-500">{f.fraga}</span><span className="block text-slate-900 break-words">{svarKort(f.svar)}</span><Falten fraga={f} /></span>
                <button onClick={() => ga(i)} className="shrink-0 text-sm font-semibold underline underline-offset-2" style={{ color: BRAND.blue }}>Ändra</button>
              </li>
            ))}
          </ul>
        </Slut>
      )}
    </Frageram>
  );
}
