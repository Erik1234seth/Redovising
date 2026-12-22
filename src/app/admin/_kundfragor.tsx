'use client';

import { useCallback, useEffect, useState } from 'react';
import { svarText, type Fragefil, type Fragetyp, type Kop, type Kundfraga } from '@/lib/kundfragor/typer';
import { Forhandsvisning } from './_forhandsvisning';

/**
 * Frågorna till kunden, överst i Granska (/api/admin/kundfragor). AI:n skriver
 * dem när körningen är klar; här läser byrån igenom, ändrar eller tar bort och
 * trycker Skicka. Svaren kommer in här och köpen konteras om av sig själva.
 */

interface Data {
  fragor: Kundfraga[];
  kop: Record<string, Kop>;
  /** Filerna efter underlagets id, med sidorna. */
  filer: Record<string, Fragefil[]>;
  utskick: { skickad_at: string | null; till_email: string | null; paminnelser: number; paminnelse_at: string | null; forbereds_at: string | null; fel: string | null } | null;
}

const DAG = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'short' });
const DATUM = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'short', year: 'numeric' });
/** Så många underlag visas per fråga innan man fäller ut resten. */
const VISAS = 4;
const kr = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 2 });
const TYP: Record<Fragetyp, string> = { val: 'Alternativ', text: 'Egen text', datum: 'Datum', fil: 'Foto eller fil' };
const lugn = 'bg-white border border-slate-300 hover:border-slate-400 text-slate-800 text-xs font-medium px-3 py-1.5 rounded-lg disabled:opacity-40';
const lank = 'text-xs text-slate-500 hover:text-slate-900 disabled:opacity-40';
const falt = 'w-full border border-slate-300 rounded-lg px-3 py-1.5 text-sm text-slate-900 bg-white';

