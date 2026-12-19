'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { BRAND } from '@/components/Logo';
import Ram, { faltKlass, knappKlass } from '../Ram';

export default function GlomtLosenordPage() {
  const [email, setEmail] = useState('');
  const [skickar, setSkickar] = useState(false);
  const [klart, setKlart] = useState(false);
  const [fel, setFel] = useState('');

  // Inloggningen skickar med adressen efter #, så att den slipper skrivas om.
  useEffect(() => {
    const ifylld = new URLSearchParams(window.location.hash.slice(1)).get('email');
    if (ifylld) setEmail(ifylld);
  }, []);

  const skicka = async (e: React.FormEvent) => {
    e.preventDefault();
    setFel('');
    setSkickar(true);
    try {
      const res = await fetch('/api/glomt-losenord', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setFel(data.error || 'Något gick fel. Försök igen.'); return; }
      setKlart(true);
    } catch {
      setFel('Något gick fel. Försök igen.');
    } finally {
      setSkickar(false);
    }
  };

  if (klart) {
    return (
      <Ram rubrik="Kolla din mejl">
        <p className="text-slate-700 text-[15px] leading-relaxed">
          Finns det ett konto med <span className="font-semibold break-all">{email}</span> kommer ett mejl med en länk
          inom någon minut. Ser du det inte, titta i skräpposten.
        </p>
        <Link href="/auth/login" className={`${knappKlass} mt-6`} style={{ backgroundColor: BRAND.navy }}>Till inloggningen</Link>
        <button type="button" onClick={() => setKlart(false)} className="block mx-auto mt-4 text-sm font-semibold" style={{ color: BRAND.blue }}>
          Skriv en annan adress
        </button>
      </Ram>
    );
  }

  return (
    <Ram rubrik="Glömt lösenordet?" ingress="Skriv din mejladress, så får du en länk för att välja ett nytt.">
      <form onSubmit={skicka} className="flex flex-col gap-4">
        {fel && <p role="alert" className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm">{fel}</p>}
        <div>
          <label htmlFor="email" className="block text-sm font-semibold text-slate-700 mb-1.5">E-postadress</label>
          <input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
            placeholder="din@epost.se" className={faltKlass} />
        </div>
        <button type="submit" disabled={skickar} className={knappKlass} style={{ backgroundColor: BRAND.navy }}>
          {skickar ? 'Skickar…' : 'Skicka länken'}
        </button>
        <Link href="/auth/login" className="text-center text-sm font-semibold" style={{ color: BRAND.blue }}>Tillbaka till inloggningen</Link>
      </form>
    </Ram>
  );
}
