'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { MomsFil } from '../_momsfil';
import { momsForPeriod } from '@/lib/moms/period';
import { NeBilaga } from '../_ne';
import { PeriodiskSammanstallning } from '../_periodisk';
import { RAKNA_OM } from '../_nav-menu';
import type { AdminVerifikation, BokslutData, InlamningKund, InlamningPeriod, Person } from '@/lib/admin-types';
import type { DeklTyp } from '@/lib/deadlines';
import { tioSiffror, type Kvittens } from '@/lib/kvittens';
import { momsnrFranOrgnr } from '@/lib/momsnr';

/**
 * Inlämning: en kund i taget, som en kortlek. Pappa väljer deklarationstyp,
 * laddar ner filen, lämnar in hos Skatteverket och laddar upp kvittensen här.
 * Kvittensen läses och jämförs med kunden — nummer, deklaration, period och
 * för momsen varje ruta. Stämmer allt sparas den och perioden blir inlämnad;
 * annars får man godkänna den själv. Sedan blir "Gå vidare" grön. Har
 * kunden lämnat in själv kan perioden markeras inlämnad utan kvittens.
 *
 * Kön kommer från /api/admin/inlamning/ko: allt som inte är inlämnat med
 * deadline inom 30 dagar, och det som är försenat. Vald typ ligger i adressen
 * som ?typ=, så att en länk hit kan öppna rätt kö.
 */

const TYPNAMN: Record<DeklTyp, string> = { moms: 'Momsdeklaration', ps: 'Periodisk sammanställning', ne: 'NE-bilaga' };
/** Flikarnas namn på mobil, där de långa inte får plats bredvid varandra. */
const KORTNAMN: Record<DeklTyp, string> = { moms: 'Moms', ps: 'Periodisk', ne: 'NE' };
const ORDNING: DeklTyp[] = ['moms', 'ps', 'ne'];

const SKV: Record<DeklTyp, { text: string; url: string; hur: string }> = {
  moms: {
    text: 'Lämna momsdeklaration',
    url: 'https://www.skatteverket.se/foretag/moms/deklareramoms/lamnamomsdeklarationviafilietjansten.4.2fb39afe18dabf1e4d223cc.html',
    hur: 'Logga in med BankID som ombud, välj "Deklarera via fil" och ladda upp filen. Kontrollera rutorna, skicka in och spara kvittensen som PDF.',
  },
  ps: {
    text: 'Filöverföring',
    url: 'https://www.skatteverket.se/foretag/moms/deklareramoms/periodisksammanstallning/lamnaperiodisksammanstallningmedfiloverforing.4.7eada0316ed67d72822104.html',
    hur: 'Logga in i e-tjänsten Filöverföring med BankID, ladda upp filen och skriv under. Spara kvittensen som PDF.',
  },
  ne: {
    text: 'Filöverföring',
    url: 'https://www.skatteverket.se/foretag/etjansterochblanketter/allaetjanster/tjanster/filoverforing.4.1f604301062bf0c47e8000527.html',
    hur: 'Logga in i e-tjänsten Filöverföring med BankID, ladda upp båda SRU-filerna och skriv under. Spara kvittensen som PDF.',
  },
};

const DAG = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const datum = (d: string) => DAG.format(new Date(`${d}T00:00:00Z`));
const kr = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 0 });

/** En kund och en period i kön. */
type Post = { kund: InlamningKund; period: InlamningPeriod; nyckel: string };

const nyckelFor = (typ: DeklTyp, k: InlamningKund, p: InlamningPeriod) => `${typ}|${k.profileId}|${p.period}`;

