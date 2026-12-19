'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { createClient } from '@/lib/supabase';
import { BRAND, Wordmark } from '@/components/Logo';
import Fragefil from '@/components/Fragefil';
import { svarText, type Kop, type KundensFraga, type Svar } from '@/lib/kundfragor/typer';

/**
 * Frågorna vi har om kundens kvitton och fakturor: app.enklabokslut.se/fragor.
 * Mejlet länkar hit. En fråga i taget, med underlaget bredvid. Varje svar
 * sparas direkt, så kunden kan sluta mitt i och fortsätta senare.
 *
 * Ligger utan sidomeny och låsning (BARE_PREFIXES i AppShell) och sköter
 * inloggningen själv, så att länken alltid leder tillbaka hit.
 */

const SIDAN = '/fragor';

async function api(path: string, init: RequestInit = {}) {
  const { data } = await createClient().auth.getSession();
  return fetch(path, { ...init, headers: { ...init.headers, Authorization: `Bearer ${data.session?.access_token ?? ''}` } });
}

async function apiJson(path: string, body: unknown) {
  const res = await api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? 'Något gick fel. Försök igen om en stund.');
  return json;
}

const DAG = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'long', year: 'numeric' });
const belopp = (k: Kop) => {
  const tal = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: Number.isInteger(k.belopp) ? 0 : 2, maximumFractionDigits: 2 }).format(k.belopp);
  return `${tal} ${k.valuta === 'SEK' ? 'kr' : k.valuta}`;
};

