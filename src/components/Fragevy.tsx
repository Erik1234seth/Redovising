'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { BRAND, Wordmark } from '@/components/Logo';
import Underlagsvisare from '@/components/Underlagsvisare';
import { svarText, type Kop, type KundensFraga, type Svar } from '@/lib/kundfragor/typer';

/**
 * Kundens frågesida som den ser ut: en fråga i taget, med underlaget bredvid.
 * Används av sidan själv (app/fragor) och av byråns förhandsvisning
 * (admin/forhandsvisning), som skickar in handlingar som inte sparar något.
 */

export interface Handlingar {
  sparaSvar: (id: string, svar: Svar) => Promise<unknown>;
  /** Laddar upp filerna och svarar med deras id. */
  laddaUpp: (frageId: string, filer: File[]) => Promise<string[]>;
  /** PDF:ens sidor som bilder. */
  hamtaPdf: (filId: string) => Promise<string[]>;
}

const DAG = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'long', year: 'numeric' });
const DAG_KORT = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'short' });
const dag = (d: string) => DAG.format(new Date(`${d}T12:00:00`));
const kopnamn = (k: Kop) => k.motpart || k.beskrivning || (k.riktning === 'in' ? 'Försäljning' : 'Köp');
const belopp = (k: Kop) => {
  const tal = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: Number.isInteger(k.belopp) ? 0 : 2, maximumFractionDigits: 2 }).format(k.belopp);
  return `${tal} ${k.valuta === 'SEK' ? 'kr' : k.valuta}`;
};

const primar = 'w-full sm:w-auto rounded-xl px-7 py-3.5 text-[16px] font-bold text-white disabled:opacity-40 hover:opacity-90 transition';
const falt = 'w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-[16px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2a72b5]';

function Filval({ filer, setFiler }: { filer: File[]; setFiler: (f: File[]) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div>
      <input ref={ref} type="file" multiple accept="image/*,application/pdf" className="hidden"
        onChange={(e) => { setFiler([...filer, ...Array.from(e.target.files ?? [])]); e.target.value = ''; }} />
      <button type="button" onClick={() => ref.current?.click()}
        className="w-full rounded-xl border-2 border-dashed border-slate-300 bg-white px-5 py-6 text-[16px] font-semibold text-slate-800 hover:border-slate-400">
        {filer.length ? 'Lägg till en till' : 'Ta ett foto eller välj en fil'}
      </button>
      {filer.map((f, i) => (
        <div key={`${f.name}${i}`} className="mt-2 flex items-center justify-between gap-3 text-sm text-slate-700">
          <span className="truncate">{f.name}</span>
          <button type="button" onClick={() => setFiler(filer.filter((_, x) => x !== i))} className="shrink-0 py-1 text-slate-500 underline hover:text-slate-900">Ta bort</button>
        </div>
      ))}
    </div>
  );
}

