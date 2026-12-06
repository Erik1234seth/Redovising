'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Mottagare from './_mottagare';

/**
 * Mejlutskicket till potentiella kunder. Ett mejl i taget i den takt som
 * ställs in här; Apps Script knackar på varje minut och servern avgör om det
 * är dags (se @/lib/kampanj). Svaren hamnar i Inkorgens mapp Kampanj.
 */

interface Installningar {
  aktiv: boolean;
  intervall_minuter: number;
  start_tid: string;
  slut_tid: string;
  bara_vardagar: boolean;
  amne: string;
  text: string;
  paus_orsak: string | null;
  senast_skickad_at: string | null;
}

interface Siffror {
  totalt: number; vantar: number; skickar: number; skickad: number; studsad: number; anmald: number;
  avregistrerad: number; fel: number; borttagen: number; levererade: number; oppnade: number; klickade: number; svarat: number;
}

interface Uppfoljning { id: string; email: string; namn: string | null; telefon: string | null; ort: string | null; oppnad_at: string | null; klickad_at: string | null }
interface FelRad { id: string; email: string; namn: string | null; fel: string | null; status: string }

interface Data {
  installningar: Installningar;
  hinder: string | null;
  fran: string;
  svarTill: string;
  siffror: Siffror;
  uppfoljning: Uppfoljning[];
  fel: FelRad[];
}

const INTERVALL = [10, 5, 3, 2, 1];

async function post(body: Record<string, unknown>) {
  const res = await fetch('/api/admin/kampanj', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || d.error) throw new Error(d.error || 'Något gick fel');
  return d;
}

const minuter = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };
const procent = (del: number, av: number) => (av ? `${Math.round((del / av) * 1000) / 10} %` : '–');
const kort = (d: string | null) => (d ? new Date(d).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' }) : '');

function Tal({ namn, varde, under, varning }: { namn: string; varde: number | string; under?: string; varning?: boolean }) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 px-4 py-3">
      <p className="text-xs text-slate-500">{namn}</p>
      <p className={`text-xl font-bold tabular-nums ${varning ? 'text-amber-700' : 'text-slate-900'}`}>{varde}</p>
      {under && <p className="text-[11px] text-slate-400">{under}</p>}
    </div>
  );
}