/** Laddar upp filerna och svarar med deras id. */
async function laddaUpp(frageId: string, filer: File[]): Promise<string[]> {
  const ids: string[] = [];
  for (const f of filer) {
    const uppgifter = { fraga: frageId, fileName: f.name, size: f.size, mimeType: f.type };
    const { path, signedUrl } = await apiJson('/api/fragor/fil', { action: 'prepare', ...uppgifter });
    const put = await fetch(signedUrl, { method: 'PUT', headers: { 'Content-Type': f.type || 'application/octet-stream' }, body: f });
    if (!put.ok) throw new Error(`${f.name} gick inte att ladda upp. Försök igen.`);
    ids.push((await apiJson('/api/fragor/fil', { action: 'confirm', path, ...uppgifter })).id);
  }
  return ids;
}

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
function Svarsdel({ fraga, onSvar, sparar }: { fraga: KundensFraga; onSvar: (gor: () => Promise<Svar>) => void; sparar: boolean }) {
  const s = fraga.svar;
  const betal = fraga.kalla === 'betalning';
  const [oppen, setOppen] = useState<string | null>(() => {
    if (s?.typ === 'text' && fraga.typ !== 'text') return 'eget';
    if (s?.typ === 'val' && fraga.alternativ.find((a) => a.text === s.text)?.folj) return s.text ?? null;
    return null;
  });
  const [text, setText] = useState(s?.typ === 'text' ? s.text ?? '' : '');
  const [folj, setFolj] = useState(s?.folj ?? '');
  const [datum, setDatum] = useState(s?.datum ?? '');
  const [filer, setFiler] = useState<File[]>([]);
  const spara = (svar: Svar) => onSvar(async () => svar);
  const sparaFiler = (bas: Svar) => onSvar(async () => ({ ...bas, filer: await laddaUpp(fraga.id, filer) }));

  const val = (vald: boolean) => `w-full text-left rounded-xl border px-5 py-4 text-[16px] leading-snug font-medium transition disabled:opacity-60 ${
    vald ? 'border-[#2a72b5] bg-[#ecf3fc] text-[#0a233d]' : 'border-slate-300 bg-white text-slate-900 hover:border-[#2a72b5]'}`;
  const textruta = (varde: string, satt: (v: string) => void, etikett: string, rader = 3) => (
    <textarea autoFocus value={varde} onChange={(e) => satt(e.target.value)} rows={rader} maxLength={2000} aria-label={etikett} placeholder="Skriv här" className={falt} />
  );
  const knapp = (disabled: boolean, gor: () => void, ord = 'Spara svaret') => (
    <button type="button" disabled={disabled || sparar} onClick={gor} className={primar} style={{ backgroundColor: BRAND.navy }}>{sparar ? 'Sparar…' : ord}</button>
  );

  return (
    <div className="space-y-2.5">
      {fraga.typ === 'val' && fraga.alternativ.map((a) => {
        const vald = oppen ? oppen === a.text : s?.typ === 'val' && s.text === a.text;
        return (
          <div key={a.text}>
            <button type="button" disabled={sparar} aria-pressed={!!vald} className={val(!!vald)}
              onClick={() => { if (a.folj) { if (oppen !== a.text) { setFolj(s?.text === a.text ? s?.folj ?? '' : ''); setFiler([]); } setOppen(a.text); } else { setOppen(null); spara({ typ: 'val', text: a.text }); } }}>
              {a.text}
            </button>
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
          <input type="date" value={datum} onChange={(e) => setDatum(e.target.value)} aria-label={fraga.fraga} max={betal ? new Date().toLocaleDateString('sv-SE') : undefined} className={falt} />
          {knapp(!datum, () => spara({ typ: 'datum', datum }))}
        </div>
      )}

      {fraga.typ === 'fil' && (
        <div className="space-y-3">
          {s?.typ === 'fil' && <p className="text-sm text-slate-600">Du har redan skickat {s.filer?.length === 1 ? 'en fil' : `${s.filer?.length} filer`}. Väljer du nya gäller de i stället.</p>}
          <Filval filer={filer} setFiler={setFiler} />
          {filer.length > 0 && knapp(false, () => sparaFiler({ typ: 'fil' }), 'Skicka')}
        </div>
      )}

      {betal && <button type="button" disabled={sparar} className={val(s?.typ === 'ej_betald')} onClick={() => spara({ typ: 'ej_betald' })}>Den är inte betald än</button>}

      {fraga.typ !== 'text' && !betal && (
        oppen === 'eget' ? (
          <div className="space-y-3 rounded-xl bg-white border border-slate-200 p-4">
            {textruta(text, setText, 'Ditt svar')}
            {knapp(!text.trim(), () => spara({ typ: 'text', text }))}
          </div>
        ) : (
          <button type="button" disabled={sparar} className={val(false)} onClick={() => setOppen('eget')}>{fraga.typ === 'fil' ? 'Jag har den inte, skriv varför' : 'Skriv ett eget svar'}</button>
        )
      )}
      <button type="button" disabled={sparar} className={val(s?.typ === 'vet_ej' && !oppen)} onClick={() => spara({ typ: 'vet_ej' })}>Jag vet inte</button>
    </div>
  );
}

function Fraga({ fraga, onSparad }: { fraga: KundensFraga; onSparad: (svar: Svar) => void }) {
  const [sparar, setSparar] = useState(false);
  const [fel, setFel] = useState('');
  const onSvar = async (gor: () => Promise<Svar>) => {
    setSparar(true);
    setFel('');
    try {
      const svar = await gor();
      await apiJson('/api/fragor', { id: fraga.id, svar });
      onSparad(svar);
    } catch (err) {
      setFel(err instanceof Error ? err.message : 'Svaret gick inte att spara. Försök igen.');
      setSparar(false);
    }
  };
  const harFiler = fraga.filer.length > 0;
  return (
    <div className={harFiler ? 'lg:grid lg:grid-cols-2 lg:gap-10 lg:items-start' : 'max-w-xl mx-auto'}>
      {harFiler && (
        <div className={`mb-6 lg:mb-0 lg:sticky lg:top-6 ${fraga.filer.length > 1 ? 'flex gap-3 overflow-x-auto -mx-4 px-4 pb-2 sm:mx-0 sm:px-0 lg:grid lg:grid-cols-2 lg:max-h-[80vh] lg:overflow-x-hidden lg:overflow-y-auto' : ''}`}>
          {fraga.filer.map((f) => (
            <div key={f.id} className={fraga.filer.length > 1 ? 'w-40 shrink-0 lg:w-auto' : ''}><Fragefil fil={f} liten={fraga.filer.length > 1} /></div>
          ))}
        </div>
      )}
      <div>
        <h1 className="text-[24px] sm:text-[28px] font-extrabold leading-tight tracking-[-0.02em] text-balance" style={{ color: BRAND.navy }}>{fraga.fraga}</h1>
        {fraga.forklaring && <p className="mt-2 text-[16px] leading-relaxed text-slate-600">{fraga.forklaring}</p>}
        {fraga.kop.length > 0 && (
          <ul className="mt-4 mb-6 border-y border-slate-200 divide-y divide-slate-200">
            {fraga.kop.map((k) => (
              <li key={k.id} className="py-2.5 flex items-baseline justify-between gap-4 text-[15px]">
                <span className="min-w-0">
                  <span className="text-slate-900">{k.motpart || k.beskrivning || (k.riktning === 'in' ? 'Försäljning' : 'Köp')}</span>
                  {k.datum && <span className="block text-sm text-slate-500">{DAG.format(new Date(`${k.datum}T12:00:00`))}</span>}
                </span>
                <span className="shrink-0 tabular-nums text-slate-900">{belopp(k)}</span>
              </li>
            ))}
          </ul>
        )}
        <Svarsdel fraga={fraga} onSvar={onSvar} sparar={sparar} />
        <p role="alert" className="mt-3 text-sm text-red-700 empty:hidden">{fel}</p>
      </div>
    </div>
  );
}

export default function FragorPage() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const [fragor, setFragor] = useState<KundensFraga[] | null>(null);
  const [nr, setNr] = useState(0);
  const [fel, setFel] = useState('');

  const loggaIn = useCallback(() => router.replace(`/auth/login?redirect=${encodeURIComponent(SIDAN)}`), [router]);
  const ladda = useCallback(async () => {
    setFel('');
    try {
      const res = await api('/api/fragor');
      if (res.status === 401) { loggaIn(); return; }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      const lista = json.fragor as KundensFraga[];
      setFragor(lista);
      const forsta = lista.findIndex((f) => !f.svar);
      setNr(forsta < 0 ? lista.length : forsta);
    } catch (err) {
      setFel(err instanceof Error && err.message ? err.message : 'Frågorna gick inte att hämta.');
    }
  }, [loggaIn]);

  const userId = user?.id;
  useEffect(() => {
    if (loading) return;
    if (!userId) loggaIn(); else ladda();
  }, [loading, userId, ladda, loggaIn]);

  const ga = (till: number) => { setNr(till); window.scrollTo({ top: 0 }); };
  const antal = fragor?.length ?? 0;
  const fraga = fragor?.[nr];
  const kvar = fragor?.filter((f) => !f.svar).length ?? 0;

  function sparad(svar: Svar) {
    const nya = fragor!.map((f, i) => (i === nr ? { ...f, svar } : f));
    setFragor(nya);
    // Nästa obesvarade, annars tacksidan
    const nasta = nya.findIndex((f, i) => i > nr && !f.svar);
    ga(nasta < 0 ? nya.length : nasta);
  }

  return (
    <div className="min-h-dvh flex flex-col bg-slate-50">
      <header className="shrink-0" style={{ backgroundColor: BRAND.navy }}>
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <Link href="/" aria-label="Till startsidan"><Wordmark className="text-[19px]" /></Link>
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
            <button onClick={ladda} className="mt-4 rounded-xl border border-slate-300 bg-white px-5 py-3 font-semibold text-slate-800">Försök igen</button>
          </div>
        ) : !fragor ? (
          <div className="flex justify-center py-20"><div className="w-6 h-6 border-2 border-slate-300 border-t-transparent rounded-full animate-spin" /></div>
        ) : fraga ? (
          <>
            <Fraga key={fraga.id} fraga={fraga} onSparad={sparad} />
            <div className="mt-8 flex items-center justify-between text-[15px] font-semibold text-slate-600">
              {nr > 0 ? <button onClick={() => ga(nr - 1)} className="py-2 hover:text-slate-900">Tillbaka</button> : <span />}
              <button onClick={() => ga(nr + 1)} className="py-2 hover:text-slate-900">{fraga.svar ? 'Nästa' : 'Svara senare'}</button>
            </div>
          </>
        ) : antal === 0 ? (
          <Slut rubrik="Inga frågor just nu" text="Vi hör av oss när det är något vi behöver veta om dina kvitton och fakturor." />
        ) : kvar ? (
          <Slut rubrik={kvar === 1 ? 'En fråga är kvar' : `${kvar} frågor är kvar`} text="Dina svar är sparade. Du kan svara på resten nu, eller komma tillbaka när det passar."
            knapp={<button onClick={() => ga(fragor.findIndex((f) => !f.svar))} className={primar} style={{ backgroundColor: BRAND.navy }}>Fortsätt svara</button>} />
        ) : (
          <Slut rubrik="Tack för dina svar" text="Vi bokför utifrån dina svar. Du behöver inte göra något mer.">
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

function Slut({ rubrik, text, knapp, children }: { rubrik: string; text: string; knapp?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="max-w-xl mx-auto text-center py-8 sm:py-14">
      <h1 className="text-[26px] sm:text-[30px] font-extrabold tracking-[-0.02em] text-balance" style={{ color: BRAND.navy }}>{rubrik}</h1>
      <p className="mt-3 text-[16px] leading-relaxed text-slate-600">{text}</p>
      {knapp && <div className="mt-6">{knapp}</div>}
      {children}
      <Link href="/" className="inline-block mt-8 text-[15px] font-semibold text-slate-600 hover:text-slate-900">Till startsidan</Link>
    </div>
  );
}