async function anrop(method: string, body?: unknown, query = '') {
  const res = await fetch(`/api/admin/kundfragor${query}`, { method, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
  const d = await res.json().catch(() => ({ error: 'Servern svarade inte som väntat' }));
  if (d.error) throw new Error(d.error);
  return d;
}

/** Underlagen frågan gäller: bild, vem, belopp och datum. Ett tryck öppnar filen. */
function Kopen({ f, data }: { f: Kundfraga; data: Data }) {
  const [alla, setAlla] = useState(false);
  const rader = f.transaktion_ids.map((id) => data.kop[id]).filter(Boolean);
  if (!rader.length) return null;
  return (
    <div className="space-y-1.5">
      {(alla ? rader : rader.slice(0, VISAS)).map((k) => {
        const filer = (k.underlagId && data.filer[k.underlagId]) || [];
        const forsta = filer[0];
        const innehall = (
          <>
            <span className="w-11 h-14 shrink-0 rounded border border-slate-200 bg-slate-100 overflow-hidden flex items-center justify-center text-[10px] font-semibold text-slate-500">
              {forsta?.typ === 'bild' && forsta.mini
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={forsta.mini} alt="" loading="lazy" className="w-full h-full object-cover object-top" />
                : forsta?.typ === 'pdf' ? 'PDF' : 'FIL'}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline gap-3">
                <span className="min-w-0 truncate text-sm font-medium text-slate-900">{k.motpart || k.beskrivning || 'Okänt'}</span>
                <span className="ml-auto shrink-0 text-sm font-medium text-slate-900 tabular-nums">{k.riktning === 'in' ? '+' : ''}{kr.format(k.belopp)} {k.valuta === 'SEK' ? 'kr' : k.valuta}</span>
              </span>
              <span className="block truncate text-xs text-slate-600">{[k.datum && DATUM.format(new Date(k.datum)), k.motpart && k.beskrivning].filter(Boolean).join(' · ')}</span>
              {forsta && <span className="block truncate text-xs text-blue-700 group-hover:underline">{forsta.namn}{filer.length > 1 ? ` och ${filer.length - 1} ${filer.length === 2 ? 'sida' : 'sidor'} till` : ''}</span>}
            </span>
          </>
        );
        const ruta = 'flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-2';
        return k.underlagId
          ? <a key={k.id} href={`/api/admin/underlag/${k.underlagId}/ladda-ner?visa`} target="_blank" rel="noreferrer" title="Öppna underlaget" className={`group ${ruta} hover:border-slate-400`}>{innehall}</a>
          : <div key={k.id} className={ruta}>{innehall}</div>;
      })}
      {rader.length > VISAS && <button type="button" onClick={() => setAlla(!alla)} className={lank}>{alla ? 'Visa färre' : `Visa ${rader.length - VISAS} underlag till`}</button>}
    </div>
  );
}

function Andra({ f, onKlar }: { f: Kundfraga; onKlar: (sparad: boolean) => void }) {
  const [fraga, setFraga] = useState(f.fraga);
  const [forklaring, setForklaring] = useState(f.forklaring ?? '');
  const [typ, setTyp] = useState<Fragetyp>(f.fraga ? f.typ : 'val');
  const [alternativ, setAlternativ] = useState(f.alternativ.length ? f.alternativ : [{ text: '' }, { text: '' }]);
  const [generell, setGenerell] = useState(f.generell);
  const [fel, setFel] = useState('');
  const [sparar, setSparar] = useState(false);
  const satt = (i: number, a: Partial<Kundfraga['alternativ'][number]>) => setAlternativ(alternativ.map((x, n) => (n === i ? { ...x, ...a } : x)));
  async function spara() {
    setSparar(true);
    setFel('');
    try {
      await anrop('PATCH', { id: f.id, fraga, forklaring, typ, alternativ, generell });
      onKlar(true);
    } catch (err) { setFel(err instanceof Error ? err.message : String(err)); setSparar(false); }
  }
  return (
    <div className="space-y-2.5">
      <input value={fraga} onChange={(e) => setFraga(e.target.value)} placeholder="Frågan till kunden" aria-label="Frågan" className={falt} />
      <input value={forklaring} onChange={(e) => setForklaring(e.target.value)} placeholder="Varför vi frågar (valfritt)" aria-label="Varför vi frågar" className={falt} />
      {f.kalla !== 'betalning' && (
        <select value={typ} onChange={(e) => setTyp(e.target.value as Fragetyp)} aria-label="Hur kunden svarar" className="border border-slate-300 rounded-lg px-2 py-1.5 text-sm text-slate-900 bg-white">
          {(Object.keys(TYP) as Fragetyp[]).map((t) => <option key={t} value={t}>{TYP[t]}</option>)}
        </select>
      )}
      {typ === 'val' && (
        <div className="space-y-1.5">
          {alternativ.map((a, i) => (
            <div key={i} className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
              <input value={a.text} onChange={(e) => satt(i, { text: e.target.value })} placeholder={`Alternativ ${i + 1}`} aria-label={`Alternativ ${i + 1}`} className={falt} />
              <input value={a.folj ?? ''} onChange={(e) => satt(i, { folj: e.target.value })} placeholder="Följdfråga (valfritt)" aria-label={`Följdfråga till alternativ ${i + 1}`} className={falt} />
              <button type="button" onClick={() => setAlternativ(alternativ.filter((_, n) => n !== i))} className={`${lank} px-1`}>Ta bort</button>
            </div>
          ))}
          {alternativ.length < 6 && <button type="button" onClick={() => setAlternativ([...alternativ, { text: '' }])} className={lank}>+ Alternativ</button>}
          <p className="text-xs text-slate-400">”Skriv ett eget svar” och ”Jag vet inte” finns alltid.</p>
        </div>
      )}
      {(typ === 'val' || typ === 'text') && f.kalla !== 'betalning' && (
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <input type="checkbox" checked={generell} onChange={(e) => setGenerell(e.target.checked)} /> Svaret gäller kunden framöver, inte bara köpen här
        </label>
      )}
      <div className="flex items-center gap-3">
        <button type="button" onClick={spara} disabled={sparar || !fraga.trim()} className={lugn}>{sparar ? 'Sparar…' : 'Spara'}</button>
        <button type="button" onClick={() => onKlar(false)} className={lank}>Avbryt</button>
        {fel && <span className="text-xs text-orange-700">{fel}</span>}
      </div>
    </div>
  );
}

export function Kundfragor({ userId, uppdaterad, onAndrad }: { userId: string; /** Ändras när Flöde laddats om. */ uppdaterad: unknown; onAndrad: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [andrar, setAndrar] = useState<string | null>(null);
  const [arbetar, setArbetar] = useState('');
  const [fel, setFel] = useState('');
  const [skickat, setSkickat] = useState('');
  const [visar, setVisar] = useState(false);
  const stang = useCallback(() => setVisar(false), []);

  const ladda = useCallback(async () => {
    try { setData(await anrop('GET', undefined, `?userId=${encodeURIComponent(userId)}`)); }
    catch (err) { setFel(err instanceof Error ? err.message : String(err)); }
  }, [userId]);
  useEffect(() => { ladda(); }, [ladda, uppdaterad]);

  const forslag = data?.fragor.filter((f) => f.status === 'forslag') ?? [];
  const skickade = data?.fragor.filter((f) => f.status === 'skickad') ?? [];
  const svar = (data?.fragor.filter((f) => f.status === 'besvarad') ?? []).sort((a, b) => (b.besvarad_at ?? '').localeCompare(a.besvarad_at ?? ''));
  const hoppade = data?.fragor.filter((f) => f.status === 'hoppad') ?? [];
  const konteras = svar.some((f) => !f.behandlad_at);

  // Medan svaren bokförs: titta till det då och då
  useEffect(() => {
    if (!konteras) return;
    const t = setInterval(() => { ladda(); onAndrad(); }, 20_000);
    return () => clearInterval(t);
  }, [konteras, ladda, onAndrad]);

  async function kor(namn: string, gor: () => Promise<unknown>) {
    setArbetar(namn);
    setFel('');
    try { await gor(); await ladda(); }
    catch (err) { setFel(err instanceof Error ? err.message : String(err)); await ladda(); }
    finally { setArbetar(''); }
  }
  const skicka = () => kor('skicka', async () => {
    const r = await anrop('POST', { userId, action: 'skicka' });
    setSkickat(`${r.antal === 1 ? 'Frågan' : `${r.antal} frågor`} skickades till ${r.till}.`);
  });
  const taBort = (id: string) => kor(id, () => anrop('DELETE', undefined, `?id=${id}`));

  if (!data) return fel ? <p className="text-sm text-orange-700 mb-4">{fel}</p> : null;
  if (!data.fragor.length && !fel) return null;

  const dagar = data.utskick?.skickad_at ? Math.floor((Date.now() - Date.parse(data.utskick.skickad_at)) / 86_400_000) : 0;
  const paminnelser = data.utskick?.paminnelser ?? 0;
  const andra = (f: Kundfraga) => <Andra f={f} onKlar={(sparad) => { setAndrar(null); if (sparad) ladda(); }} />;
  const hopfalld = (titel: string, antal: number, oppen: boolean, barn: React.ReactNode) => (
    <details open={oppen} className="group border-t border-slate-200 pt-2.5">
      <summary className="cursor-pointer select-none list-none flex items-center gap-2 text-xs font-medium text-slate-700">
        <span className="text-slate-400 transition group-open:rotate-90">▸</span>{titel}<span className="font-normal text-slate-400 tabular-nums">{antal}</span>
      </summary>
      <ul className="mt-2 divide-y divide-slate-200">{barn}</ul>
    </details>
  );

  return (
    <section className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 space-y-3 mb-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 className="font-medium text-slate-900 text-sm">Frågor till kunden</h3>
        <span className="text-xs text-slate-500 mr-auto">
          {forslag.length ? `${forslag.length} att skicka` : skickade.length ? 'Väntar på svar' : ''}
        </span>
        {forslag.length + skickade.length > 0 && <button type="button" onClick={() => setVisar(true)} disabled={!!andrar} className={lugn}>Visa som kunden</button>}
        {forslag.length > 0 && (
          <button onClick={skicka} disabled={!!arbetar || !!andrar}
            className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium px-4 py-1.5 rounded-lg disabled:opacity-40">
            {arbetar === 'skicka' ? 'Skickar…' : 'Skicka till kunden'}
          </button>
        )}
      </div>
      {visar && <Forhandsvisning userId={userId} onStang={stang} />}
      {skickat && <p className="text-xs text-emerald-700">{skickat}</p>}
      {(fel || data.utskick?.fel) && <p className="text-xs text-orange-700">{fel || data.utskick?.fel}</p>}

      {forslag.length > 0 && (
        <ul className="divide-y divide-slate-200 border-t border-slate-200">
          {forslag.map((f) => (
            <li key={f.id} className="py-3">
              {andrar === f.id ? <div className="space-y-2.5"><Kopen f={f} data={data} />{andra(f)}</div> : (
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <Kopen f={f} data={data} />
                    <p className="text-sm font-medium text-slate-900">{f.fraga}</p>
                    {f.forklaring && <p className="text-sm text-slate-600">{f.forklaring}</p>}
                    {f.alternativ.length > 0 ? (
                      <p className="flex flex-wrap gap-1">
                        {f.alternativ.map((a) => <span key={a.text} title={a.folj ? `Följdfråga: ${a.folj}` : undefined} className="text-xs bg-white border border-slate-200 rounded-md px-2 py-0.5 text-slate-700">{a.text}{a.folj ? ' …' : ''}</span>)}
                      </p>
                    ) : <p className="text-xs text-slate-600">Svarar med {TYP[f.typ].toLowerCase()}</p>}
                    {f.bakgrund && <p className="text-xs text-slate-400">{f.bakgrund}{f.generell ? ' Svaret sparas på kunden.' : ''}</p>}
                  </div>
                  <span className="flex gap-3 shrink-0">
                    <button onClick={() => setAndrar(f.id)} disabled={!!arbetar} className={lank}>Ändra</button>
                    <button onClick={() => taBort(f.id)} disabled={!!arbetar} className={lank}>Ta bort</button>
                  </span>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {skickade.length > 0 && hopfalld(
        `Väntar på svar${data.utskick?.skickad_at ? `, skickat ${DAG.format(new Date(data.utskick.skickad_at))}` : ''}${paminnelser >= 2 && dagar >= 8 ? `. Inget svar på ${dagar} dagar trots två påminnelser` : paminnelser ? `, påmind ${paminnelser === 1 ? 'en gång' : 'två gånger'}` : ''}`,
        skickade.length, !forslag.length, skickade.map((f) => (
          <li key={f.id} className="py-2 flex items-start gap-3">
            <div className="min-w-0 flex-1 space-y-1.5"><Kopen f={f} data={data} /><p className="text-sm text-slate-800">{f.fraga}</p></div>
            <button onClick={() => taBort(f.id)} disabled={!!arbetar} className={lank}>Dra tillbaka</button>
          </li>
        )))}

      {svar.length > 0 && hopfalld('Svar från kunden', svar.length, true, svar.slice(0, 30).map((f) => (
        <li key={f.id} className="py-2">
          <div className="mb-1.5"><Kopen f={f} data={data} /></div>
          <p className="text-xs text-slate-500">{f.fraga}</p>
          <p className="text-sm text-slate-900 break-words">{svarText(f.svar)}</p>
          <p className="text-xs text-slate-400">
            {f.besvarad_at && DAG.format(new Date(f.besvarad_at))} · {f.behandling_fel ? <span className="text-orange-700">{f.behandling_fel}</span>
              : !f.behandlad_at ? 'Bokförs av sig själv' : f.svar?.typ === 'vet_ej' ? 'Kunden vet inte, avgör själv' : f.svar?.typ === 'ej_betald' ? 'Vi frågar igen om en månad' : 'Behandlat'}
          </p>
        </li>
      )))}
      {svar.some((f) => f.behandling_fel) && <button onClick={() => kor('behandla', () => anrop('POST', { userId, action: 'behandla' }))} disabled={!!arbetar} className={lugn}>Försök igen</button>}

      {hoppade.length > 0 && hopfalld('AI:n valde att inte fråga om', hoppade.length, false, hoppade.map((f) => (
        <li key={f.id} className="py-2">
          {andrar === f.id ? andra(f) : (
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1 space-y-1.5"><Kopen f={f} data={data} /><p className="text-sm text-slate-700">{f.bakgrund}</p></div>
              <button onClick={() => setAndrar(f.id)} disabled={!!arbetar} className={lank}>Fråga ändå</button>
            </div>
          )}
        </li>
      )))}
    </section>
  );
}
