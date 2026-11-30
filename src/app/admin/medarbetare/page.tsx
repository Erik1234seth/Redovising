'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import MarkdownMessage from '@/components/MarkdownMessage';

/**
 * AI-medarbetaren (@/lib/agent). Chatten är sidan; det den skrivit ner
 * (anteckningar och ärenden), förslag att godkänna och körningarna öppnas i en
 * panel från höger. Mejl och sms den skriver hamnar i inkorgen som utkast.
 */

type Panel = 'anteckningar' | 'godkann' | 'korningar';

interface Chatt { id: string; session_id: string; titel: string | null; senast_at: string }
interface Rad { id: string; vem: 'vi' | 'medarbetaren' | 'verktyg'; text: string; tid: string | null }
interface Forslag {
  id: string; underlag_id: string; atgard: string; data: { ny_underlag_id?: string; ar?: number } | null;
  motivering: string | null; person_namn: string | null; person_key: string | null; status: string; fel: string | null;
  created_at: string; beslutad_at: string | null;
}
interface Fil { namn: string; inkom: string; sortering: string | null; ar: number | null; bokfort: boolean; lank: string | null }
interface Jobb {
  id: string; typ: string; person_key: string | null; status: string; fel: string | null; sammanfattning: string | null;
  kostnad_usd: number | null; created_at: string; klar_at: string | null;
}
interface Anrop { event_id: string; namn: string; indata: unknown; resultat: string | null; fel: boolean; created_at: string }
interface Arende {
  id: string; titel: string; beskrivning: string | null; datum: string | null; person_key: string | null; person_namn: string | null;
  kalla: string | null; ai_motivering: string | null; klar_at: string | null; created_at: string;
}
interface Anteckning { id: string; text: string; omfang: string; email: string | null; telefon: string | null; person_namn: string | null; created_at: string }

