'use client';

import { useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { createClient } from '@/lib/supabase';
import { momsnrFranOrgnr } from '@/lib/momsnr';
import { BRAND } from '@/components/Logo';
import type { Profile } from '@/types/supabase';

/**
 * Kundens egen adress och momsregistreringsnummer på fakturan. Frivilligt att
 * fylla i. Sparas på kontot, och fakturan läser dem därifrån: de kommer alltså
 * med på nästa faktura och på dem som redan är skapade.
 */
export interface Saljare { adress: string; postnummer: string; ort: string; momsnr: string }

export const saljareFran = (p: Profile | null): Saljare => ({
  adress: p?.adress ?? '', postnummer: p?.postnummer ?? '', ort: p?.ort ?? '', momsnr: p?.momsnr ?? '',
});

export async function sparaSaljare(userId: string, s: Saljare) {
  const { error } = await createClient().from('profiles').update({
    adress: s.adress.trim() || null,
    postnummer: s.postnummer.trim() || null,
    ort: s.ort.trim() || null,
    momsnr: s.momsnr.replace(/\s/g, '').toUpperCase() || null,
  }).eq('id', userId);
  if (error) throw error;
}

const etikett = 'block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1.5';
const falt = 'w-full px-3 py-2.5 text-sm text-slate-700 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0a233d] transition';

export function SaljarFalt({ varde, onChange, profile }: { varde: Saljare; onChange: (s: Saljare) => void; profile: Profile | null }) {
  const forslag = profile?.moms_period === 'ingen-moms' ? null : momsnrFranOrgnr(profile?.org_nr);
  const satt = (del: Partial<Saljare>) => onChange({ ...varde, ...del });
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
      <div className="sm:col-span-3">
        <label htmlFor="saljare-adress" className={etikett}>Din adress</label>
        <input id="saljare-adress" type="text" autoComplete="street-address" value={varde.adress} placeholder="Gatuadress"
          onChange={(e) => satt({ adress: e.target.value })} className={falt} />
      </div>
      <div>
        <label htmlFor="saljare-postnummer" className={etikett}>Postnummer</label>
        <input id="saljare-postnummer" type="text" inputMode="numeric" autoComplete="postal-code" value={varde.postnummer} placeholder="123 45"
          onChange={(e) => satt({ postnummer: e.target.value })} className={falt} />
      </div>
      <div className="sm:col-span-2">
        <label htmlFor="saljare-ort" className={etikett}>Ort</label>
        <input id="saljare-ort" type="text" autoComplete="address-level2" value={varde.ort}
          onChange={(e) => satt({ ort: e.target.value })} className={falt} />
      </div>
      <div className="sm:col-span-3">
        <label htmlFor="saljare-momsnr" className={etikett}>Momsregistreringsnummer</label>
        <input id="saljare-momsnr" type="text" autoComplete="off" value={varde.momsnr} placeholder="SE...01"
          onChange={(e) => satt({ momsnr: e.target.value })} className={falt} />
        {forslag && !varde.momsnr.trim() && (
          <p className="text-xs text-slate-500 mt-2">
            Är du momsregistrerad är det oftast {forslag}.{' '}
            <button type="button" onClick={() => satt({ momsnr: forslag })} className="font-semibold underline underline-offset-2" style={{ color: BRAND.blue }}>
              Fyll i det
            </button>
          </p>
        )}
      </div>
    </div>
  );
}

/** Rutan på en sparad faktura: visar vad som står och öppnas när kunden vill ändra. */
export function SaljarRuta() {
  const { user, profile, refreshProfile } = useAuth();
  const [andras, setAndras] = useState<Saljare | null>(null);
  const [sparar, setSparar] = useState(false);
  const [fel, setFel] = useState(false);
  if (!user || !profile) return null;

  const nu = saljareFran(profile);
  const adress = [nu.adress, [nu.postnummer, nu.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const saknas = [!adress && 'adress', !nu.momsnr && 'momsregistreringsnummer'].filter(Boolean).join(' och ');

  const spara = async () => {
    if (!andras) return;
    setSparar(true);
    setFel(false);
    try {
      await sparaSaljare(user.id, andras);
      await refreshProfile();
      setAndras(null);
    } catch {
      setFel(true);
    } finally {
      setSparar(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4 max-w-3xl mx-auto mt-3">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-500">Dina uppgifter på fakturan <span className="font-normal text-slate-400">(valfritt)</span></p>
          {!andras && (
            <p className="text-sm text-slate-600 mt-1 break-words">
              {[adress, nu.momsnr].filter(Boolean).join(' · ')}
              {saknas && <span className="block text-slate-500">Du har inte fyllt i {saknas}.</span>}
            </p>
          )}
        </div>
        {!andras && (
          <button type="button" onClick={() => setAndras(nu)}
            className="flex-shrink-0 px-4 py-2 text-sm font-bold rounded-xl border border-slate-300 hover:bg-slate-50 transition-colors" style={{ color: BRAND.navy }}>
            {saknas ? 'Fyll i' : 'Ändra'}
          </button>
        )}
      </div>
      {andras && (
        <div className="mt-4">
          <SaljarFalt varde={andras} onChange={setAndras} profile={profile} />
          {fel && <p role="alert" className="text-sm text-red-600 mt-3">Det gick inte att spara. Försök igen.</p>}
          <div className="flex gap-2 mt-4">
            <button type="button" onClick={spara} disabled={sparar}
              className="px-5 py-2.5 text-sm font-bold text-white rounded-xl disabled:opacity-60" style={{ backgroundColor: BRAND.navy }}>
              {sparar ? 'Sparar...' : 'Spara'}
            </button>
            <button type="button" onClick={() => { setAndras(null); setFel(false); }} disabled={sparar}
              className="px-5 py-2.5 text-sm font-semibold text-slate-600 rounded-xl border border-slate-200 hover:bg-slate-50">
              Avbryt
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