/** Svarsalternativen för en fråga. Ett färdigt alternativ sparas med ett tryck. */
function Svarsdel({ fraga, onSvar, sparar, laddaUpp }: { fraga: KundensFraga; onSvar: (gor: () => Promise<Svar>) => void; sparar: boolean; laddaUpp: Handlingar['laddaUpp'] }) {
  const s = fraga.svar;
  const betal = fraga.kalla === 'betalning';
  const [oppen, setOppen] = useState<string | null>(() => {
    if (s?.typ === 'text' && fraga.typ !== 'text') return 'eget';
    if (s?.typ === 'datum' && s.ungefar) return 'ungefar';
    if (s?.typ === 'val' && fraga.alternativ.find((a) => a.text === s.text)?.folj) return s.text ?? null;
    return null;
  });
  const [text, setText] = useState(s?.typ === 'text' ? s.text ?? '' : '');
  const [folj, setFolj] = useState(s?.folj ?? '');
  const [datum, setDatum] = useState(s?.ungefar ? '' : s?.datum ?? '');
  const [konto, setKonto] = useState(s?.konto ?? null);
  const [filer, setFiler] = useState<File[]>([]);
  const spara = (svar: Svar) => onSvar(async () => svar);
  const sparaFiler = (bas: Svar) => onSvar(async () => ({ ...bas, filer: await laddaUpp(fraga.id, filer) }));

  // Det man tryckte på står kvar markerat medan svaret sparas
  const [tryckt, setTryckt] = useState<string | null>(null);
  const tryck = (namn: string, svar: Svar) => { setTryckt(namn); spara(svar); };
  const valknapp = (namn: string, vald: boolean, gor: () => void, text = namn) => {
    const pa = sparar ? tryckt === namn : vald;
    return (
      <button type="button" disabled={sparar} aria-pressed={pa} onClick={gor}
        className={`w-full flex items-center gap-3.5 text-left rounded-xl border px-4 py-4 text-[16px] leading-snug font-medium transition ${
          pa ? 'border-[#2a72b5] bg-[#ecf3fc] text-[#0a233d]' : `border-slate-300 bg-white text-slate-900 hover:border-[#2a72b5] ${sparar ? 'opacity-50' : ''}`}`}>
        <span className={`w-[22px] h-[22px] shrink-0 rounded-full border-2 flex items-center justify-center ${pa ? 'border-[#2a72b5] bg-[#2a72b5]' : 'border-slate-300'}`} aria-hidden="true">
          {pa && <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round"><path d="M5 13l4 4L19 7" /></svg>}
        </span>
        {text}
      </button>
    );
  };
  const lugnKnapp = (text: string, vald: boolean, gor: () => void) => (
    <button type="button" disabled={sparar} aria-pressed={vald} onClick={gor}
      className={`rounded-lg px-3.5 py-2.5 text-[15px] font-semibold transition disabled:opacity-50 ${vald ? 'bg-[#ecf3fc] text-[#0a233d]' : 'text-slate-600 hover:bg-slate-200/60 hover:text-slate-900'}`}>{text}</button>
  );
  const textruta = (varde: string, satt: (v: string) => void, etikett: string, rader = 3) => (
    <textarea autoFocus value={varde} onChange={(e) => satt(e.target.value)} rows={rader} maxLength={2000} aria-label={etikett} placeholder="Skriv här" className={falt} />
  );
  const knapp = (disabled: boolean, gor: () => void, ord = 'Spara svaret') => (
    <button type="button" disabled={disabled || sparar} onClick={gor} className={primar} style={{ backgroundColor: BRAND.navy }}>{sparar ? 'Sparar…' : ord}</button>
  );

  const kontoval = fraga.valjKonto && (
    <fieldset>
      <legend className="mb-2 text-[15px] font-semibold text-slate-900">{fraga.kop[0]?.riktning === 'in' ? 'Vilket konto kom pengarna in på?' : 'Vilket konto betalade du från?'}</legend>
      <div className="grid grid-cols-2 gap-2">
        {([['foretag', 'Företagskonto'], ['privat', 'Privat konto']] as const).map(([v, namn]) => (
          <button key={v} type="button" disabled={sparar} aria-pressed={konto === v} onClick={() => setKonto(v)}
            className={`rounded-xl border px-3 py-3.5 text-[16px] font-medium transition disabled:opacity-50 ${konto === v ? 'border-[#2a72b5] bg-[#ecf3fc] text-[#0a233d]' : 'border-slate-300 bg-white text-slate-900 hover:border-[#2a72b5]'}`}>{namn}</button>
        ))}
      </div>
    </fieldset>
  );
  const kontosvar = fraga.valjKonto && konto ? { konto } : {};
  const antagen = betal ? fraga.antagenBetaldag : null;

  return (
    <div className="space-y-2.5">
      {fraga.typ === 'val' && fraga.alternativ.map((a) => {
        const vald = oppen ? oppen === a.text : s?.typ === 'val' && s.text === a.text;
        return (
          <div key={a.text}>
            {valknapp(a.text, !!vald, () => {
              if (!a.folj) { setOppen(null); tryck(a.text, { typ: 'val', text: a.text }); return; }
              if (oppen !== a.text) { setFolj(s?.text === a.text ? s?.folj ?? '' : ''); setFiler([]); }
              setOppen(a.text);
            })}
            {a.folj && oppen === a.text && (
              <div className="mt-2 mb-4 space-y-3 rounded-xl bg-white border border-slate-200 p-4">
                <p className="text-[16px] font-semibold text-slate-900">{a.folj}</p>
                {a.foljFil ? <Filval filer={filer} setFiler={setFiler} /> : textruta(folj, setFolj, a.folj)}
                {a.foljFil
                  ? knapp(!filer.length, () => sparaFiler({ typ: 'val', text: a.text }), 'Skicka')
                  : knapp(!folj.trim(), () => spara({ typ: 'val', text: a.text, folj }))}
              </div>
            )}
          </div>
        );
      })}

      {fraga.typ === 'text' && <div className="space-y-3">{textruta(text, setText, fraga.fraga, 4)}{knapp(!text.trim(), () => spara({ typ: 'text', text }))}</div>}

      {fraga.typ === 'datum' && (
        <div className="space-y-3">
          <input type="date" value={datum} onChange={(e) => { setDatum(e.target.value); setOppen(null); }} aria-label={fraga.fraga} max={betal ? new Date().toLocaleDateString('sv-SE') : undefined} className={falt} />
          {oppen !== 'ungefar' && kontoval}
          {oppen !== 'ungefar' && knapp(!datum || (fraga.valjKonto && !konto), () => spara({ typ: 'datum', datum, ...kontosvar }))}
        </div>
      )}

      {fraga.typ === 'fil' && (
        <div className="space-y-3">
          {s?.typ === 'fil' && <p className="text-sm text-slate-600">Du har redan skickat {s.filer?.length === 1 ? 'en fil' : `${s.filer?.length} filer`}. Väljer du nya gäller de i stället.</p>}
          <Filval filer={filer} setFiler={setFiler} />
          {filer.length > 0 && knapp(false, () => sparaFiler({ typ: 'fil' }), 'Skicka')}
        </div>
      )}

      {antagen && (
        <div>
          {valknapp('Betald, men jag vet inte när', oppen === 'ungefar', () => { setDatum(''); setOppen('ungefar'); })}
          {oppen === 'ungefar' && (
            <div className="mt-2 mb-4 space-y-4 rounded-xl bg-white border border-slate-200 p-4">
              <p className="text-[16px] text-slate-800">Då bokför vi den på {antagen.vad}, <span className="font-semibold text-slate-900">{dag(antagen.datum)}</span>.</p>
              {kontoval}
              {knapp(fraga.valjKonto && !konto, () => { setTryckt('Betald, men jag vet inte när'); spara({ typ: 'datum', datum: antagen.datum, ungefar: true, ...kontosvar }); })}
            </div>
          )}
        </div>
      )}
      {betal && valknapp('Den är inte betald än', s?.typ === 'ej_betald' && !oppen, () => tryck('Den är inte betald än', { typ: 'ej_betald' }))}

      {oppen === 'eget' && (
        <div className="space-y-3 rounded-xl bg-white border border-slate-200 p-4">
          {textruta(text, setText, 'Ditt svar')}
          {knapp(!text.trim(), () => spara({ typ: 'text', text }))}
        </div>
      )}
      {/* Utvägarna är lugnare än alternativen, så att de inte läses som ett av dem */}
      <div className="flex flex-wrap gap-1 -ml-3.5 pt-1">
        {fraga.typ !== 'text' && !betal && oppen !== 'eget' && lugnKnapp(fraga.typ === 'fil' ? 'Jag har den inte' : 'Skriv ett eget svar', false, () => setOppen('eget'))}
        {lugnKnapp('Jag vet inte', sparar ? tryckt === 'vet_ej' : s?.typ === 'vet_ej' && !oppen, () => tryck('vet_ej', { typ: 'vet_ej' }))}
      </div>
    </div>
  );
}

function Fraga({ fraga, onSparad, sparaSvar, laddaUpp, hamtaPdf }: { fraga: KundensFraga; onSparad: (svar: Svar) => void } & Handlingar) {
  const [sparar, setSparar] = useState(false);
  const [fel, setFel] = useState('');
  const onSvar = async (gor: () => Promise<Svar>) => {
    setSparar(true);
    setFel('');
    try {
      const svar = await gor();
      await sparaSvar(fraga.id, svar);
      onSparad(svar);
    } catch (err) {
      setFel(err instanceof Error ? err.message : 'Svaret gick inte att spara. Försök igen.');
      setSparar(false);
    }
  };
  const harFiler = fraga.filer.length > 0;
  const [valt, setValt] = useState<Kop | null>(fraga.kop[0] ?? null);
  const [allaKop, setAllaKop] = useState(false);
  const flera = fraga.kop.length > 1;
  // Listan är kort från början, men det valda köpet syns alltid
  const synliga = allaKop || fraga.kop.length <= 4 ? fraga.kop : fraga.kop.filter((k, i) => i < 3 || k === valt);
  const rubrik = useRef<HTMLHeadingElement>(null);
  useEffect(() => { rubrik.current?.focus({ preventScroll: true }); }, []);

  // Mobil: frågan, underlaget, svaren. Dator: underlaget till vänster om de andra två.
  return (
    <div className={harFiler ? 'grid grid-cols-1 gap-y-5 lg:grid-cols-2 lg:gap-x-12 lg:grid-rows-[auto_1fr]' : 'max-w-xl mx-auto space-y-5'}>
      <div className="min-w-0 lg:col-start-2">
        <h1 ref={rubrik} tabIndex={-1} className="text-[24px] sm:text-[28px] font-extrabold leading-tight tracking-[-0.02em] text-balance outline-none" style={{ color: BRAND.navy }}>{fraga.fraga}</h1>
        {fraga.forklaring && <p className="mt-2 text-[16px] leading-relaxed text-slate-600">{fraga.forklaring}</p>}
        {!flera && fraga.kop[0] && (
          <p className="mt-3 text-[15px] text-slate-600">
            <span className="font-semibold text-slate-900">{kopnamn(fraga.kop[0])}</span>, <span className="whitespace-nowrap">{belopp(fraga.kop[0])}</span>{fraga.kop[0].datum && <>, <span className="whitespace-nowrap">{dag(fraga.kop[0].datum)}</span></>}
          </p>
        )}
        {flera && (
          <div className="mt-4">
            <p className="text-[15px] text-slate-600">Ditt svar gäller alla {fraga.kop.length}:</p>
            <ul className="mt-1.5 rounded-xl border border-slate-200 bg-white divide-y divide-slate-200 overflow-hidden">
              {synliga.map((k) => {
                const rad = (
                  <>
                    <span className="min-w-0 truncate text-slate-900">{kopnamn(k)}</span>
                    <span className="shrink-0 text-slate-500">{k.datum && DAG_KORT.format(new Date(`${k.datum}T12:00:00`))}</span>
                    <span className="shrink-0 ml-auto tabular-nums text-slate-900">{belopp(k)}</span>
                  </>
                );
                const stil = 'w-full flex items-baseline gap-2.5 px-4 py-2.5 text-left text-[15px]';
                return (
                  <li key={k.id}>
                    {harFiler && k.underlagId
                      ? <button type="button" aria-pressed={k === valt} title="Visa kvittot" onClick={() => setValt(k)} className={`${stil} ${k === valt ? 'bg-[#ecf3fc]' : 'hover:bg-slate-50'}`}>{rad}</button>
                      : <div className={stil}>{rad}</div>}
                  </li>
                );
              })}
            </ul>
            {synliga.length < fraga.kop.length && <button type="button" onClick={() => setAllaKop(true)} className="mt-1 py-1.5 text-[15px] font-semibold" style={{ color: BRAND.blue }}>Visa alla {fraga.kop.length}</button>}
          </div>
        )}
      </div>
      {harFiler && (
        <div className="min-w-0 lg:col-start-1 lg:row-start-1 lg:row-span-2">
          <div className="lg:sticky lg:top-6">
            <Underlagsvisare filer={fraga.filer} underlagId={valt?.underlagId ?? null} hamtaPdf={hamtaPdf}
              onUnderlag={(id) => setValt(fraga.kop.find((k) => k.underlagId === id) ?? valt)} />
          </div>
        </div>
      )}
      <div className="min-w-0 lg:col-start-2">
        <Svarsdel fraga={fraga} onSvar={onSvar} sparar={sparar} laddaUpp={laddaUpp} />
        <p role="alert" className="mt-3 text-sm text-red-700 empty:hidden">{fel}</p>
      </div>
    </div>
  );
}

export default function Fragevy({ fragor: hamtade, fel, onForsokIgen, gast, ...handlingar }: Handlingar & {
  /** Null medan de hämtas. */
  fragor: KundensFraga[] | null;
  fel?: string;
  onForsokIgen?: () => void;
  /** Kunden kom via länken i mejlet och är inte inloggad: inga vägar in i resten av appen. */
  gast?: boolean;
}) {
  // Svaren som sparats här, tills sidan laddas om
  const [svaren, setSvaren] = useState<Record<string, Svar>>({});
  const [valdNr, setNr] = useState<number | null>(null);
  const fragor = hamtade?.map((f) => (svaren[f.id] ? { ...f, svar: svaren[f.id] } : f)) ?? null;
  const antal = fragor?.length ?? 0;
  const forsta = fragor?.findIndex((f) => !f.svar) ?? 0;
  const nr = valdNr ?? (forsta < 0 ? antal : forsta);
  const fraga = fragor?.[nr];
  const kvar = fragor?.filter((f) => !f.svar).length ?? 0;

  const ga = (till: number) => { setNr(till); window.scrollTo({ top: 0 }); };
  function sparad(svar: Svar) {
    setSvaren((s) => ({ ...s, [fraga!.id]: svar }));
    // Nästa obesvarade, annars tacksidan
    const nasta = fragor!.findIndex((f, i) => i > nr && !f.svar);
    ga(nasta < 0 ? antal : nasta);
  }

  return (
    <div className="min-h-dvh flex flex-col bg-slate-50">
      <header className="shrink-0" style={{ backgroundColor: BRAND.navy }}>
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          {gast ? <Wordmark className="text-[19px]" /> : <Link href="/" aria-label="Till startsidan"><Wordmark className="text-[19px]" /></Link>}
          {fraga && <span className="text-sm font-medium text-white/80 tabular-nums">Fråga {nr + 1} av {antal}</span>}
        </div>
        {antal > 0 && (
          <div className="h-1" style={{ backgroundColor: BRAND.navyLine }}>
            <div className="h-full transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${(Math.min(nr, antal) / antal) * 100}%`, backgroundColor: BRAND.accent }} />
          </div>
        )}
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-10">
        {fel ? (
          <div className="max-w-xl mx-auto text-center py-10">
            <p className="text-slate-700">{fel}</p>
            <button onClick={onForsokIgen} className="mt-4 rounded-xl border border-slate-300 bg-white px-5 py-3 font-semibold text-slate-800">Försök igen</button>
          </div>
        ) : !fragor ? (
          <div className="flex justify-center py-20"><div className="w-6 h-6 border-2 border-slate-300 border-t-transparent rounded-full animate-spin" /></div>
        ) : fraga ? (
          <>
            <Fraga key={fraga.id} fraga={fraga} onSparad={sparad} {...handlingar} />
            <div className="mt-8 flex items-center justify-between text-[15px] font-semibold text-slate-600">
              {nr > 0 ? <button onClick={() => ga(nr - 1)} className="py-2 hover:text-slate-900">Tillbaka</button> : <span />}
              <button onClick={() => ga(nr + 1)} className="py-2 hover:text-slate-900">{fraga.svar ? 'Nästa' : 'Svara senare'}</button>
            </div>
          </>
        ) : antal === 0 ? (
          <Slut gast={gast} rubrik="Inga frågor just nu" text="Vi hör av oss när det är något vi behöver veta om dina kvitton och fakturor." />
        ) : kvar ? (
          <Slut gast={gast} rubrik={kvar === 1 ? 'En fråga är kvar' : `${kvar} frågor är kvar`} text="Dina svar är sparade. Du kan svara på resten nu, eller komma tillbaka när det passar."
            knapp={<button onClick={() => ga(fragor.findIndex((f) => !f.svar))} className={primar} style={{ backgroundColor: BRAND.navy }}>Fortsätt svara</button>} />
        ) : (
          <Slut klar gast={gast} rubrik="Tack för dina svar" text="Vi bokför utifrån dina svar. Du behöver inte göra något mer.">
            <ul className="mt-8 text-left border-y border-slate-200 divide-y divide-slate-200">
              {fragor.map((f, i) => (
                <li key={f.id} className="py-3 flex items-start justify-between gap-4">
                  <span className="min-w-0"><span className="block text-sm text-slate-500">{f.fraga}</span><span className="text-slate-900 break-words">{svarText(f.svar)}</span></span>
                  <button onClick={() => ga(i)} className="shrink-0 text-sm font-semibold underline underline-offset-2" style={{ color: BRAND.blue }}>Ändra</button>
                </li>
              ))}
            </ul>
          </Slut>
        )}
      </main>
    </div>
  );
}

function Slut({ rubrik, text, knapp, klar, gast, children }: { klar?: boolean; gast?: boolean; rubrik: string; text: string; knapp?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="max-w-xl mx-auto text-center py-8 sm:py-14">
      {klar && (
        <span className="mx-auto mb-5 w-14 h-14 rounded-full flex items-center justify-center" style={{ backgroundColor: BRAND.mintSurface }} aria-hidden="true">
          <svg className="w-7 h-7" viewBox="0 0 24 24" fill="none" stroke={BRAND.green} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round"><path d="M5 13l4 4L19 7" /></svg>
        </span>
      )}
      <h1 className="text-[26px] sm:text-[30px] font-extrabold tracking-[-0.02em] text-balance" style={{ color: BRAND.navy }}>{rubrik}</h1>
      <p className="mt-3 text-[16px] leading-relaxed text-slate-600">{text}</p>
      {knapp && <div className="mt-6">{knapp}</div>}
      {children}
      {gast ? klar && <p className="mt-8 text-[15px] text-slate-600">Du kan stänga sidan nu.</p> : (
        <Link href="/" className={`inline-block mt-8 text-[15px] font-semibold ${klar ? 'rounded-xl px-7 py-3.5 text-white hover:opacity-90' : 'text-slate-600 hover:text-slate-900'}`} style={klar ? { backgroundColor: BRAND.navy } : undefined}>Till startsidan</Link>
      )}
    </div>
  );
}