const TID = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const DAG = new Intl.DateTimeFormat('sv-SE', { weekday: 'short', day: 'numeric', month: 'short' });
const tid = (s: string | null) => (s ? TID.format(new Date(s)) : '');
const dag = (s: string) => DAG.format(new Date(`${s}T12:00:00`));
/** För förhandsraden: utan stjärnor, brädgårdar och citattecken från markdown. */
const utanMarkdown = (t: string) => t.replace(/[*#>`_]+/g, '').replace(/\s+/g, ' ').trim();

const VERKTYG: Record<string, string> = {
  sql_las: 'läste i databasen', kund: 'läste kunden', meddelanden: 'läste meddelandena', mejl: 'läste mejlet',
  flode: 'läste Flöde', kundoversikt: 'läste kundöversikten', sok_kunskap: 'sökte i kunskapsbasen',
  arende: 'ändrade ett ärende', anteckna: 'antecknade', ta_bort_anteckning: 'tog bort en anteckning',
  markera_ny_info: 'markerade ny info i Flöde', skriv_mejl: 'skrev ett mejl', skriv_sms: 'skrev ett sms',
  foresla_underlagsandring: 'föreslog en ändring av underlag',
};

const ATGARD: Record<string, string> = {
  till_ovrigt: 'Flytta till övriga filer',
  till_underlag: 'Flytta tillbaka till underlagen',
  byt_fil: 'Byt ut filen',
  andra_ar: 'Byt räkenskapsår',
  ta_bort: 'Ta bort underlaget',
};

const TYP: Record<string, string> = { mejl: 'Mejl', sms: 'Sms', underlag: 'Underlag', morgon: 'Morgonrunda', chatt: 'Chatt', manuell: 'Manuell' };

const FORSLAG_FRAGOR = [
  'Vilka kunder har inte lagt in oss som deklarationsombud?',
  'Vad behöver vi göra den här veckan?',
  'Skriv en påminnelse om underlaget till alla med momsdeadline i december.',
  'Vad har hänt med Anna sedan i fredags?',
];

const PANEL_NAMN: Record<Panel, string> = { anteckningar: 'Anteckningar', godkann: 'Att godkänna', korningar: 'Körningar' };

export default function MedarbetarePage() {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [antalForslag, setAntalForslag] = useState(0);
  const [historik, setHistorik] = useState(false);

  const [chattar, setChattar] = useState<Chatt[]>([]);
  const [pa, setPa] = useState(true);
  const [session, setSession] = useState<string | null>(null);
  const [rader, setRader] = useState<Rad[]>([]);
  const [arbetar, setArbetar] = useState(false);
  const [text, setText] = useState('');
  const [fel, setFel] = useState('');
  const [skickar, setSkickar] = useState(false);
  const slut = useRef<HTMLDivElement>(null);
  const falt = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    fetch('/api/admin/agent/forslag').then((r) => r.json()).then((d) => setAntalForslag(d.vantar?.length ?? 0)).catch(() => {});
  }, [panel]);

  const hamtaChattar = useCallback(() => {
    fetch('/api/admin/agent/chatt').then((r) => r.json()).then((d) => {
      if (d.error) setFel(d.error);
      else { setChattar(d.chattar); setPa(d.pa); }
    }).catch(() => setFel('Kunde inte hämta chattarna'));
  }, []);
  useEffect(hamtaChattar, [hamtaChattar]);

  const hamtaRader = useCallback(async (s: string) => {
    const d = await fetch(`/api/admin/agent/chatt?session=${encodeURIComponent(s)}`).then((r) => r.json()).catch(() => null);
    if (!d || d.error) { setFel(d?.error || 'Kunde inte hämta chatten'); return false; }
    setRader(d.rader);
    setArbetar(d.arbetar);
    if (d.fel) setFel(`Medarbetaren stannade: ${d.fel}`);
    return d.arbetar as boolean;
  }, []);

  // Fråga varannan sekund medan medarbetaren arbetar
  useEffect(() => {
    if (!session) return;
    let aktiv = true;
    let timer: ReturnType<typeof setTimeout>;
    const kor = async () => {
      const igen = await hamtaRader(session);
      if (aktiv && igen) timer = setTimeout(kor, 2000);
    };
    kor();
    return () => { aktiv = false; clearTimeout(timer); };
  }, [session, hamtaRader, skickar]);

  useEffect(() => { slut.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [rader.length, arbetar]);

  // Fältet växer med texten, upp till en bit
  useEffect(() => {
    const el = falt.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [text]);

  const skicka = async (fran?: string) => {
    const t = (fran ?? text).trim();
    if (!t || skickar || arbetar) return;
    setFel('');
    setSkickar(true);
    setRader((r) => [...r, { id: `ny-${Date.now()}`, vem: 'vi', text: t, tid: new Date().toISOString() }]);
    setArbetar(true);
    setText('');
    const res = await fetch('/api/admin/agent/chatt', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: t, session }),
    }).catch(() => null);
    const d = await res?.json().catch(() => ({}));
    if (!res?.ok) {
      setFel(d?.error || 'Kunde inte skicka');
      setArbetar(false);
      setText(t);
    } else if (!session) {
      setSession(d.session);
      hamtaChattar();
    }
    setSkickar(false);
  };

  const oppna = (s: string | null) => {
    setSession(s); setRader([]); setFel(''); setArbetar(false); setHistorik(false);
    setTimeout(() => falt.current?.focus(), 0);
  };

  const tom = !rader.length && !arbetar;
  const titel = session ? chattar.find((c) => c.session_id === session)?.titel || 'Chatt' : 'Ny chatt';

  const inmatning = (
    <div className="w-full">
      <div className="flex items-end gap-2 bg-white border border-slate-200 rounded-3xl shadow-sm px-4 py-3 focus-within:border-slate-300 focus-within:shadow-md transition">
        <textarea ref={falt} value={text} onChange={(e) => setText(e.target.value)} rows={1} disabled={!pa} autoFocus
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); skicka(); } }}
          placeholder={pa ? 'Skriv till medarbetaren…' : 'Medarbetaren är inte påslagen'}
          className="flex-1 resize-none bg-transparent text-[15px] leading-6 text-slate-900 placeholder:text-slate-400 focus:outline-none py-1 max-h-[220px]" />
        <button onClick={() => skicka()} disabled={!text.trim() || skickar || arbetar || !pa} aria-label="Skicka"
          className="shrink-0 w-9 h-9 rounded-full bg-slate-900 hover:bg-slate-700 disabled:bg-slate-200 text-white flex items-center justify-center transition">
          <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
            <path d="M10 16V4M5 9l5-5 5 5" />
          </svg>
        </button>
      </div>
    </div>
  );

  return (
    <div className="h-[calc(100dvh-3.5rem-1px)] flex bg-white">
      {/* Chatthistorik — på mobil en låda över chatten */}
      {historik && <div className="fixed inset-0 top-14 z-30 bg-slate-900/20 md:hidden" onClick={() => setHistorik(false)} />}
      <aside className={`${historik ? 'flex' : 'hidden'} md:flex flex-col w-64 max-w-[85vw] shrink-0 border-r border-slate-100 bg-slate-50 md:bg-slate-50/60 fixed md:static top-14 bottom-0 left-0 z-30 shadow-xl md:shadow-none`}>
        <div className="p-3">
          <button onClick={() => oppna(null)}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-medium text-slate-800 hover:bg-white hover:shadow-sm border border-transparent hover:border-slate-200 transition">
            <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M10 4v12M4 10h12" /></svg>
            Ny chatt
          </button>
        </div>
        <p className="px-5 pt-2 pb-1 text-[11px] font-medium text-slate-400">Tidigare</p>
        <ul className="flex-1 overflow-y-auto px-3 pb-3 space-y-0.5">
          {chattar.map((c) => (
            <li key={c.id}>
              <button onClick={() => oppna(c.session_id)}
                className={`w-full text-left px-3 py-2 rounded-lg text-sm transition ${session === c.session_id ? 'bg-white shadow-sm text-slate-900' : 'text-slate-600 hover:bg-white/70'}`}>
                <span className="block truncate">{c.titel || 'Chatt'}</span>
                <span className="block text-[11px] text-slate-400">{tid(c.senast_at)}</span>
              </button>
            </li>
          ))}
          {!chattar.length && <li className="px-3 py-2 text-xs text-slate-400">Inga chattar än</li>}
        </ul>
      </aside>

      {/* Chatten */}
      <section className="flex-1 min-w-0 flex flex-col relative">
        <header className="h-12 shrink-0 flex items-center gap-1 sm:gap-2 px-2 sm:px-4">
          <button onClick={() => setHistorik((h) => !h)} className="md:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100" aria-label="Chattar">
            <svg viewBox="0 0 20 20" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><path d="M3 6h14M3 10h14M3 14h14" /></svg>
          </button>
          {/* Titeln får inte plats bredvid knapparna på mobil */}
          <span className="text-sm text-slate-500 truncate mr-auto min-w-0"><span className="hidden sm:inline">{tom ? '' : titel}</span></span>
          {(['anteckningar', 'godkann', 'korningar'] as Panel[]).map((p) => (
            <button key={p} onClick={() => setPanel(panel === p ? null : p)}
              className={`shrink-0 whitespace-nowrap px-2 sm:px-3 py-1.5 rounded-lg text-[13px] transition ${panel === p ? 'bg-slate-100 text-slate-900' : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'}`}>
              {PANEL_NAMN[p]}
              {p === 'godkann' && antalForslag > 0 && (
                <span className="ml-1.5 px-1.5 rounded-full text-[10px] font-bold bg-slate-900 text-white tabular-nums">{antalForslag}</span>
              )}
            </button>
          ))}
        </header>

        {tom ? (
          <div className="flex-1 overflow-y-auto flex flex-col items-center justify-center px-4 pb-16">
            <div className="w-full max-w-3xl">
              <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 text-center mb-2">Vad ska vi ta tag i?</h1>
              <p className="text-center text-slate-500 mb-8">
                {pa ? 'Medarbetaren kan läsa allt om kunderna, skriva utkast och hålla koll på ärendena.' : 'Medarbetaren behöver AGENT_AI=på, AGENT_ID och AGENT_ENV_ID.'}
              </p>
              {inmatning}
              {pa && (
                <div className="grid sm:grid-cols-2 gap-2 mt-4">
                  {FORSLAG_FRAGOR.map((f) => (
                    <button key={f} onClick={() => skicka(f)}
                      className="text-left text-sm text-slate-600 px-4 py-3 rounded-2xl border border-slate-200 hover:bg-slate-50 hover:text-slate-900 transition">
                      {f}
                    </button>
                  ))}
                </div>
              )}
              {fel && <p className="text-sm text-slate-600 mt-4 text-center">{fel}</p>}
            </div>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto px-4">
              <div className="max-w-3xl mx-auto py-6 space-y-6">
                {rader.map((r) => r.vem === 'verktyg'
                  ? (
                    <p key={r.id} className="flex items-center gap-2 text-xs text-slate-400 -my-3">
                      <span className="w-1 h-1 rounded-full bg-slate-300" />{VERKTYG[r.text] ?? r.text}
                    </p>
                  )
                  : r.vem === 'vi'
                    ? (
                      <div key={r.id} className="flex justify-end">
                        <div className="max-w-[85%] sm:max-w-[80%] rounded-3xl px-4 sm:px-5 py-3 bg-slate-100 text-slate-900 text-[15px] leading-7 whitespace-pre-wrap">{r.text}</div>
                      </div>
                    )
                    : (
                      <div key={r.id} className="text-[15px] leading-7 text-slate-800 [&_p]:my-2 [&_ul]:my-2 [&_ol]:my-2">
                        <MarkdownMessage content={r.text} />
                      </div>
                    ))}
                {arbetar && (
                  <div className="flex items-center gap-1.5 h-6" aria-label="Medarbetaren arbetar">
                    {[0, 150, 300].map((d) => (
                      <span key={d} className="w-2 h-2 rounded-full bg-slate-300 animate-bounce" style={{ animationDelay: `${d}ms` }} />
                    ))}
                  </div>
                )}
                {fel && <p className="text-sm text-slate-600">{fel}</p>}
                <div ref={slut} />
              </div>
            </div>
            <div className="shrink-0 px-3 sm:px-4 pb-3 sm:pb-5 pt-2">
              <div className="max-w-3xl mx-auto">
                {inmatning}
                <p className="text-[11px] text-slate-400 text-center mt-2">Mejl och sms blir utkast i inkorgen tills ni slår på att den skickar själv.</p>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Sidopanel */}
      {panel && (
        <>
          <div className="fixed inset-0 top-14 z-40 bg-slate-900/10 xl:hidden" onClick={() => setPanel(null)} />
          <aside className="fixed xl:static right-0 top-14 bottom-0 z-50 w-full sm:w-[460px] shrink-0 bg-slate-50 border-l border-slate-200 flex flex-col shadow-xl xl:shadow-none">
            <div className="h-12 shrink-0 flex items-center px-5 border-b border-slate-200 bg-white">
              <h2 className="text-sm font-semibold text-slate-900 mr-auto">{PANEL_NAMN[panel]}</h2>
              <button onClick={() => setPanel(null)} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100" aria-label="Stäng">
                <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M5 5l10 10M15 5L5 15" /></svg>
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 sm:p-5">
              {panel === 'anteckningar' && <AnteckningarPanel />}
              {panel === 'godkann' && <GodkannPanel onAndrat={setAntalForslag} />}
              {panel === 'korningar' && <KorningarPanel />}
            </div>
          </aside>
        </>
      )}
    </div>
  );
}