export default function KampanjPage() {
  const [data, setData] = useState<Data | null>(null);
  const [fel, setFel] = useState('');
  const [info, setInfo] = useState('');
  const [amne, setAmne] = useState('');
  const [text, setText] = useState('');
  const [testTill, setTestTill] = useState('erik@enklabokslut.se');
  const [forhand, setForhand] = useState<{ subject: string; html: string } | null>(null);
  const [upptagen, setUpptagen] = useState('');
  const [valda, setValda] = useState<Set<string>>(new Set());
  // Ökar varje gång sidan hämtats om, så att mottagarlistan hämtas om samtidigt
  const [version, setVersion] = useState(0);
  const filval = useRef<HTMLInputElement>(null);

  const ladda = useCallback(async (medText = false) => {
    try {
      const d = await fetch('/api/admin/kampanj').then((r) => r.json());
      if (d.error) { setFel(d.error); return; }
      setData(d);
      setVersion((v) => v + 1);
      if (medText) { setAmne(d.installningar.amne); setText(d.installningar.text); }
    } catch { setFel('Kunde inte hämta utskicket'); }
  }, []);
  useEffect(() => { ladda(true); }, [ladda]);
  // Siffrorna uppdateras medan sidan står öppen
  useEffect(() => { const t = setInterval(() => ladda(), 60_000); return () => clearInterval(t); }, [ladda]);

  const gor = async (vad: string, f: () => Promise<string | void>) => {
    setUpptagen(vad); setFel(''); setInfo('');
    try { const svar = await f(); if (svar) setInfo(svar); await ladda(); }
    catch (e) { setFel(e instanceof Error ? e.message : 'Något gick fel'); }
    finally { setUpptagen(''); }
  };

  const spara = (andring: Partial<Installningar>, svar?: string) => gor('spara', async () => { await post({ action: 'spara', ...andring }); return svar; });

  const textAndrad = !!data && (amne !== data.installningar.amne || text !== data.installningar.text);

  // Förhandsvisningen följer rutorna, en stund efter att man slutat skriva
  useEffect(() => {
    if (!text.trim()) { setForhand(null); return; }
    const t = setTimeout(() => { post({ action: 'forhandsvisa', amne, text }).then(setForhand).catch(() => {}); }, 400);
    return () => clearTimeout(t);
  }, [amne, text]);

  const importera = (fil: File) => gor('import', async () => {
    const form = new FormData();
    form.append('fil', fil);
    const res = await fetch('/api/admin/kampanj', { method: 'POST', body: form });
    const d = await res.json().catch(() => ({}));
    if (filval.current) filval.current.value = '';
    if (!res.ok || d.error) throw new Error(d.error || 'Importen misslyckades');
    return [
      `${d.rader} rader lästa`, `${d.nya} nya mottagare`,
      d.utanMejl ? `${d.utanMejl} utan giltig mejladress` : '',
      d.reklamsparr ? `${d.reklamsparr} har frånsagt sig reklam` : '',
      d.dubbletter ? `${d.dubbletter} dubbletter i filen` : '',
      d.redanIUtskicket ? `${d.redanIUtskicket} fanns redan i utskicket` : '',
      d.redanKand ? `${d.redanKand} är redan leads eller kunder` : '',
      d.ringlistan ? `${d.ringlistan} har sagt nej eller fått info via ringlistan` : '',
    ].filter(Boolean).join(' · ');
  });

  if (!data) return <div className="max-w-5xl mx-auto">{fel ? <p className="text-red-600 text-sm">{fel}</p> : <p className="text-slate-500 text-sm">Hämtar…</p>}</div>;

  const { installningar: inst, siffror: s } = data;
  const skickade = s.skickad + s.studsad + s.anmald + s.avregistrerad;
  const perDag = Math.max(0, Math.floor((minuter(inst.slut_tid) - minuter(inst.start_tid)) / inst.intervall_minuter));
  const dagarKvar = perDag ? Math.ceil(s.vantar / perDag) : null;
  const allaValda = data.uppfoljning.length > 0 && data.uppfoljning.every((u) => valda.has(u.id));

  const nastaOm = (() => {
    if (!inst.aktiv || data.hinder || !inst.senast_skickad_at) return null;
    const kvar = Math.ceil((new Date(inst.senast_skickad_at).getTime() + inst.intervall_minuter * 60_000 - Date.now()) / 60_000);
    return kvar <= 0 ? 'inom en minut' : `om ${kvar} min`;
  })();

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      <div className="flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h1 className="text-xl font-bold text-slate-900">Mejlutskick</h1>
          <p className="text-xs text-slate-500">Från {data.fran} · svar till {data.svarTill} (Inkorgen → Kampanj)</p>
        </div>
        <button onClick={() => filval.current?.click()} disabled={!!upptagen}
          title="Samma Excel-format som ringlistan. Nya mottagare läggs sist i kön."
          className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50">
          {upptagen === 'import' ? 'Läser in…' : 'Läs in Excel'}
        </button>
        <input ref={filval} type="file" accept=".xlsx,.xls,.csv" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) importera(f); }} />
      </div>

      {fel && <p className="text-red-700 text-sm bg-red-50 rounded-lg px-3 py-2">{fel}</p>}
      {info && <p className="text-emerald-800 text-sm bg-emerald-50 rounded-lg px-3 py-2">{info}</p>}

      {/* Läget och start/paus */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center gap-4">
        <span className={`w-2.5 h-2.5 rounded-full ${inst.aktiv && !data.hinder ? 'bg-emerald-500' : inst.aktiv ? 'bg-sky-400' : 'bg-slate-300'}`} />
        <div className="mr-auto">
          <p className="text-sm font-semibold text-slate-900">
            {inst.aktiv ? (data.hinder ? `Igång, väntar: ${data.hinder}` : 'Igång') : 'Pausat'}
          </p>
          <p className="text-xs text-slate-500">
            {inst.paus_orsak && !inst.aktiv ? `Pausades: ${inst.paus_orsak}. ` : ''}
            {nastaOm ? `Nästa mejl ${nastaOm}. ` : ''}
            {s.vantar} kvar i kön{dagarKvar !== null && s.vantar > 0 ? `, ungefär ${dagarKvar} ${inst.bara_vardagar ? 'vardagar' : 'dagar'} i den här takten` : ''}.
          </p>
        </div>
        <button onClick={() => spara({ aktiv: !inst.aktiv })} disabled={!!upptagen || (!inst.aktiv && textAndrad)}
          title={!inst.aktiv && textAndrad ? 'Spara texten först' : undefined}
          className={`px-4 py-2 text-sm font-semibold rounded-lg disabled:opacity-50 ${inst.aktiv ? 'bg-slate-100 text-slate-800 hover:bg-slate-200' : 'bg-slate-900 text-white hover:bg-slate-800'}`}>
          {inst.aktiv ? 'Pausa' : 'Starta'}
        </button>
      </div>

      {/* Siffrorna */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
        <Tal namn="I listan" varde={s.totalt - s.borttagen} under={`${s.vantar} väntar${s.borttagen ? ` · ${s.borttagen} borttagna` : ''}`} />
        <Tal namn="Skickade" varde={skickade} />
        <Tal namn="Öppnade" varde={s.oppnade} under={procent(s.oppnade, skickade)} />
        <Tal namn="Klickade" varde={s.klickade} under={procent(s.klickade, skickade)} />
        <Tal namn="Svarade" varde={s.svarat} under={procent(s.svarat, skickade)} />
        <Tal namn="Avregistrerade" varde={s.avregistrerad} under={procent(s.avregistrerad, skickade)} />
        <Tal namn="Studsade" varde={s.studsad} under={`${procent(s.studsad, skickade)}, pausar över 5 %`} varning={s.studsad / (skickade || 1) > 0.03} />
        <Tal namn="Anmälda som skräppost" varde={s.anmald} under={`${procent(s.anmald, skickade)}, pausar över 0,3 %`} varning={s.anmald > 0} />
        {s.fel > 0 && <Tal namn="Fel" varde={s.fel} varning />}
      </div>

      {/* Takten */}
      <section className="bg-white rounded-xl border border-slate-200 p-4">
        <h2 className="text-sm font-semibold text-slate-900 mb-3">Takt</h2>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm text-slate-700">
          <label className="flex items-center gap-2">
            Ett mejl var
            <select value={inst.intervall_minuter} onChange={(e) => spara({ intervall_minuter: Number(e.target.value) })}
              className="bg-white border border-slate-300 rounded-lg px-2 py-1 text-sm text-slate-900">
              {INTERVALL.map((n) => <option key={n} value={n}>{n === 1 ? 'minut' : `${n}:e minut`}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2">
            mellan
            <input type="time" defaultValue={inst.start_tid.slice(0, 5)} key={`s${inst.start_tid}`}
              onBlur={(e) => e.target.value && e.target.value !== inst.start_tid.slice(0, 5) && spara({ start_tid: e.target.value })}
              className="bg-white text-slate-900 border border-slate-300 rounded-lg px-2 py-1 text-sm" />
            och
            <input type="time" defaultValue={inst.slut_tid.slice(0, 5)} key={`e${inst.slut_tid}`}
              onBlur={(e) => e.target.value && e.target.value !== inst.slut_tid.slice(0, 5) && spara({ slut_tid: e.target.value })}
              className="bg-white text-slate-900 border border-slate-300 rounded-lg px-2 py-1 text-sm" />
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={inst.bara_vardagar} onChange={(e) => spara({ bara_vardagar: e.target.checked })} />
            bara vardagar
          </label>
          <span className="text-xs text-slate-500">≈ {perDag} mejl per dag</span>
        </div>
      </section>

      {/* Mejlet */}
      <section className="bg-white rounded-xl border border-slate-200 p-4">
        <h2 className="text-sm font-semibold text-slate-900 mb-1">Mejlet</h2>
        <p className="text-xs text-slate-500 mb-3">
          Skriv <code className="bg-slate-100 px-1 rounded">{'{fornamn}'}</code> där förnamnet ska stå, till exempel ”Hej {'{fornamn}'},”. Saknas förnamnet blir det ”Hej,”.
          Skriv hälsningen och ditt namn sist i texten, som i ett vanligt mejl. Inget läggs till. Skriv gärna en rad om att de kan svara ”nej tack” om de inte vill höra mer.
        </p>
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="space-y-2">
            <input value={amne} onChange={(e) => setAmne(e.target.value)} placeholder="Ämne"
              className="w-full bg-white text-slate-900 placeholder:text-slate-400 border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={14} placeholder={'Hej {fornamn},\n\n…\n\nMed vänliga hälsningar,\nErik'}
              className="w-full bg-white text-slate-900 placeholder:text-slate-400 border border-slate-300 rounded-lg px-3 py-2 text-sm leading-6 focus:outline-none focus:border-blue-500" />
            <div className="flex flex-wrap items-center gap-2">
              <button onClick={() => spara({ amne, text }, 'Texten är sparad.')} disabled={!textAndrad || !!upptagen}
                className="px-3 py-1.5 text-sm font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40">
                Spara texten
              </button>
              {textAndrad && <span className="text-xs text-amber-700">Ändringarna är inte sparade</span>}
              <span className="flex-1" />
              <input value={testTill} onChange={(e) => setTestTill(e.target.value)}
                className="w-56 bg-white text-slate-900 border border-slate-300 rounded-lg px-2 py-1.5 text-sm" />
              <button onClick={() => gor('test', async () => { await post({ action: 'test', till: testTill, amne, text }); return `Testmejlet är skickat till ${testTill}.`; })}
                disabled={!!upptagen || !amne.trim() || !text.trim()}
                className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40">
                {upptagen === 'test' ? 'Skickar…' : 'Skicka testmejl'}
              </button>
            </div>
          </div>
          <div className="border border-slate-200 rounded-lg overflow-hidden flex flex-col min-h-[320px]">
            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
              <span className="text-slate-400">Ämne: </span>{forhand?.subject || amne || '—'}
              <span className="text-slate-400"> · Förhandsvisning till ”Anna Svensson”</span>
            </div>
            {forhand ? <iframe title="Förhandsvisning" srcDoc={forhand.html} sandbox="" className="flex-1 w-full bg-white" />
              : <p className="p-4 text-sm text-slate-400">Skriv texten så syns mejlet här.</p>}
          </div>
        </div>
      </section>

      {/* Uppföljning */}
      <section className="bg-white rounded-xl border border-slate-200 p-4">
        <div className="flex flex-wrap items-center gap-3 mb-3">
          <div className="mr-auto">
            <h2 className="text-sm font-semibold text-slate-900">Öppnat men inte svarat</h2>
            <p className="text-xs text-slate-500">De som klickat står först. Lägg dem i ringlistan så ringer ni upp.</p>
          </div>
          <button disabled={!valda.size || !!upptagen}
            onClick={() => gor('ringlistan', async () => {
              const d = await post({ action: 'ringlistan', ids: [...valda] });
              setValda(new Set());
              return `${d.tillagda} lades i ringlistan${d.fanns ? `, ${d.fanns} fanns där redan` : ''}.`;
            })}
            className="px-3 py-1.5 text-sm font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40">
            Till ringlistan{valda.size ? ` (${valda.size})` : ''}
          </button>
        </div>
        {data.uppfoljning.length === 0 ? <p className="text-sm text-slate-400">Ingen än.</p> : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                <th className="py-1.5 w-8">
                  <input type="checkbox" checked={allaValda}
                    onChange={() => setValda(allaValda ? new Set() : new Set(data.uppfoljning.map((u) => u.id)))} />
                </th>
                <th className="py-1.5">Namn</th><th>Mejl</th><th>Telefon</th><th>Ort</th><th>Öppnade</th><th>Klickade</th>
              </tr>
            </thead>
            <tbody>
              {data.uppfoljning.map((u) => (
                <tr key={u.id} className="border-b border-slate-100 last:border-0">
                  <td className="py-1.5">
                    <input type="checkbox" checked={valda.has(u.id)}
                      onChange={() => setValda((v) => { const n = new Set(v); if (n.has(u.id)) n.delete(u.id); else n.add(u.id); return n; })} />
                  </td>
                  <td className="py-1.5 text-slate-900">{u.namn ?? '—'}</td>
                  <td className="text-slate-600">{u.email}</td>
                  <td className="text-slate-600 tabular-nums">{u.telefon ?? ''}</td>
                  <td className="text-slate-600">{u.ort ?? ''}</td>
                  <td className="text-slate-500">{kort(u.oppnad_at)}</td>
                  <td className="text-slate-500">{u.klickad_at ? kort(u.klickad_at) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {data.fel.length > 0 && (
        <section className="bg-white rounded-xl border border-amber-200 p-4">
          <h2 className="text-sm font-semibold text-slate-900 mb-2">Gick inte att skicka</h2>
          <ul className="space-y-1.5 text-sm">
            {data.fel.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2">
                <span className="text-slate-900">{r.email}</span>
                <span className="text-xs text-slate-500 flex-1">{r.fel}{r.status === 'vantar' ? ' (försöks igen när utskicket startas)' : ''}</span>
                {r.status === 'fel' && (
                  <button onClick={() => gor('igen', async () => { await post({ action: 'forsok-igen', id: r.id }); })}
                    className="text-xs text-blue-700 hover:underline">Försök igen</button>
                )}
                <button onClick={() => gor('bort', async () => {
                  const res = await fetch('/api/admin/kampanj/mottagare', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'ta-bort', id: r.id }) });
                  const d = await res.json().catch(() => ({}));
                  if (!res.ok || d.error) throw new Error(d.error || 'Något gick fel');
                })}
                  className="text-xs text-slate-500 hover:underline">Ta bort</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Mottagare version={version} onAndrat={() => ladda()} />
    </div>
  );
}
