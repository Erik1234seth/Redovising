'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { TIME_SLOTS, isSlotBooked, toDateStr, firstBookableDate, upcomingWeekdays } from '@/lib/meetingSlots';
import { trackConversion } from '@/lib/google-ads';
import { BRAND } from '@/components/Logo';

// Samma uttryck som Om oss och Priser: mörkblå hero med accentstreck, sedan
// ljusblå yta med vita kort. Inga etiketter ovanför rubrikerna.
const NAV_BG = BRAND.navy;
const ACCENT = BRAND.accent;
const BLUE = BRAND.blue;
const GREEN = BRAND.green;
const SKY_SURFACE = BRAND.skySurface;
const MINT_SURFACE = BRAND.mintSurface;

const KORT = 'bg-white rounded-2xl shadow-[0_8px_30px_rgba(10,35,61,0.08)] overflow-hidden';
const FALT =
  'w-full px-4 py-3 rounded-lg text-base outline-none transition-colors bg-white border border-slate-300 focus:border-[#2a72b5] focus:ring-2 focus:ring-[#2a72b5]/20 placeholder:text-slate-400';
const ETIKETT = 'block text-sm font-semibold mb-1.5';

const punkter = ['Kostnadsfritt', 'Vi ringer upp dig', 'Du binder dig inte till något'];

const WEEKDAYS = ['Mån', 'Tis', 'Ons', 'Tor', 'Fre', 'Lör', 'Sön'];
const MONTHS = ['Januari', 'Februari', 'Mars', 'April', 'Maj', 'Juni', 'Juli', 'Augusti', 'September', 'Oktober', 'November', 'December'];

function getDaysInMonth(year: number, month: number) {
  return new Date(year, month + 1, 0).getDate();
}

function getFirstDayOfMonth(year: number, month: number) {
  // 0=Sun → convert to Mon=0
  const d = new Date(year, month, 1).getDay();
  return (d + 6) % 7;
}

