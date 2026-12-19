'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { BRAND } from '@/components/Logo';
import Ram, { faltKlass, knappKlass } from '../Ram';

/**
 * Hit leder länken i mejlet från /api/glomt-losenord. Engångskoden löses in
 * först när kunden sparar: mejlprogram som öppnar länkar i förväg skulle annars
 * förbruka den innan kunden hunnit hit.
 */
export default function NyttLosenordPage() {
  const router = useRouter();
  const { refreshProfile } = useAuth();
  const [kod, setKod] = useState<string | null>(null);
  const [ogiltig, setOgiltig] = useState(false);
  const [losenord, setLosenord] = useState('');
  const [visa, setVisa] = useState(false);
  const [sparar, setSparar] = useState(false);
  const [fel, setFel] = useState('');
  // Koden gäller en gång. Nekas lösenordet efteråt ska nästa försök inte lösa in den igen.
  const inlost = useRef(false);

  useEffect(() => {
    const k = new URLSearchParams(window.location.hash.slice(1)).get('kod');
    if (k) setKod(k); else setOgiltig(true);
  }, []);

  const spara = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kod) return;
    setFel('');
    setSparar(true);
    try {
      const supabase = createClient();
      if (!inlost.current) {
        const { error } = await supabase.auth.verifyOtp({ token_hash: kod, type: 'recovery' });
        if (error) {
          // Nätfel och serverfel förbrukar inte koden, bara ett nekande gör det.
          if (error.status && error.status < 500 && error.status !== 429) setOgiltig(true);
          else setFel('Något gick fel. Försök igen.');
          return;
        }
        inlost.current = true;
      }
      const { error } = await supabase.auth.updateUser({ password: losenord });
      if (error) {
        setFel(
          error.code === 'same_password' ? 'Det är samma lösenord som du hade. Välj ett annat.'
            : error.code === 'weak_password' ? 'Lösenordet är för lätt att gissa. Välj ett längre.'
            : 'Lösenordet kunde inte sparas. Försök igen.',
        );
        return;
      }
      await refreshProfile();
      router.replace('/');
    } catch {
      setFel('Något gick fel. Försök igen.');
    } finally {
      setSparar(false);
    }
  };

  if (ogiltig) {
    return (
      <Ram rubrik="Länken fungerar inte längre">
        <p className="text-slate-700 text-[15px] leading-relaxed">
          Den går bara att använda en gång och under en kort tid. Be om en ny, så kommer den direkt till din mejl.
        </p>
        <Link href="/auth/glomt-losenord" className={`${knappKlass} mt-6`} style={{ backgroundColor: BRAND.navy }}>Skicka en ny länk</Link>
      </Ram>
    );
  }

  return (
    <Ram rubrik="Välj ett nytt lösenord" ingress="Du loggas in direkt när det är sparat.">
      <form onSubmit={spara} className="flex flex-col gap-4">
        {fel && <p role="alert" className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm">{fel}</p>}
        <div>
          <div className="flex justify-between mb-1.5">
            <label htmlFor="losenord" className="text-sm font-semibold text-slate-700">Nytt lösenord</label>
            <button type="button" onClick={() => setVisa(!visa)} className="text-sm font-semibold" style={{ color: BRAND.blue }}>{visa ? 'Dölj' : 'Visa'}</button>
          </div>
          <input id="losenord" type={visa ? 'text' : 'password'} required minLength={8} autoComplete="new-password"
            value={losenord} onChange={(e) => setLosenord(e.target.value)} placeholder="Minst 8 tecken" className={faltKlass} />
        </div>
        <button type="submit" disabled={sparar || !kod} className={knappKlass} style={{ backgroundColor: BRAND.navy }}>
          {sparar ? 'Sparar…' : 'Spara och logga in'}
        </button>
      </form>
    </Ram>
  );
}
