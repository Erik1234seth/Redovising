'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { BRAND } from '@/components/Logo';
import { questions } from '@/data/kvalificera-questions';
import { packages } from '@/data/packages';
import { trackConversion } from '@/lib/google-ads';
import { baraArsbetalning } from '@/lib/arsbetalning';
import { KUNDFLODE_EVENT, type Flode, type Plan } from '@/lib/kundflode';

/**
 * Bli kund och Jag vill veta mer, som popups (Erik 2026-12-19, efter mockupen
 * "Enkla Bokslut – nytt kundflöde"). Ingen popup öppnas av sig själv; varje
 * knapp på sajten som ska leda hit öppnar den här, se lib/kundflode.ts.
 *
 * Bli kund:  mejl → tre ja/nej-frågor → namn, telefon, lösenord, villkor →
 *            kontot skapas och kunden landar inloggad i portalen. Den som
 *            väljer månadsvis betalar med kort först.
 * Veta mer:  enskild firma under 3 mkr? → mejl eller samtal → klart.
 *
 * 91 % av besökarna är på mobil, så varje skärm har en sak att göra, fälten
 * kan fyllas i av mobilens autofyll och inget kräver ett sidbyte förrän
 * kontot är skapat.
 */

const NAVY = BRAND.navy;
const PRIS_AR = packages[0].yearlyPrice;
const PRIS_MAN = packages[0].price;
const kr = (n: number) => n.toLocaleString('sv-SE');

type Steg =
  | 'bk_epost' | 'bk_fragor' | 'bk_uppgifter' | 'bk_nej' | 'bk_kund'
  | 'vm_fraga' | 'vm_val' | 'vm_mejl' | 'vm_ring' | 'vm_klar' | 'vm_nej';

/** Steg som räknas i qr_visits. bk_kund (har redan konto) är inget eget steg. */
const SPARADE = new Set(['bk_epost', 'bk_fragor', 'bk_uppgifter', 'bk_klar', 'bk_nej', 'vm_fraga', 'vm_val', 'vm_mejl', 'vm_ring', 'vm_klar', 'vm_nej']);

const falt =
  'w-full h-12 px-4 rounded-lg text-base bg-white border border-slate-300 outline-none transition-shadow focus:border-[#2a72b5] focus:ring-2 focus:ring-[#2a72b5]/25 placeholder:text-slate-400';

function appUrl(path: string) {
  if (typeof window !== 'undefined') {
    const { hostname, port, protocol } = window.location;
    if (hostname === 'localhost' || hostname.endsWith('.localhost')) {
      return `${protocol}//app.localhost${port ? `:${port}` : ''}${path}`;
    }
  }
  return `https://app.enklabokslut.se${path}`;
}

function Knapp({ children, disabled, onClick, type = 'button', variant = 'fylld' }: {
  children: React.ReactNode; disabled?: boolean; onClick?: () => void; type?: 'button' | 'submit'; variant?: 'fylld' | 'kant';
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`w-full h-12 rounded-lg text-base font-bold transition-opacity disabled:opacity-50 ${
        variant === 'fylld' ? 'text-white hover:opacity-90' : 'border-2 border-slate-300 bg-white hover:border-[#0a233d]'
      }`}
      style={variant === 'fylld' ? { backgroundColor: NAVY } : { color: NAVY }}
    >
      {children}
    </button>
  );
}

function Etikett({ htmlFor, children }: { htmlFor: string; children: React.ReactNode }) {
  return <label htmlFor={htmlFor} className="block text-sm font-semibold text-slate-700 mb-1.5">{children}</label>;
}

function Tillbaka({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="block mx-auto mt-3 text-sm font-semibold text-slate-500 hover:text-slate-700">
      Tillbaka
    </button>
  );
}