export default function BokaMote() {
  const today = new Date();
  // Min bookable date = today + 1
  const minDate = new Date(today);
  minDate.setDate(today.getDate() + 1);

  const firstDate = firstBookableDate(minDate);

  const [viewYear, setViewYear] = useState(firstDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(firstDate.getMonth());
  const [selectedDate, setSelectedDate] = useState<string | null>(
    toDateStr(firstDate.getFullYear(), firstDate.getMonth(), firstDate.getDate())
  );
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [step, setStep] = useState<'calendar' | 'form' | 'done'>('calendar');
  const [form, setForm] = useState({ name: '', email: '', phone: '', message: '' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [bookedSlots, setBookedSlots] = useState<Record<string, string[]>>({});
  // På mobil visas som standard bara de närmaste dagarna, inte hela månaden.
  const [showFullCalendar, setShowFullCalendar] = useState(false);

  useEffect(() => {
    fetch('/api/booked-slots').then(r => r.json()).then(d => setBookedSlots(d.slots ?? {}));
  }, []);

  const daysInMonth = getDaysInMonth(viewYear, viewMonth);
  const firstDay = getFirstDayOfMonth(viewYear, viewMonth);

  const freeSlotsOn = (dateStr: string) =>
    TIME_SLOTS.filter(t => !isSlotBooked(dateStr, t, bookedSlots)).length;

  const freeCount = selectedDate ? freeSlotsOn(selectedDate) : 0;

  const upcoming = upcomingWeekdays(minDate, 10);

  function pickDate(dateStr: string, year: number, month: number) {
    setSelectedDate(dateStr);
    setSelectedTime(null);
    setViewYear(year);
    setViewMonth(month);
  }

  function prevMonth() {
    if (viewMonth === 0) { setViewYear(y => y - 1); setViewMonth(11); }
    else setViewMonth(m => m - 1);
  }
  function nextMonth() {
    if (viewMonth === 11) { setViewYear(y => y + 1); setViewMonth(0); }
    else setViewMonth(m => m + 1);
  }

  function isSelectable(day: number) {
    const d = new Date(viewYear, viewMonth, day);
    const dow = d.getDay();
    if (dow === 0 || dow === 6) return false; // weekends
    return d >= minDate;
  }


  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedDate || !selectedTime) return;
    setLoading(true);
    setError('');
    try {
      const sessionId = sessionStorage.getItem('analyticsSessionId') || null;
      const res = await fetch('/api/boka-mote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, date: selectedDate, time: selectedTime, sessionId }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) {
        // Tiden togs medan formuläret fylldes i. Tillbaka till kalendern med
        // färska tider, annars klickar de bara på samma knapp igen.
        setBookedSlots(await fetch('/api/booked-slots').then(r => r.json()).then(d => d.slots ?? {}));
        setSelectedTime(null);
        setStep('calendar');
        setError(data.error || 'Tiden är tyvärr redan bokad. Välj en annan.');
        return;
      }
      if (!res.ok) throw new Error('Något gick fel');
      trackConversion('kontaktformular');
      setStep('done');
    } catch {
      setError('Något gick fel. Försök igen eller mejla oss direkt.');
    } finally {
      setLoading(false);
    }
  }

  function formatSelectedDate(dateStr: string) {
    const d = new Date(dateStr);
    return d.toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' });
  }

  if (step === 'done') {
    return (
      <section className="px-4 py-10 sm:py-20" style={{ backgroundColor: SKY_SURFACE }}>
        <div className={`${KORT} max-w-md mx-auto p-7 sm:p-10 text-center`}>
          <span className="inline-flex w-14 h-14 sm:w-16 sm:h-16 rounded-full items-center justify-center mb-5" style={{ backgroundColor: MINT_SURFACE }}>
            <svg className="w-7 h-7 sm:w-8 sm:h-8" fill="none" stroke={GREEN} viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.4} d="M5 13l4 4L19 7" />
            </svg>
          </span>
          <h1 className="text-[28px] sm:text-3xl font-extrabold mb-3" style={{ color: NAV_BG }}>Mötet är bokat</h1>
          <p className="text-slate-600 text-[16px] leading-relaxed mb-2">
            Vi ringer dig <strong style={{ color: NAV_BG }}>{formatSelectedDate(selectedDate!)} kl. {selectedTime}</strong>.
          </p>
          <p className="text-slate-600 text-[16px] leading-relaxed">
            En bekräftelse har skickats till <strong style={{ color: NAV_BG }}>{form.email}</strong>.
          </p>
          <Link href="/" className="inline-block mt-7 text-sm font-semibold text-slate-500 hover:text-slate-700 transition-colors">
            Till startsidan
          </Link>
        </div>
      </section>
    );
  }

  return (
    <div style={{ backgroundColor: SKY_SURFACE }}>
      {/* Hero */}
      <section style={{ backgroundColor: NAV_BG }}>
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-11 sm:pt-14 sm:pb-16">
          <div className="w-14 lg:w-16 h-[5px] lg:h-1.5 rounded-full mb-6" style={{ backgroundColor: ACCENT }} />
          <h1 className="text-[32px] sm:text-[44px] font-bold leading-[1.1] tracking-[-0.02em] text-white">
            Boka ett gratis möte
          </h1>
          <p className="mt-4 text-[17px] sm:text-[19px] leading-relaxed text-white/85 max-w-[38rem]">
            Mötet är ett kostnadsfritt telefonsamtal. Du väljer en tid och vi ringer upp. Vi går igenom om Enkla Bokslut passar din firma och svarar på dina frågor, innan du bestämmer dig.
          </p>
          <ul className="mt-6 flex flex-col sm:flex-row sm:flex-wrap gap-x-7 gap-y-2.5">
            {punkter.map(p => (
              <li key={p} className="flex items-center gap-2.5 text-[15px] sm:text-base text-white/90">
                <svg viewBox="0 0 24 24" className="flex-shrink-0 w-5 h-5" fill="none" stroke={ACCENT} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
                {p}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-12">
        {step === 'calendar' && (
          <div className={KORT}>

            {/* Kompakt datumrad — bara mobil */}
            <div className={`md:hidden px-4 pt-5 pb-4 border-b border-slate-100 ${showFullCalendar ? 'hidden' : ''}`}>
              <h2 className="text-[17px] font-bold mb-3" style={{ color: NAV_BG }}>Välj dag</h2>
              <div className="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4" style={{ scrollbarWidth: 'none' }}>
                {upcoming.map(d => {
                  const dateStr = toDateStr(d.getFullYear(), d.getMonth(), d.getDate());
                  const isSelected = selectedDate === dateStr;
                  const free = freeSlotsOn(dateStr);
                  return (
                    <button
                      key={dateStr}
                      onClick={() => pickDate(dateStr, d.getFullYear(), d.getMonth())}
                      disabled={free === 0}
                      className="flex-shrink-0 w-[62px] py-2.5 rounded-lg text-center transition-colors duration-150"
                      style={
                        isSelected
                          ? { backgroundColor: NAV_BG, color: 'white', border: `1.5px solid ${NAV_BG}` }
                          : free === 0
                          ? { backgroundColor: '#f8fafc', color: '#cbd5e1', border: '1.5px solid transparent' }
                          : { backgroundColor: 'white', color: NAV_BG, border: '1.5px solid #cbd5e1' }
                      }
                    >
                      <span className="block text-[11px] font-semibold opacity-75">
                        {WEEKDAYS[(d.getDay() + 6) % 7]}
                      </span>
                      <span className="block text-lg font-extrabold leading-tight">{d.getDate()}</span>
                      <span className="block text-[10px] opacity-75">
                        {free === 0 ? 'fullt' : `${free} lediga`}
                      </span>
                    </button>
                  );
                })}
              </div>
              <button
                onClick={() => setShowFullCalendar(true)}
                className="mt-3 text-sm font-semibold underline underline-offset-4"
                style={{ color: BLUE }}
              >
                Visa hela kalendern
              </button>
            </div>

            <div className="grid md:grid-cols-[1fr_340px] divide-y md:divide-y-0 md:divide-x divide-slate-100">

              {/* Kalender */}
              <div className={`p-5 sm:p-8 ${showFullCalendar ? '' : 'hidden md:block'}`}>
                {/* Månad */}
                <div className="flex items-center justify-between mb-6">
                  <button onClick={prevMonth} aria-label="Föregående månad" className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-slate-100 transition-colors">
                    <svg className="w-4 h-4" fill="none" stroke={NAV_BG} viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                    </svg>
                  </button>
                  <h2 className="text-[17px] font-bold" style={{ color: NAV_BG }}>{MONTHS[viewMonth]} {viewYear}</h2>
                  <button onClick={nextMonth} aria-label="Nästa månad" className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-slate-100 transition-colors">
                    <svg className="w-4 h-4" fill="none" stroke={NAV_BG} viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                </div>

                {/* Veckodagar */}
                <div className="grid grid-cols-7 mb-2">
                  {WEEKDAYS.map(d => (
                    <div key={d} className="text-center text-xs font-semibold text-slate-500 py-1">{d}</div>
                  ))}
                </div>

                {/* Dagar */}
                <div className="grid grid-cols-7 gap-1">
                  {Array.from({ length: firstDay }).map((_, i) => <div key={`e-${i}`} />)}
                  {Array.from({ length: daysInMonth }).map((_, i) => {
                    const day = i + 1;
                    const dateStr = toDateStr(viewYear, viewMonth, day);
                    const selectable = isSelectable(day);
                    const isSelected = selectedDate === dateStr;
                    const isToday = dateStr === toDateStr(today.getFullYear(), today.getMonth(), today.getDate());

                    return (
                      <button
                        key={day}
                        disabled={!selectable}
                        onClick={() => pickDate(dateStr, viewYear, viewMonth)}
                        className="aspect-square flex items-center justify-center rounded-lg text-[15px] font-medium transition-colors duration-150"
                        style={
                          isSelected
                            ? { backgroundColor: NAV_BG, color: 'white', fontWeight: 700 }
                            : selectable
                            ? { color: NAV_BG, cursor: 'pointer' }
                            : { color: '#cbd5e1', cursor: 'default' }
                        }
                        onMouseEnter={e => { if (selectable && !isSelected) (e.currentTarget as HTMLElement).style.backgroundColor = SKY_SURFACE; }}
                        onMouseLeave={e => { if (selectable && !isSelected) (e.currentTarget as HTMLElement).style.backgroundColor = 'transparent'; }}
                      >
                        {isToday && !isSelected
                          ? <span style={{ textDecoration: 'underline', textDecorationColor: BLUE, textDecorationThickness: '2px', textUnderlineOffset: '4px' }}>{day}</span>
                          : day}
                      </button>
                    );
                  })}
                </div>

                <button
                  onClick={() => setShowFullCalendar(false)}
                  className="md:hidden mt-4 text-sm font-semibold underline underline-offset-4"
                  style={{ color: BLUE }}
                >
                  Visa närmaste dagar
                </button>
              </div>

              {/* Tider */}
              <div className="p-5 sm:p-8">
                <h2 className="text-[17px] font-bold" style={{ color: NAV_BG }}>Välj tid</h2>
                {!selectedDate ? (
                  <p className="text-sm text-slate-500 mt-2">Välj ett datum i kalendern för att se lediga tider.</p>
                ) : (
                  <>
                    <p className="text-sm text-slate-500 mt-1 mb-5">
                      <span className="inline-block first-letter:uppercase font-semibold" style={{ color: NAV_BG }}>{formatSelectedDate(selectedDate)}</span>
                      {' · '}
                      {freeCount === 0
                        ? 'alla tider är bokade, välj ett annat datum'
                        : `${freeCount} av ${TIME_SLOTS.length} tider lediga`}
                    </p>
                    <div className="grid grid-cols-3 gap-2.5">
                      {TIME_SLOTS.map(t => {
                        const booked = isSlotBooked(selectedDate, t, bookedSlots);
                        const isSelected = selectedTime === t;
                        return (
                          <button
                            key={t}
                            disabled={booked}
                            onClick={() => setSelectedTime(t)}
                            className="w-full py-3.5 rounded-lg text-[15px] sm:text-base font-bold transition-colors duration-150"
                            style={
                              booked
                                ? { backgroundColor: '#f1f5f9', color: '#cbd5e1', cursor: 'default', textDecoration: 'line-through', border: '1.5px solid transparent' }
                                : isSelected
                                ? { backgroundColor: NAV_BG, color: 'white', border: `1.5px solid ${NAV_BG}` }
                                : { backgroundColor: 'white', color: NAV_BG, border: '1.5px solid #cbd5e1', cursor: 'pointer' }
                            }
                          >
                            <span className="inline-flex items-center justify-center gap-1.5">
                              {isSelected && (
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24" aria-hidden="true">
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                </svg>
                              )}
                              {t}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Fortsätt */}
            <div className="px-5 sm:px-8 pb-5 sm:pb-8 pt-5 border-t border-slate-100">
              {error && <p className="text-sm text-red-600 mb-3">{error}</p>}
              <button
                disabled={!selectedDate || !selectedTime}
                onClick={() => { setError(''); setStep('form'); }}
                className="w-full min-h-[52px] px-4 py-3 rounded-lg font-bold text-[15px] sm:text-base text-white transition-colors duration-200 enabled:hover:bg-[#123250] disabled:opacity-40 disabled:cursor-not-allowed"
                style={{ backgroundColor: NAV_BG }}
              >
                {selectedDate && selectedTime
                  ? `Fortsätt – ${formatSelectedDate(selectedDate)} kl. ${selectedTime}`
                  : 'Välj datum och tid för att fortsätta'}
              </button>
            </div>
          </div>
        )}

        {step === 'form' && (
          <div className={`${KORT} max-w-2xl mx-auto`}>
            {/* Vald tid */}
            <div className="px-5 sm:px-8 py-5 border-b border-slate-100 flex items-center justify-between gap-4" style={{ backgroundColor: '#f7faff' }}>
              <div>
                <p className="text-sm text-slate-500">Vi ringer dig</p>
                <p className="mt-0.5 text-[16px] font-bold first-letter:uppercase" style={{ color: NAV_BG }}>
                  {formatSelectedDate(selectedDate!)} kl. {selectedTime}
                </p>
              </div>
              <button onClick={() => setStep('calendar')} className="flex-shrink-0 text-sm font-semibold underline underline-offset-4" style={{ color: BLUE }}>
                Ändra
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 sm:p-8 space-y-4">
              <h2 className="text-[19px] font-bold" style={{ color: NAV_BG }}>Dina uppgifter</h2>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="boka-namn" className={ETIKETT} style={{ color: NAV_BG }}>Namn *</label>
                  <input
                    id="boka-namn"
                    required
                    value={form.name}
                    onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                    placeholder="För- och efternamn"
                    className={FALT}
                    style={{ color: NAV_BG }}
                  />
                </div>
                <div>
                  <label htmlFor="boka-epost" className={ETIKETT} style={{ color: NAV_BG }}>E-post *</label>
                  <input
                    id="boka-epost"
                    required
                    type="email"
                    value={form.email}
                    onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
                    placeholder="din@email.se"
                    className={FALT}
                    style={{ color: NAV_BG }}
                  />
                </div>
              </div>
              <div>
                {/* Mötet är ett samtal där vi ringer upp, så numret måste finnas. */}
                <label htmlFor="boka-telefon" className={ETIKETT} style={{ color: NAV_BG }}>Telefon *</label>
                <input
                  id="boka-telefon"
                  required
                  type="tel"
                  autoComplete="tel"
                  value={form.phone}
                  onChange={e => setForm(f => ({ ...f, phone: e.target.value }))}
                  placeholder="070-000 00 00"
                  className={FALT}
                  style={{ color: NAV_BG }}
                />
              </div>
              <div>
                <label htmlFor="boka-meddelande" className={ETIKETT} style={{ color: NAV_BG }}>
                  Meddelande <span className="font-normal text-slate-500">(valfritt)</span>
                </label>
                <textarea
                  id="boka-meddelande"
                  value={form.message}
                  onChange={e => setForm(f => ({ ...f, message: e.target.value }))}
                  placeholder="Har du frågor eller något du vill att vi förbereder?"
                  rows={3}
                  className={`${FALT} resize-none`}
                  style={{ color: NAV_BG }}
                />
              </div>

              {error && <p className="text-sm text-red-600">{error}</p>}

              <button
                type="submit"
                disabled={loading}
                className="w-full h-[52px] sm:h-14 rounded-lg font-bold text-[16px] text-white transition-colors duration-200 hover:bg-[#123250] disabled:opacity-60"
                style={{ backgroundColor: NAV_BG }}
              >
                {loading ? 'Bokar...' : 'Bekräfta bokning'}
              </button>
              <p className="text-sm text-slate-500 text-center">Vi ringer upp dig på utsatt tid.</p>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