function InlamningSida() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const typ = (ORDNING.includes(params.get('typ') as DeklTyp) ? params.get('typ') : 'moms') as DeklTyp;

  const [listor, setListor] = useState<Record<DeklTyp, InlamningKund[]> | null>(null);
  const [fel, setFel] = useState('');
  const [index, setIndex] = useState(0);
  // De som lämnats in medan sidan varit öppen — de stannar kvar i kön som gröna
  const [klara, setKlara] = useState<Set<string>>(new Set());
  const [ut, setUt] = useState<'hoger' | 'vanster' | null>(null);

  useEffect(() => {
    fetch('/api/admin/inlamning/ko').then((r) => r.json()).then((d) => {
      if (d.error) setFel(d.error); else setListor(d.listor);
    }).catch(() => setFel('Kunde inte hämta kön'));
  }, []);

  const kon: Post[] = useMemo(() => {
    const poster = (listor?.[typ] ?? []).flatMap((k) => k.perioder.map((p) => ({ kund: k, period: p, nyckel: nyckelFor(typ, k, p) })));
    // Försenade först, sedan närmast deadline
    return poster.sort((a, b) => Number(b.period.forsenad) - Number(a.period.forsenad) || a.period.deadline.localeCompare(b.period.deadline) || a.kund.namn.localeCompare(b.kund.namn, 'sv'));
  }, [listor, typ]);

  const byttTyp = (t: DeklTyp) => { setIndex(0); router.replace(`${pathname}?typ=${t}`, { scroll: false }); };

  const post = kon[Math.min(index, Math.max(0, kon.length - 1))] ?? null;
  const antalKlara = kon.filter((p) => klara.has(p.nyckel)).length;
  const allaKlara = kon.length > 0 && antalKlara === kon.length;

  /** Byter kort med en svepning: åt höger när kunden är klar, åt vänster när den hoppas över. */
  const svep = useCallback((riktning: 'hoger' | 'vanster', till: number) => {
    setUt(riktning);
    setTimeout(() => { setIndex(till); setUt(null); window.scrollTo({ top: 0, behavior: 'smooth' }); }, 260);
  }, []);

  const nastaEjKlar = (fran: number, klaraNu: Set<string>) => {
    for (let s = 1; s <= kon.length; s++) {
      const j = (fran + s) % kon.length;
      if (!klaraNu.has(kon[j].nyckel)) return j;
    }
    return -1;
  };

  const vidare = () => {
    if (!post || !klara.has(post.nyckel)) return;
    const j = nastaEjKlar(index, klara);
    if (j === -1) svep('hoger', index); else svep('hoger', j);
  };
  const hoppa = () => { if (kon.length > 1) svep('vanster', (index + 1) % kon.length); };
  const bakat = () => { if (index > 0) svep('vanster', index - 1); };

  // Piltangenterna bläddrar, när man inte skriver i ett fält
  useEffect(() => {
    const tangent = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      if (e.key === 'ArrowRight' && index < kon.length - 1) svep('vanster', index + 1);
      if (e.key === 'ArrowLeft' && index > 0) svep('vanster', index - 1);
    };
    window.addEventListener('keydown', tangent);
    return () => window.removeEventListener('keydown', tangent);
  }, [index, kon.length, svep]);

  const markeradKlar = (n: string) => {
    setKlara((s) => new Set(s).add(n));
    window.dispatchEvent(new Event(RAKNA_OM));
  };

  const kvarPerTyp = (t: DeklTyp) => (listor?.[t] ?? []).flatMap((k) => k.perioder.map((p) => nyckelFor(t, k, p))).filter((n) => !klara.has(n)).length;

  return (
    <div className="max-w-4xl mx-auto">
      <div className="flex items-center gap-3 flex-wrap mb-4">
        <h1 className="text-2xl font-bold text-slate-900 mr-auto">Inlämning</h1>
        <div className="flex gap-1 bg-white border border-slate-200 rounded-xl p-1 w-full sm:w-auto">
          {ORDNING.map((t) => {
            const n = listor ? kvarPerTyp(t) : null;
            return (
              <button key={t} onClick={() => byttTyp(t)}
                className={`flex-1 sm:flex-none justify-center whitespace-nowrap px-2 sm:px-3 py-1.5 text-sm rounded-lg transition flex items-center gap-1.5 sm:gap-2 ${typ === t ? 'bg-blue-50 text-blue-700 border border-blue-200 font-medium' : 'text-slate-600 hover:text-slate-900 border border-transparent'}`}>
                <span className="sm:hidden">{KORTNAMN[t]}</span>
                <span className="hidden sm:inline">{TYPNAMN[t]}</span>
                {n !== null && <span className={`min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold leading-5 text-center tabular-nums ${n ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-400'}`}>{n}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {fel && <p className="text-red-600 text-sm">{fel}</p>}
      {!listor && !fel && <p className="text-slate-500 text-sm">Hämtar kön…</p>}

      {listor && !kon.length && (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center">
          <p className="text-slate-900 font-semibold">Inget att lämna in</p>
          <p className="text-slate-500 text-sm mt-1">Ingen {TYPNAMN[typ].toLowerCase()} har deadline inom 30 dagar.</p>
        </div>
      )}

      {listor && kon.length > 0 && (
        <>
          {/* Kortleken: en prick per kund, grön när den är klar */}
          <div className="flex items-center gap-3 mb-3">
            <div className="flex gap-1 flex-wrap">
              {kon.map((p, i) => (
                <button key={p.nyckel} onClick={() => i !== index && svep('vanster', i)} title={`${p.kund.namn} · ${p.period.label}`}
                  className={`h-2.5 rounded-full transition-all ${i === index ? 'w-7' : 'w-2.5'} ${klara.has(p.nyckel) ? 'bg-emerald-500' : p.period.forsenad ? 'bg-red-400' : i === index ? 'bg-slate-700' : 'bg-slate-300 hover:bg-slate-400'}`} />
              ))}
            </div>
            <span className="text-xs text-slate-500 ml-auto tabular-nums">{antalKlara} av {kon.length} inlämnade</span>
          </div>

          {allaKlara ? (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-12 text-center">
              <p className="text-4xl mb-2">✓</p>
              <p className="text-emerald-800 font-semibold text-lg">Alla är inlämnade</p>
              <p className="text-emerald-700 text-sm mt-1">Kvittenserna ligger sparade hos varje kund under Bokföring → Inlämning.</p>
            </div>
          ) : post && (
            <div className="relative">
              {/* Korten under, så att det ser ut som en hög */}
              {kon.length - index > 1 && <div className="absolute inset-x-6 -bottom-3 h-full bg-white border border-slate-200 rounded-2xl" />}
              {kon.length - index > 2 && <div className="absolute inset-x-12 -bottom-6 h-full bg-white/70 border border-slate-200 rounded-2xl" />}
              <div
                key={post.nyckel}
                className={`relative transition-all duration-300 ease-out ${ut === 'hoger' ? 'translate-x-[120%] rotate-6 opacity-0' : ut === 'vanster' ? '-translate-x-[120%] -rotate-6 opacity-0' : 'animate-[kortIn_.25s_ease-out]'}`}
              >
                <Kort
                  typ={typ}
                  post={post}
                  klar={klara.has(post.nyckel)}
                  onKlar={() => markeradKlar(post.nyckel)}
                  plats={`${index + 1} av ${kon.length}`}
                  onVidare={vidare}
                  onHoppa={kon.length > 1 ? hoppa : undefined}
                  onBakat={index > 0 ? bakat : undefined}
                />
              </div>
            </div>
          )}
        </>
      )}
      <style>{'@keyframes kortIn { from { transform: scale(.96) translateY(12px); opacity: .4 } to { transform: none; opacity: 1 } }'}</style>
    </div>
  );
}

type Kontroll = { ok: boolean | null; text: string };

/** Ett kundkort: filen, länken till Skatteverket och kvittensen. */
function Kort({ typ, post, klar, onKlar, plats, onVidare, onHoppa, onBakat }: {
  typ: DeklTyp;
  post: Post;
  klar: boolean;
  onKlar: () => void;
  plats: string;
  onVidare: () => void;
  onHoppa?: () => void;
  onBakat?: () => void;
}) {
  const { kund, period } = post;
  // Profil-id hittar alltid rätt person — profilens mejl är inte alltid personens huvudadress
  const nyckel = kund.profileId;
  const [person, setPerson] = useState<Person | null>(null);
  const [bokslut, setBokslut] = useState<BokslutData | null>(null);
  const [verifikationer, setVerifikationer] = useState<AdminVerifikation[] | null>(null);
  const [fel, setFel] = useState('');

  useEffect(() => {
    const k = encodeURIComponent(nyckel);
    fetch(`/api/admin/people?key=${k}`).then((r) => r.json()).then((d) => {
      if (d.error) setFel(d.error); else { setPerson(d.person); setBokslut(d.bokslut ?? null); }
    }).catch(() => setFel('Kunde inte hämta kunden'));
    fetch(`/api/admin/people?key=${k}&view=verifikationer`).then((r) => r.json()).then((d) => {
      if (d.error) setFel(d.error); else setVerifikationer(d.verifikationer);
    }).catch(() => setFel('Kunde inte hämta verifikationerna'));
  }, [nyckel]);

  // Rutorna som filen har, för att jämföra med kvittensen
  const rutor = useMemo(() => (typ === 'moms' && verifikationer ? momsForPeriod(verifikationer, period.fran, period.tom).rutor : null), [typ, verifikationer, period.fran, period.tom]);
  const orgNr = bokslut?.orgNr ?? kund.orgNr ?? null;
  const momsnr = bokslut?.momsNr ?? momsnrFranOrgnr(orgNr);
  const visatNr = orgNr ? orgNr.replace(/^(\d{2})?(\d{6})-?(\d{4})$/, '$2-$3') : null;

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-lg overflow-hidden">
      <div className="px-4 sm:px-6 pt-5 sm:pt-6 pb-4 flex items-start gap-x-4 gap-y-2 flex-wrap">
        <div className="mr-auto min-w-0 max-w-full">
          <h2 className="text-2xl font-bold text-slate-900 truncate">{kund.namn}</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            {[kund.foretag && kund.foretag !== kund.namn ? kund.foretag : null, visatNr].filter(Boolean).join(' · ')}
            {person?.key && <> · <Link href={`/admin/person/${encodeURIComponent(person.key)}`} className="text-blue-700 hover:underline">Kundkortet</Link></>}
          </p>
        </div>
        <div className="sm:text-right">
          <p className="text-slate-900 font-semibold first-letter:uppercase">{TYPNAMN[typ]} · {period.label}</p>
          <p className="mt-1">
            {klar ? <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800">✓ Inlämnad</span>
              : period.forsenad ? <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-red-100 text-red-700">Försenad · deadline var {datum(period.deadline)}</span>
                : <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">Deadline {datum(period.deadline)}</span>}
          </p>
        </div>
      </div>

      {period.flaggor.length > 0 && (
        <ul className="mx-4 sm:mx-6 mb-4 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5 text-sm text-red-700 space-y-0.5">
          {period.flaggor.map((f) => <li key={f}>● {f}</li>)}
        </ul>
      )}
      {fel && <p className="mx-4 sm:mx-6 mb-4 text-sm text-red-600">{fel}</p>}

      <Steg nr={1} titel="Ladda ner filen" klar={klar}>
        {!verifikationer || !person ? (
          !fel && <p className="text-slate-500 text-sm">Hämtar bokföringen…</p>
        ) : typ === 'moms' ? (
          <MomsFil verifikationer={verifikationer} orgNr={orgNr} momsPeriod={kund.momsPeriod}
            lastPeriod={{ typ: period.periodtyp, ar: period.ar, nr: period.nr }} />
        ) : typ === 'ps' ? (
          <PeriodiskSammanstallning verifikationer={verifikationer} fran={period.fran} tom={period.tom}
            userId={kund.profileId} momsnr={momsnr} namn={kund.namn} telefon={person.phone} epost={person.email}
            markerad={person.periodiskSammanfattning} psPeriod={person.psPeriod ?? null} last={kund.psTyp ?? 'kvartal'} />
        ) : (
          <NeBilaga verifikationer={verifikationer} person={person} data={bokslut} onData={setBokslut} onError={setFel} fastAr={period.ar} />
        )}
      </Steg>

      <Steg nr={2} titel="Lämna in hos Skatteverket" klar={klar}>
        <a href={SKV[typ].url} target="_blank" rel="noreferrer"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-medium text-slate-900">
          Öppna {SKV[typ].text} ↗
        </a>
        <p className="text-xs text-slate-500 mt-2 max-w-xl">{SKV[typ].hur}</p>
      </Steg>

      <Steg nr={3} titel="Ladda upp kvittensen" klar={klar}>
        <KvittensSteg typ={typ} kund={kund} period={period} orgNr={orgNr} rutor={rutor} klar={klar} onKlar={onKlar} />
      </Steg>

      <div className="flex items-center gap-x-3 gap-y-2 px-4 sm:px-6 py-4 bg-slate-50 border-t border-slate-200 flex-wrap">
        <button onClick={onBakat} disabled={!onBakat} className="-ml-3 sm:ml-0 px-3 py-2 text-sm rounded-xl text-slate-600 hover:bg-white hover:text-slate-900 disabled:opacity-30 disabled:hover:bg-transparent">← Föregående</button>
        <span className="text-xs text-slate-400 tabular-nums">Kund {plats}</span>
        {onHoppa && !klar && <button onClick={onHoppa} className="px-3 py-2 text-sm rounded-xl text-slate-600 hover:bg-white hover:text-slate-900">Hoppa över</button>}
        <button onClick={onVidare} disabled={!klar}
          className={`w-full sm:w-auto sm:ml-auto px-6 py-3 rounded-xl text-sm font-bold transition ${klar ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-600/30' : 'bg-slate-200 text-slate-400 cursor-not-allowed'}`}>
          Gå vidare till nästa →
        </button>
      </div>
    </div>
  );
}

function Steg({ nr, titel, klar, children }: { nr: number; titel: string; klar: boolean; children: React.ReactNode }) {
  return (
    <section className="px-4 sm:px-6 py-5 border-t border-slate-100">
      <h3 className="flex items-center gap-2.5 text-base font-semibold text-slate-900 mb-3">
        <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${klar ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-600'}`}>{klar ? '✓' : nr}</span>
        {titel}
      </h3>
      {children}
    </section>
  );
}

/** Jämför kvittensen med kunden och perioden. `null` = gick inte att se. */
function kontrollera(k: Kvittens, typ: DeklTyp, period: InlamningPeriod, orgNr: string | null, rutor: Record<string, number> | null): Kontroll[] {
  if (k.olasbar) return [{ ok: null, text: 'Kvittensen har ingen text att läsa (en bild eller inskannad PDF). Titta på den själv.' }];
  const ut: Kontroll[] = [];
  const nr = tioSiffror(orgNr);
  if (!nr) ut.push({ ok: null, text: 'Kunden saknar organisationsnummer att jämföra med' });
  else if (k.nummer.includes(nr)) ut.push({ ok: true, text: `Organisationsnummer ${nr.slice(0, 6)}-${nr.slice(6)} stämmer` });
  else ut.push({ ok: false, text: k.nummer.length ? `Kvittensen gäller ${k.nummer.map((n) => `${n.slice(0, 6)}-${n.slice(6)}`).join(', ')}, inte ${nr.slice(0, 6)}-${nr.slice(6)}` : 'Hittade inget organisationsnummer i kvittensen' });

  if (k.typ === typ) ut.push({ ok: true, text: `${TYPNAMN[typ]}, rätt deklaration` });
  else ut.push({ ok: k.typ ? false : null, text: k.typ ? `Kvittensen gäller ${TYPNAMN[k.typ].toLowerCase()}, inte ${TYPNAMN[typ].toLowerCase()}` : 'Kunde inte se vilken deklaration kvittensen gäller' });

  if (k.period?.nyckel === period.period) ut.push({ ok: true, text: `Period ${k.period.text.toLowerCase()} stämmer` });
  else ut.push({ ok: k.period ? false : null, text: k.period ? `Kvittensen gäller ${k.period.text.toLowerCase()}, inte ${period.label}` : 'Hittade ingen period i kvittensen' });

  if (typ === 'moms' && !rutor) ut.push({ ok: null, text: 'Beloppen kunde inte jämföras — bokföringen är inte hämtad' });
  if (typ === 'moms' && rutor) {
    const alla = [...new Set([...Object.keys(rutor).filter((r) => rutor[r]), ...Object.keys(k.rutor)])].sort();
    if (!Object.keys(k.rutor).length) ut.push({ ok: null, text: 'Kunde inte läsa beloppen i kvittensen' });
    else {
      // Ruta 49 står som ett positivt belopp även när momsen ska tillbaka
      const fel = alla.filter((r) => Math.round(Math.abs(rutor[r] ?? 0)) !== Math.round(Math.abs(k.rutor[r] ?? 0)));
      if (!fel.length) ut.push({ ok: true, text: `Alla ${alla.length} rutor stämmer med filen (moms ${(rutor['49'] ?? 0) < 0 ? 'att få tillbaka' : 'att betala'} ${kr.format(Math.abs(rutor['49'] ?? 0))} kr)` });
      for (const r of fel) ut.push({ ok: false, text: `Ruta ${r}: kvittensen säger ${kr.format(k.rutor[r] ?? 0)} kr, filen ${kr.format(Math.abs(rutor[r] ?? 0))} kr` });
    }
  }
  if (k.inlamnad) ut.push({ ok: true, text: `Inlämnad ${k.inlamnad}${k.kvittensnummer ? ` · kvittensnummer ${k.kvittensnummer}` : ''}` });
  return ut;
}

function KvittensSteg({ typ, kund, period, orgNr, rutor, klar, onKlar }: {
  typ: DeklTyp;
  kund: InlamningKund;
  period: InlamningPeriod;
  orgNr: string | null;
  rutor: Record<string, number> | null;
  klar: boolean;
  onKlar: () => void;
}) {
  const [fil, setFil] = useState<File | null>(null);
  const [kvittens, setKvittens] = useState<Kvittens | null>(null);
  const [upptagen, setUpptagen] = useState('');
  const [fel, setFel] = useState('');
  const [over, setOver] = useState(false);
  const [sparad, setSparad] = useState<string | null>(null);
  const [utanKvittens, setUtanKvittens] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const kontroller = useMemo(() => (kvittens ? kontrollera(kvittens, typ, period, orgNr, rutor) : []), [kvittens, typ, period, orgNr, rutor]);
  const alltOk = kontroller.length > 0 && kontroller.every((k) => k.ok === true);

  const spara = useCallback(async (f: File) => {
    setUpptagen('Sparar kvittensen…');
    setFel('');
    const form = new FormData();
    form.set('fil', f); form.set('action', 'spara'); form.set('profileId', kund.profileId); form.set('typ', typ); form.set('period', period.period);
    try {
      const res = await fetch('/api/admin/inlamning/kvittens', { method: 'POST', body: form });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Kunde inte spara kvittensen');
      setSparad(d.kvittensNamn);
      onKlar();
    } catch (e) {
      setFel(e instanceof Error ? e.message : 'Kunde inte spara kvittensen');
    } finally {
      setUpptagen('');
    }
  }, [kund.profileId, typ, period.period, onKlar]);

  /** Inlämnad utan att vi har kvittensen, t.ex. när kunden lämnat in själv. */
  const markeraUtanKvittens = async () => {
    setUpptagen('Markerar som inlämnad…');
    setFel('');
    try {
      const res = await fetch('/api/admin/inlamning', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profileId: kund.profileId, typ, period: period.period }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Kunde inte markera som inlämnad');
      setUtanKvittens(true);
      onKlar();
    } catch (e) {
      setFel(e instanceof Error ? e.message : 'Kunde inte markera som inlämnad');
    } finally {
      setUpptagen('');
    }
  };

  const las = async (f: File) => {
    setFil(f); setKvittens(null); setFel(''); setSparad(null);
    setUpptagen('Läser kvittensen…');
    const form = new FormData();
    form.set('fil', f); form.set('action', 'las');
    try {
      const res = await fetch('/api/admin/inlamning/kvittens', { method: 'POST', body: form });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Kunde inte läsa kvittensen');
      setKvittens(d.kvittens);
    } catch (e) {
      setFel(e instanceof Error ? e.message : 'Kunde inte läsa kvittensen');
    } finally {
      setUpptagen('');
    }
  };

  // Stämmer allt sparas den direkt
  const sparadRef = useRef(false);
  useEffect(() => {
    if (alltOk && fil && !klar && !sparadRef.current) { sparadRef.current = true; void spara(fil); }
  }, [alltOk, fil, klar, spara]);

  const valj = (f: File | undefined) => { if (f) { sparadRef.current = false; void las(f); } };

  if (klar && !kvittens) {
    return <p className="text-sm text-emerald-700 font-medium">{utanKvittens ? '✓ Markerad som inlämnad, utan kvittens' : `✓ Kvittensen är sparad${sparad ? `: ${sparad}` : ''}`}</p>;
  }

  return (
    <div>
      {!fil || fel ? (
        <div
          onClick={() => input.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); valj(e.dataTransfer.files?.[0]); }}
          className={`border-2 border-dashed rounded-2xl px-4 sm:px-6 py-8 sm:py-10 text-center cursor-pointer transition ${over ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-300 text-slate-500 hover:border-blue-400 hover:bg-blue-50/50'}`}
        >
          <p className="font-medium text-slate-700">Släpp kvittensen här</p>
          <p className="text-xs mt-1">eller klicka för att välja PDF:en från Skatteverket</p>
        </div>
      ) : (
        <div className="flex items-center gap-3 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm">
          <span>📄</span>
          <span className="text-slate-800 truncate mr-auto">{fil.name}</span>
          {!klar && <button onClick={() => input.current?.click()} className="text-xs text-blue-700 hover:underline">Byt fil</button>}
        </div>
      )}
      <input ref={input} type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => { valj(e.target.files?.[0]); e.target.value = ''; }} />

      {!fil && !klar && !upptagen && (
        <button onClick={() => void markeraUtanKvittens()} className="mt-3 text-sm text-slate-600 hover:text-slate-900 underline">
          Redan inlämnad, utan kvittens (t.ex. av kunden själv)
        </button>
      )}

      {upptagen && <p className="text-sm text-blue-700 mt-3 animate-pulse">{upptagen}</p>}
      {fel && <p className="text-sm text-red-600 mt-3">{fel}</p>}

      {kontroller.length > 0 && (
        <ul className="mt-3 space-y-1.5 text-sm">
          {kontroller.map((k) => (
            <li key={k.text} className="flex gap-2">
              <span className={`font-bold w-4 shrink-0 ${k.ok === true ? 'text-emerald-600' : k.ok === false ? 'text-red-600' : 'text-amber-600'}`}>{k.ok === true ? '✓' : k.ok === false ? '✗' : '?'}</span>
              <span className={k.ok === false ? 'text-red-700' : 'text-slate-700'}>{k.text}</span>
            </li>
          ))}
        </ul>
      )}

      {kvittens && !alltOk && !klar && !upptagen && (
        <p className="mt-3 text-xs text-slate-500">
          Stämmer inte kvittensen? <button onClick={() => input.current?.click()} className="text-blue-700 hover:underline">Ladda upp en annan</button>
          {' · '}
          <button onClick={() => fil && void spara(fil)} className="text-slate-600 hover:text-slate-900 underline">Godkänn ändå</button>
        </p>
      )}
      {klar && sparad && <p className="mt-3 text-sm text-emerald-700 font-medium">✓ Sparad och markerad som inlämnad</p>}
    </div>
  );
}

export default function InlamningPage() {
  return <Suspense fallback={null}><InlamningSida /></Suspense>;
}