// ---------- Anteckningar ----------

function Rubrik({ children }: { children: React.ReactNode }) {
  return <h3 className="text-[11px] font-semibold uppercase tracking-widest text-slate-400 mb-2 mt-6 first:mt-0">{children}</h3>;
}

function AnteckningarPanel() {
  const [data, setData] = useState<{ oppna: Arende[]; klara: Arende[]; anteckningar: Anteckning[] } | null>(null);
  const [fel, setFel] = useState('');
  const [ny, setNy] = useState('');
  const [oppen, setOppen] = useState<string | null>(null);

  const hamta = useCallback(() => {
    fetch('/api/admin/agent/anteckningar').then((r) => r.json()).then((d) => {
      if (d.error) setFel(d.error); else setData(d);
    }).catch(() => setFel('Kunde inte hämta anteckningarna'));
  }, []);
  useEffect(hamta, [hamta]);

  const post = async (body: Record<string, unknown>) => {
    setFel('');
    const res = await fetch('/api/admin/agent/anteckningar', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }).catch(() => null);
    const d = await res?.json().catch(() => ({}));
    if (!res?.ok) setFel(d?.error || 'Det gick inte');
    hamta();
    return !!res?.ok;
  };

  if (fel && !data) return <p className="text-sm text-slate-600">{fel}</p>;
  if (!data) return <p className="text-sm text-slate-400">Hämtar…</p>;

  const idag = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' });
  const nu = data.oppna.filter((a) => a.datum && a.datum <= idag);
  const sen = data.oppna.filter((a) => a.datum && a.datum > idag);
  const utan = data.oppna.filter((a) => !a.datum);
  const generella = data.anteckningar.filter((a) => a.omfang === 'generell');
  const perKund = data.anteckningar.filter((a) => a.omfang !== 'generell');

  const ArendeRad = ({ a }: { a: Arende }) => (
    <li>
      <button onClick={() => setOppen(oppen === a.id ? null : a.id)} className="w-full text-left px-4 py-3 hover:bg-slate-50/80">
        <div className="flex items-start gap-2">
          <span className="flex-1 min-w-0 text-sm text-slate-800">{a.titel}</span>
          {a.datum && <span className="text-[11px] text-slate-400 shrink-0 mt-0.5">{dag(a.datum)}</span>}
        </div>
        <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-400">
          {a.person_namn && <span className="truncate">{a.person_namn}</span>}
          {a.kalla === 'agent' && <span className="px-1.5 rounded bg-slate-100 text-slate-500">Medarbetaren</span>}
        </div>
      </button>
      {oppen === a.id && (a.beskrivning || a.ai_motivering) && (
        <div className="px-4 pb-3 text-sm text-slate-600 space-y-1.5 whitespace-pre-wrap">
          {a.beskrivning && <p>{a.beskrivning}</p>}
          {a.ai_motivering && <p className="text-slate-500 italic">{a.ai_motivering}</p>}
        </div>
      )}
    </li>
  );

  const Lista = ({ rader }: { rader: Arende[] }) => (
    <ul className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
      {rader.map((a) => <ArendeRad key={a.id} a={a} />)}
    </ul>
  );

  const AnteckningRad = ({ a }: { a: Anteckning }) => (
    <li className="group px-4 py-3 flex gap-3">
      <div className="flex-1 min-w-0">
        <p className="text-sm text-slate-800 whitespace-pre-wrap">{a.text}</p>
        <p className="text-[11px] text-slate-400 mt-0.5">{a.omfang === 'generell' ? '' : `${a.person_namn || a.email || a.telefon} · `}{tid(a.created_at)}</p>
      </div>
      <button onClick={() => post({ action: 'bort', id: a.id })} aria-label="Ta bort"
        className="opacity-0 group-hover:opacity-100 shrink-0 self-start p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition">
        <svg viewBox="0 0 20 20" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M5 5l10 10M15 5L5 15" /></svg>
      </button>
    </li>
  );

  return (
    <div>
      <p className="text-sm text-slate-500 mb-5">
        Det här läser medarbetaren innan den svarar: minnesanteckningarna följer med i allt den gör, och ärendena är dess att-göra-lista.
      </p>
      {fel && <p className="text-sm text-slate-600 mb-4">{fel}</p>}

      <Rubrik>Att minnas</Rubrik>
      <ul className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
        {generella.map((a) => <AnteckningRad key={a.id} a={a} />)}
        <li className="px-4 py-2.5">
          <form onSubmit={async (e) => { e.preventDefault(); if (ny.trim() && await post({ action: 'ny', text: ny })) setNy(''); }}>
            <input value={ny} onChange={(e) => setNy(e.target.value)} placeholder="Lägg till något den alltid ska veta…"
              className="w-full text-sm bg-transparent text-slate-800 placeholder:text-slate-400 focus:outline-none" />
          </form>
        </li>
      </ul>

      {!!perKund.length && (
        <>
          <Rubrik>Om kunder</Rubrik>
          <ul className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
            {perKund.map((a) => <AnteckningRad key={a.id} a={a} />)}
          </ul>
        </>
      )}

      <Rubrik>Att göra nu · {nu.length}</Rubrik>
      {nu.length ? <Lista rader={nu} /> : <p className="text-sm text-slate-400">Inget just nu.</p>}

      {!!sen.length && (<><Rubrik>Kommande · {sen.length}</Rubrik><Lista rader={sen} /></>)}
      {!!utan.length && (<><Rubrik>Utan datum · {utan.length}</Rubrik><Lista rader={utan} /></>)}

      {!!data.klara.length && (
        <>
          <Rubrik>Avklarat senaste veckan</Rubrik>
          <ul className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
            {data.klara.map((a) => (
              <li key={a.id} className="px-4 py-3">
                <p className="text-sm text-slate-500 line-through decoration-slate-300">{a.titel}</p>
                {a.ai_motivering && <p className="text-[12px] text-slate-500 mt-0.5">{a.ai_motivering}</p>}
                <p className="text-[11px] text-slate-400 mt-0.5">{a.person_namn ? `${a.person_namn} · ` : ''}{tid(a.klar_at)}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

// ---------- Godkänn ----------

function GodkannPanel({ onAndrat }: { onAndrat: (antal: number) => void }) {
  const [vantar, setVantar] = useState<Forslag[] | null>(null);
  const [beslutade, setBeslutade] = useState<Forslag[]>([]);
  const [filer, setFiler] = useState<Record<string, Fil>>({});
  const [fel, setFel] = useState('');
  const [upptagen, setUpptagen] = useState<string | null>(null);

  const hamta = useCallback(() => {
    fetch('/api/admin/agent/forslag').then((r) => r.json()).then((d) => {
      if (d.error) { setFel(d.error); return; }
      setVantar(d.vantar); setBeslutade(d.beslutade); setFiler(d.filer); onAndrat(d.vantar.length);
    }).catch(() => setFel('Kunde inte hämta förslagen'));
  }, [onAndrat]);
  useEffect(hamta, [hamta]);

  const besluta = async (id: string, beslut: 'godkann' | 'avsla') => {
    setFel('');
    setUpptagen(id);
    const res = await fetch('/api/admin/agent/forslag', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, beslut }),
    }).catch(() => null);
    const d = await res?.json().catch(() => ({}));
    if (!res?.ok) setFel(d?.error || 'Det gick inte');
    setUpptagen(null);
    hamta();
  };

  const FilLank = ({ id }: { id?: string }) => {
    const f = id ? filer[id] : undefined;
    if (!f) return <span className="text-slate-400">(borttaget underlag)</span>;
    return (
      <span>
        {f.lank ? <a href={f.lank} target="_blank" rel="noreferrer" className="text-blue-700 hover:underline">{f.namn}</a> : f.namn}
        <span className="text-slate-400"> · inkom {f.inkom}{f.ar ? ` · år ${f.ar}` : ''}{f.sortering === 'ovrigt' ? ' · övrig fil' : ''}</span>
        {f.bokfort && <span className="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">redan bokfört</span>}
      </span>
    );
  };

  return (
    <div>
      <p className="text-sm text-slate-500 mb-5">Ändringar av underlag gör medarbetaren aldrig själv. De väntar här tills någon av er säger ja.</p>
      {fel && <p className="text-slate-600 text-sm mb-4">{fel}</p>}
      {!vantar && !fel && <p className="text-slate-400 text-sm">Hämtar…</p>}
      {vantar && !vantar.length && <p className="text-slate-400 text-sm mb-6">Inga förslag väntar.</p>}
      {!!vantar?.length && (
        <ul className="space-y-3 mb-8">
          {vantar.map((f) => (
            <li key={f.id} className="bg-white border border-slate-200 rounded-xl p-4 text-sm space-y-1.5">
              <p className="font-medium text-slate-900">
                {ATGARD[f.atgard] ?? f.atgard}{f.atgard === 'andra_ar' && f.data?.ar ? ` till ${f.data.ar}` : ''}
              </p>
              <p className="text-slate-500">{f.person_namn || f.person_key} · {tid(f.created_at)}</p>
              <p><FilLank id={f.underlag_id} /></p>
              {f.atgard === 'byt_fil' && <p className="text-slate-600">Ersätts av: <FilLank id={f.data?.ny_underlag_id} /></p>}
              {f.motivering && <p className="text-slate-600">{f.motivering}</p>}
              <div className="flex gap-2 pt-2">
                <button onClick={() => besluta(f.id, 'godkann')} disabled={upptagen === f.id}
                  className="px-3 py-1.5 text-sm rounded-lg bg-slate-900 hover:bg-slate-700 text-white font-medium disabled:opacity-40">
                  Godkänn
                </button>
                <button onClick={() => besluta(f.id, 'avsla')} disabled={upptagen === f.id}
                  className="px-3 py-1.5 text-sm rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40">
                  Avslå
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {!!beslutade.length && (
        <>
          <Rubrik>Senast avgjorda</Rubrik>
          <ul className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {beslutade.map((f) => (
              <li key={f.id} className="px-4 py-2.5 text-sm">
                <p className="text-slate-700 truncate">{ATGARD[f.atgard] ?? f.atgard} · {f.person_namn || f.person_key}</p>
                <p className="text-[11px] text-slate-400">
                  {f.status === 'godkand' ? 'Godkänt' : f.status === 'avslagen' ? 'Avslaget' : 'Gick inte'} {tid(f.beslutad_at)}
                  {f.fel && ` · ${f.fel}`}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

// ---------- Körningar ----------

function KorningarPanel() {
  const [jobb, setJobb] = useState<Jobb[] | null>(null);
  const [kostnad, setKostnad] = useState(0);
  const [info, setInfo] = useState<{ pa: boolean; skickar: boolean } | null>(null);
  const [oppen, setOppen] = useState<string | null>(null);
  const [anrop, setAnrop] = useState<{ anrop: Anrop[]; lank: string | null } | null>(null);
  const [fel, setFel] = useState('');
  const [meddelande, setMeddelande] = useState('');

  const hamta = useCallback(() => {
    fetch('/api/admin/agent/korningar').then((r) => r.json()).then((d) => {
      if (d.error) { setFel(d.error); return; }
      setJobb(d.jobb); setKostnad(d.kostnad30d); setInfo({ pa: d.pa, skickar: d.skickar });
    }).catch(() => setFel('Kunde inte hämta körningarna'));
  }, []);
  useEffect(hamta, [hamta]);

  const visa = async (id: string) => {
    if (oppen === id) { setOppen(null); return; }
    setOppen(id);
    setAnrop(null);
    const d = await fetch(`/api/admin/agent/korningar?id=${id}`).then((r) => r.json()).catch(() => null);
    setAnrop(d && !d.error ? d : { anrop: [], lank: null });
  };

  const gor = async (action: 'kor' | 'morgon') => {
    setMeddelande('');
    const res = await fetch('/api/admin/agent/korningar', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }),
    }).catch(() => null);
    const d = await res?.json().catch(() => ({}));
    setMeddelande(res?.ok ? (action === 'morgon' ? 'Morgonrundan startar om ungefär en minut.' : 'Kön körs.') : d?.error || 'Det gick inte');
    setTimeout(hamta, 1500);
  };

  return (
    <div>
      {info && (
        <p className="text-sm text-slate-500 mb-3">
          {info.pa ? 'Påslagen' : 'Avstängd'} · {info.skickar ? 'skickar själv' : 'allt blir utkast'} · {kostnad.toFixed(2)} USD senaste 30 dagarna
        </p>
      )}
      <div className="flex gap-2 mb-5">
        <button onClick={() => gor('morgon')} className="px-3 py-1.5 text-sm rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50">Starta morgonrunda</button>
        <button onClick={() => gor('kor')} className="px-3 py-1.5 text-sm rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50">Kör kön nu</button>
      </div>
      {meddelande && <p className="text-sm text-slate-600 mb-4">{meddelande}</p>}
      {fel && <p className="text-slate-600 text-sm mb-4">{fel}</p>}
      {!jobb && !fel && <p className="text-slate-400 text-sm">Hämtar…</p>}
      {jobb && !jobb.length && <p className="text-slate-400 text-sm">Inga körningar än.</p>}
      {!!jobb?.length && (
        <ul className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
          {jobb.map((j) => (
            <li key={j.id}>
              <button onClick={() => visa(j.id)} className="w-full text-left px-4 py-3 hover:bg-slate-50/80">
                <div className="flex items-center gap-2 text-sm">
                  <span className="font-medium text-slate-900">{TYP[j.typ] ?? j.typ}</span>
                  {j.person_key && <span className="text-slate-500 truncate">{j.person_key}</span>}
                  <span className="ml-auto text-[11px] text-slate-400 shrink-0">
                    {j.status === 'vantar' ? 'väntar ' : j.status === 'kor' ? 'arbetar… ' : j.status === 'fel' ? 'stannade ' : ''}
                    {tid(j.created_at)}{j.kostnad_usd != null ? ` · ${Number(j.kostnad_usd).toFixed(2)} $` : ''}
                  </span>
                </div>
                {j.sammanfattning && <p className="text-sm text-slate-600 mt-1 line-clamp-2">{utanMarkdown(j.sammanfattning)}</p>}
                {j.fel && <p className="text-sm text-slate-500 mt-1">{j.fel}</p>}
              </button>
              {oppen === j.id && (
                <div className="px-4 pb-4 text-sm text-slate-800">
                  {j.sammanfattning && (
                    <div className="bg-slate-50 text-slate-800 rounded-lg p-3 mb-3"><MarkdownMessage content={j.sammanfattning} /></div>
                  )}
                  {!anrop && <p className="text-slate-400">Hämtar…</p>}
                  {anrop && !anrop.anrop.length && <p className="text-slate-400">Inga verktygsanrop.</p>}
                  {anrop && !!anrop.anrop.length && (
                    <ol className="space-y-2">
                      {anrop.anrop.map((a) => (
                        <li key={a.event_id}>
                          <details>
                            <summary className={`cursor-pointer ${a.fel ? 'text-slate-500' : 'text-slate-700'}`}>
                              {VERKTYG[a.namn] ?? a.namn} <span className="text-[11px] text-slate-400">{tid(a.created_at)}{a.fel ? ' · fel' : ''}</span>
                            </summary>
                            <pre className="mt-1 text-[11px] text-slate-700 bg-slate-50 rounded p-2 overflow-x-auto whitespace-pre-wrap">{JSON.stringify(a.indata, null, 2)}</pre>
                            {a.resultat && <pre className="mt-1 text-[11px] text-slate-700 bg-slate-50 rounded p-2 overflow-x-auto whitespace-pre-wrap max-h-60">{a.resultat}</pre>}
                          </details>
                        </li>
                      ))}
                    </ol>
                  )}
                  {anrop?.lank && (
                    <a href={anrop.lank} target="_blank" rel="noreferrer" className="inline-block mt-3 text-xs text-blue-700 hover:underline">
                      Hela körningen i Claude Console
                    </a>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