export default function KundFlode() {
  const [oppen, setOppen] = useState(false);
  const [steg, setSteg] = useState<Steg>('bk_epost');
  const [kalla, setKalla] = useState('direkt');

  const [email, setEmail] = useState('');
  const [namn, setNamn] = useState('');
  const [telefon, setTelefon] = useState('');
  const [losenord, setLosenord] = useState('');
  const [visaLosen, setVisaLosen] = useState(false);
  const [villkor, setVillkor] = useState(false);
  const [plan, setPlan] = useState<Plan>('yearly');
  const [fraga, setFraga] = useState('');
  const [svar, setSvar] = useState<Record<string, boolean>>({});
  const [failText, setFailText] = useState('');
  const [klarRing, setKlarRing] = useState(false);

  const [skickar, setSkickar] = useState(false);
  const [fel, setFel] = useState('');
  const besokId = useRef<number | null>(null);

  // ── Spårning: en qr_visits-rad per öppning, steget uppdateras löpande ──
  const spara = useCallback((s: string) => {
    if (!SPARADE.has(s)) return;
    const isMobile = window.matchMedia('(max-width: 640px)').matches;
    if (besokId.current) {
      fetch('/api/qr-track', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: besokId.current, stage: s, isMobile }),
        keepalive: true,
      }).catch(() => {});
    }
  }, []);

  const oppna = useCallback((flode: Flode, knapp: string) => {
    const forsta: Steg = flode === 'bli-kund' ? 'bk_epost' : 'vm_fraga';
    setSteg(forsta);
    setFel('');
    setOppen(true);

    // Kom besökaren från en annons eller ett brev står koden i sessionen
    // (startsidan sparar den), annars "direkt". Knappen läggs till efter /.
    let annons: string | null = null;
    try { annons = sessionStorage.getItem('annonsRef'); } catch {}
    const kod = `${annons ?? 'direkt'}/${knapp}`.toLowerCase().slice(0, 40);
    setKalla(kod);

    besokId.current = null;
    fetch('/api/qr-track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: kod, stage: forsta }),
    })
      .then((r) => r.json())
      .then((d) => {
        besokId.current = d.id ?? null;
        spara(forsta); // is_mobile på första steget också
      })
      .catch(() => {});
  }, [spara]);

  const gaTill = (s: Steg) => {
    setFel('');
    setSteg(s);
    spara(s);
  };

  // ── Öppna: knappar (event), länkar (?start=) och direktlänkar från mejl ──
  useEffect(() => {
    const onEvent = (e: Event) => {
      const d = (e as CustomEvent).detail as { flode: Flode; knapp: string; plan?: Plan };
      if (d.plan) setPlan(d.plan);
      oppna(d.flode, d.knapp);
    };
    window.addEventListener(KUNDFLODE_EVENT, onEvent);

    // Länkar till /?start=… fångas upp här, så att popupen öppnas på sidan
    // besökaren redan står på. Lyssnaren ligger i capture-fasen: Next.js
    // <Link> hinner annars navigera till startsidan först. Öppningen går via
    // eventet, så att menyn (Navigation.tsx) kan stänga sig.
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.('a');
      if (!a || !a.href) return;
      let url: URL;
      try { url = new URL(a.href); } catch { return; }
      if (url.origin !== window.location.origin) return;
      const start = url.searchParams.get('start');
      if (start !== 'bli-kund' && start !== 'veta-mer') return;
      e.preventDefault();
      e.stopPropagation();
      window.dispatchEvent(new CustomEvent(KUNDFLODE_EVENT, { detail: { flode: start, knapp: url.searchParams.get('k') ?? 'lank' } }));
    };
    document.addEventListener('click', onClick, true);

    // Landade besökaren på /?start=… (från en annan sida, ett mejl eller en
    // påminnelse) öppnas popupen direkt. Mejladressen kan följa med efter #,
    // så att den som återvänder från en påminnelse inte behöver skriva den igen.
    const params = new URLSearchParams(window.location.search);
    const start = params.get('start');
    if (start === 'bli-kund' || start === 'veta-mer') {
      const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const ifylld = hash.get('email');
      if (ifylld) setEmail(ifylld);
      const ifylltNamn = hash.get('namn');
      if (ifylltNamn) setNamn(ifylltNamn);
      oppna(start, params.get('k') ?? 'lank');
      params.delete('start');
      params.delete('k');
      const rest = params.toString();
      window.history.replaceState(null, '', window.location.pathname + (rest ? `?${rest}` : ''));
    }

    return () => {
      window.removeEventListener(KUNDFLODE_EVENT, onEvent);
      document.removeEventListener('click', onClick, true);
    };
  }, [oppna]);

  // ── Lås sidan bakom popupen (iOS Safari kräver position:fixed) ──
  useEffect(() => {
    if (!oppen) return;
    const y = window.scrollY;
    const b = document.body.style;
    const prev = { position: b.position, top: b.top, width: b.width, overflow: b.overflow };
    b.position = 'fixed'; b.top = `-${y}px`; b.width = '100%'; b.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOppen(false); };
    window.addEventListener('keydown', onKey);
    return () => {
      Object.assign(b, prev);
      window.scrollTo(0, y);
      window.removeEventListener('keydown', onKey);
    };
  }, [oppen]);

  const post = async (url: string, body: Record<string, unknown>) => {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, data };
  };

  // ── Bli kund ──
  const skickaEpost = async (e: React.FormEvent) => {
    e.preventDefault();
    setSkickar(true);
    setFel('');
    try {
      const { ok, data } = await post('/api/bli-kund', { steg: 'epost', email, ref: kalla });
      if (!ok) { setFel(data.error || 'Något gick fel. Försök igen.'); return; }
      if (!data.kund) trackConversion('bliKundMejl');
      gaTill(data.kund ? 'bk_kund' : 'bk_fragor');
    } catch {
      setFel('Något gick fel. Försök igen.');
    } finally {
      setSkickar(false);
    }
  };

  const visaResultat = () => {
    const diskvalificerad = questions.find((q) => svar[q.id] === q.disqualifyOn);
    if (diskvalificerad) {
      setFailText(diskvalificerad.reason);
      gaTill('bk_nej');
      // Den som inte passar sparas inte (Erik 2026-12-19).
      post('/api/bli-kund', { steg: 'nej', email }).catch(() => {});
      return;
    }
    gaTill('bk_uppgifter');
  };

  const skapaKonto = async (e: React.FormEvent) => {
    e.preventDefault();
    setSkickar(true);
    setFel('');
    try {
      const { ok, data } = await post('/api/bli-kund', {
        steg: 'skapa', email, namn, telefon, losenord, villkor, svar, plan, ref: kalla,
      });
      if (!ok) {
        setFel(data.error || 'Kontot kunde inte skapas. Försök igen.');
        if (data.kund) gaTill('bk_kund');
        return;
      }
      spara('bk_klar');
      // Vänta in konverteringen: sidan byts direkt efteråt.
      await trackConversion('kund');
      window.location.href = data.url;
    } catch {
      setFel('Kontot kunde inte skapas. Försök igen.');
    } finally {
      setSkickar(false);
    }
  };

  // ── Veta mer ──
  const skickaMejl = async (e: React.FormEvent) => {
    e.preventDefault();
    setSkickar(true);
    setFel('');
    try {
      const { ok, data } = await post('/api/valkommen-lead', {
        email, notes: fraga, contactMethod: 'email', ref: `veta-mer/${kalla}`.slice(0, 40),
        answers: { enskild: true, omsattning: true },
      });
      if (!ok) { setFel(data.error || 'Något gick fel. Försök igen.'); return; }
      trackConversion('leadMejl');
      setKlarRing(false);
      setFraga('');
      gaTill('vm_klar');
    } catch {
      setFel('Något gick fel. Försök igen.');
    } finally {
      setSkickar(false);
    }
  };

  const skickaRing = async (e: React.FormEvent) => {
    e.preventDefault();
    setSkickar(true);
    setFel('');
    try {
      const { ok, data } = await post('/api/ring-mig', { telefon, fraga, ref: kalla });
      if (!ok) { setFel(data.error || 'Något gick fel. Försök igen.'); return; }
      trackConversion('leadRing');
      setKlarRing(true);
      setFraga('');
      gaTill('vm_klar');
    } catch {
      setFel('Något gick fel. Försök igen.');
    } finally {
      setSkickar(false);
    }
  };

  if (!oppen) return null;

  const allaSvar = questions.every((q) => typeof svar[q.id] === 'boolean');
  const felRad = fel && <p className="text-sm text-center text-[#b42318] mb-3" role="alert">{fel}</p>;

  return (
    <div className="fixed inset-0 z-[100] overflow-y-auto" role="dialog" aria-modal="true" aria-label={steg.startsWith('bk') ? 'Bli kund' : 'Jag vill veta mer'}>
      {/* Ett tryck bredvid rutan stänger inte: på mobil träffade det lätt fel. */}
      <div className="fixed inset-0 bg-[#061a2e]/70 backdrop-blur-sm" aria-hidden="true" />
      <div className="relative min-h-full flex items-start sm:items-center justify-center px-4 py-[8vh]">
        <div className="relative w-full max-w-md bg-white rounded-2xl shadow-2xl px-6 pt-5 pb-6">
          <div className="flex justify-end -mr-2 mb-1">
            <button
              type="button"
              onClick={() => setOppen(false)}
              aria-label="Stäng"
              className="w-9 h-9 flex items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.4} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* ───────── Bli kund 1: mejl ───────── */}
          {steg === 'bk_epost' && (
            <form onSubmit={skickaEpost}>
              <h2 className="text-[26px] font-extrabold leading-tight mb-2" style={{ color: NAVY }}>Bli kund</h2>
              <p className="text-[15px] text-slate-600 leading-relaxed mb-5">
                Börja med din mejladress. Du beställer inget i det här steget.
              </p>
              <Etikett htmlFor="kf-epost">E-postadress</Etikett>
              <input
                id="kf-epost" type="email" inputMode="email" autoComplete="email" required autoFocus
                value={email} onChange={(e) => setEmail(e.target.value)}
                placeholder="din@epost.se" className={`${falt} mb-5`} style={{ color: NAVY }}
              />
              {felRad}
              <Knapp type="submit" disabled={skickar}>{skickar ? 'Ett ögonblick…' : 'Fortsätt'}</Knapp>
            </form>
          )}

          {/* ───────── Bli kund 2: frågorna ───────── */}
          {steg === 'bk_fragor' && (
            <div>
              <h2 className="text-[26px] font-extrabold leading-tight mb-4" style={{ color: NAVY }}>Passar vi din firma?</h2>
              <div className="space-y-4 mb-6">
                {questions.map((q) => (
                  <fieldset key={q.id}>
                    <legend className="text-[15px] font-semibold leading-snug mb-2" style={{ color: NAVY }}>{q.kort}</legend>
                    <div className="flex gap-2.5">
                      {[true, false].map((v) => {
                        const vald = svar[q.id] === v;
                        return (
                          <button
                            key={String(v)}
                            type="button"
                            aria-pressed={vald}
                            onClick={() => setSvar((prev) => ({ ...prev, [q.id]: v }))}
                            className="flex-1 h-12 rounded-lg border-2 text-base font-bold transition-colors"
                            style={vald
                              ? { borderColor: NAVY, backgroundColor: NAVY, color: '#fff' }
                              : { borderColor: '#cbd5e1', backgroundColor: '#fff', color: NAVY }}
                          >
                            {v ? 'Ja' : 'Nej'}
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>
                ))}
              </div>
              <Knapp disabled={!allaSvar} onClick={visaResultat}>Visa resultat</Knapp>
              <Tillbaka onClick={() => gaTill('bk_epost')} />
            </div>
          )}

          {/* ───────── Bli kund 3: uppgifterna ───────── */}
          {steg === 'bk_uppgifter' && (
            <form onSubmit={skapaKonto}>
              <h2 className="text-[26px] font-extrabold leading-tight mb-2" style={{ color: NAVY }}>Vi kan hjälpa dig!</h2>
              <div className="rounded-xl px-4 py-3 mb-5" style={{ backgroundColor: BRAND.skySurface }}>
                {!baraArsbetalning() && (
                  <div role="group" aria-label="Hur vill du betala?" className="flex p-1 mb-3 rounded-lg bg-white">
                    {([['yearly', 'Årsvis'], ['monthly', 'Månadsvis']] as const).map(([v, text]) => (
                      <button key={v} type="button" aria-pressed={plan === v} onClick={() => setPlan(v)}
                        className="flex-1 h-10 rounded-md text-[15px] font-bold transition-colors"
                        style={plan === v ? { backgroundColor: NAVY, color: '#fff' } : { color: NAVY }}>
                        {text}
                      </button>
                    ))}
                  </div>
                )}
                <p style={{ color: NAVY }}>
                  <span className="text-[30px] font-extrabold leading-none">{PRIS_MAN} kr</span>
                  <span className="ml-1.5 text-[15px]">/ mån exkl. moms</span>
                </p>
                {plan === 'yearly' ? (
                  <>
                    <p className="mt-1.5 text-[14px] leading-snug text-balance text-slate-700">
                      Du betalar hela årsbeloppet efter att bokslut och firmans deklaration är inlämnade.
                    </p>
                    <p className="mt-2 text-[14px] font-semibold leading-snug" style={{ color: NAVY }}>
                      Årsbelopp: {kr(PRIS_AR)} kr exkl. moms<br />
                      Att betala idag: 0 kr
                    </p>
                  </>
                ) : (
                  <>
                    <p className="mt-1.5 text-[14px] leading-snug text-slate-700">
                      Dras från ditt kort varje månad. Årets tidigare månader faktureras när bokslutet är inlämnat.
                    </p>
                    <p className="mt-2 text-[14px] font-semibold leading-snug" style={{ color: NAVY }}>
                      Du betalar första månaden i nästa steg.
                    </p>
                  </>
                )}
              </div>

              <div className="space-y-3.5 mb-4">
                <div>
                  <Etikett htmlFor="kf-namn">För- och efternamn</Etikett>
                  <input id="kf-namn" type="text" autoComplete="name" required value={namn}
                    onChange={(e) => setNamn(e.target.value)} className={falt} style={{ color: NAVY }} />
                </div>
                <div>
                  <Etikett htmlFor="kf-tel">Telefonnummer</Etikett>
                  <input id="kf-tel" type="tel" inputMode="tel" autoComplete="tel" required value={telefon}
                    onChange={(e) => setTelefon(e.target.value)} className={falt} style={{ color: NAVY }} />
                </div>
                <div>
                  <Etikett htmlFor="kf-losen">Välj lösenord</Etikett>
                  <div className="relative">
                    <input id="kf-losen" type={visaLosen ? 'text' : 'password'} autoComplete="new-password" required minLength={8}
                      value={losenord} onChange={(e) => setLosenord(e.target.value)}
                      className={`${falt} pr-16`} style={{ color: NAVY }} />
                    <button type="button" onClick={() => setVisaLosen(!visaLosen)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 px-2 py-1 text-sm font-semibold" style={{ color: BRAND.blue }}>
                      {visaLosen ? 'Dölj' : 'Visa'}
                    </button>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">Minst 8 tecken. Du loggar in med mejl och lösenord.</p>
                </div>
              </div>

              <label className="flex items-start gap-3 mb-5 cursor-pointer">
                <input type="checkbox" checked={villkor} onChange={(e) => setVillkor(e.target.checked)}
                  className="mt-0.5 w-5 h-5 flex-shrink-0 accent-[#0a233d]" />
                <span className="text-sm text-slate-700 leading-snug">
                  Jag godkänner{' '}
                  <a href="/allmanna-villkor" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2" style={{ color: BRAND.blue }}>villkoren</a>
                </span>
              </label>

              {felRad}
              <Knapp type="submit" disabled={skickar || !villkor}>{skickar ? 'Skapar ditt konto…' : plan === 'monthly' ? 'Fortsätt till betalning' : 'Bli kund'}</Knapp>
              <Tillbaka onClick={() => gaTill('bk_fragor')} />
            </form>
          )}

          {/* ───────── Bli kund: passar inte ───────── */}
          {(steg === 'bk_nej' || steg === 'vm_nej') && (
            <div className="text-center">
              <h2 className="text-[26px] font-extrabold leading-tight mb-2" style={{ color: NAVY }}>Tyvärr</h2>
              <p className="text-[15px] text-slate-600 leading-relaxed mb-6">{failText}</p>
              <Knapp variant="kant" onClick={() => setOppen(false)}>Stäng</Knapp>
            </div>
          )}

          {/* ───────── Bli kund: har redan konto ───────── */}
          {steg === 'bk_kund' && (
            <div className="text-center">
              <h2 className="text-[26px] font-extrabold leading-tight mb-2" style={{ color: NAVY }}>Du har redan ett konto</h2>
              <p className="text-[15px] text-slate-600 leading-relaxed mb-6">
                Det finns ett konto med <span className="font-semibold break-all">{email}</span>. Logga in för att komma till kundportalen.
              </p>
              <Knapp onClick={() => { window.location.href = appUrl('/auth/login'); }}>Logga in</Knapp>
              <Tillbaka onClick={() => gaTill('bk_epost')} />
            </div>
          )}

          {/* ───────── Veta mer 1: passar vi? ───────── */}
          {steg === 'vm_fraga' && (
            <div>
              <h2 className="text-[26px] font-extrabold leading-tight mb-2" style={{ color: NAVY }}>Jag vill veta mer</h2>
              <p className="text-[15px] font-semibold leading-snug mb-4" style={{ color: NAVY }}>
                Driver du en enskild firma utan anställda som omsätter högst 3 miljoner kr per år?
              </p>
              <div className="flex gap-2.5">
                <Knapp onClick={() => gaTill('vm_val')}>Ja</Knapp>
                <Knapp variant="kant" onClick={() => {
                  setFailText('Vi hjälper bara enskilda firmor utan anställda som omsätter högst 3 miljoner kr per år.');
                  gaTill('vm_nej');
                }}>Nej</Knapp>
              </div>
            </div>
          )}

          {/* ───────── Veta mer 2: mejl eller samtal ───────── */}
          {steg === 'vm_val' && (
            <div>
              <h2 className="text-[26px] font-extrabold leading-tight mb-2" style={{ color: NAVY }}>Hur vill du veta mer?</h2>
              <p className="text-[15px] text-slate-600 leading-relaxed mb-5">Välj det som passar dig. Kostnadsfritt och utan förpliktelser.</p>
              <div className="space-y-3">
                <Knapp variant="kant" onClick={() => gaTill('vm_mejl')}>Få information via mejl</Knapp>
                <Knapp variant="kant" onClick={() => gaTill('vm_ring')}>Bli uppringd</Knapp>
              </div>
              <Tillbaka onClick={() => gaTill('vm_fraga')} />
            </div>
          )}

          {/* ───────── Veta mer 3a: mejl ───────── */}
          {steg === 'vm_mejl' && (
            <form onSubmit={skickaMejl}>
              <h2 className="text-[26px] font-extrabold leading-tight mb-5" style={{ color: NAVY }}>Få information via mejl</h2>
              <div className="space-y-5 mb-5">
                <div>
                  <Etikett htmlFor="kf-vm-epost">E-postadress</Etikett>
                  <input id="kf-vm-epost" type="email" inputMode="email" autoComplete="email" required value={email}
                    onChange={(e) => setEmail(e.target.value)} className={falt} style={{ color: NAVY }} />
                  <p className="text-sm text-slate-600 leading-snug mt-2">Du får ett mejl direkt med hur det fungerar och vad det kostar.</p>
                </div>
                <div>
                  <Etikett htmlFor="kf-vm-fraga">Är det något speciellt du undrar? <span className="font-normal text-slate-500">(frivilligt)</span></Etikett>
                  <textarea id="kf-vm-fraga" rows={3} value={fraga} onChange={(e) => setFraga(e.target.value)}
                    placeholder="T.ex. Jag har en webbshop, funkar det?"
                    className={`${falt} h-auto py-3 resize-none`} style={{ color: NAVY }} />
                </div>
              </div>
              {felRad}
              <Knapp type="submit" disabled={skickar}>{skickar ? 'Skickar…' : 'Skicka mejlet till mig'}</Knapp>
              <Tillbaka onClick={() => gaTill('vm_val')} />
            </form>
          )}

          {/* ───────── Veta mer 3b: samtal ───────── */}
          {steg === 'vm_ring' && (
            <form onSubmit={skickaRing}>
              <h2 className="text-[26px] font-extrabold leading-tight mb-2" style={{ color: NAVY }}>Bli uppringd</h2>
              <p className="text-[15px] text-slate-600 leading-relaxed mb-5">Vi ringer dig för att prata om din firma och svara på dina frågor.</p>
              <div className="space-y-3.5 mb-5">
                <div>
                  <Etikett htmlFor="kf-vm-tel">Telefonnummer</Etikett>
                  <input id="kf-vm-tel" type="tel" inputMode="tel" autoComplete="tel" required value={telefon}
                    onChange={(e) => setTelefon(e.target.value)} className={falt} style={{ color: NAVY }} />
                </div>
                <div>
                  <Etikett htmlFor="kf-vm-fraga2">Är det något speciellt du undrar? <span className="font-normal text-slate-500">(frivilligt)</span></Etikett>
                  <textarea id="kf-vm-fraga2" rows={3} value={fraga} onChange={(e) => setFraga(e.target.value)}
                    className={`${falt} h-auto py-3 resize-none`} style={{ color: NAVY }} />
                </div>
              </div>
              {felRad}
              <Knapp type="submit" disabled={skickar}>{skickar ? 'Skickar…' : 'Ring mig'}</Knapp>
              <Tillbaka onClick={() => gaTill('vm_val')} />
            </form>
          )}

          {/* ───────── Veta mer: klart ───────── */}
          {steg === 'vm_klar' && (
            <div className="text-center">
              <div className="w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-4" style={{ backgroundColor: BRAND.mintSurface }}>
                <svg className="w-7 h-7" fill="none" stroke={BRAND.green} viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                </svg>
              </div>
              {klarRing ? (
                <>
                  <h2 className="text-[26px] font-extrabold leading-tight mb-2" style={{ color: NAVY }}>Tack!</h2>
                  <p className="text-[15px] text-slate-600 leading-relaxed mb-6">Vi ringer dig på {telefon}.</p>
                </>
              ) : (
                <>
                  <h2 className="text-[26px] font-extrabold leading-tight mb-2" style={{ color: NAVY }}>Mejlet är på väg</h2>
                  <p className="text-[15px] text-slate-600 leading-relaxed mb-6">
                    Vi har skickat ett mejl till <span className="font-semibold break-all">{email}</span>. Ser du det inte inom några minuter, kolla skräpposten.
                  </p>
                </>
              )}
              <Knapp variant="kant" onClick={() => setOppen(false)}>Stäng</Knapp>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
