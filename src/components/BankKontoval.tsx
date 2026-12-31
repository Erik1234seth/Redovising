'use client';

import { useRef, useState } from 'react';

export interface BankKonto {
  konto_hash: string;
  iban: string | null;
  namn: string | null;
  valuta: string | null;
  vald: boolean;
}

export function Kontonummer({ konto }: { konto: BankKonto }) {
  // Vissa banker skickar en lokal identifierare i stället för IBAN.
  const nr = konto.iban?.trim();
  const kompakt = nr?.replace(/\s/g, '');
  const iban = kompakt && /^[a-z]{2}\d{2}[a-z0-9]{11,30}$/i.test(kompakt)
    ? kompakt.match(/.{1,4}/g)?.join(' ')
    : null;
  return (
    <span className="block min-w-0 text-sm text-brand-navy [overflow-wrap:anywhere]">
      <span className="block font-semibold">{konto.namn || 'Bankkonto'}{konto.valuta && <span className="ml-2 text-xs font-normal text-slate-500">{konto.valuta}</span>}</span>
      <span className="block mt-1 tabular-nums text-slate-600 text-balance">{iban ? `IBAN ${iban}` : nr || 'Kontonummer saknas'}</span>
    </span>
  );
}

/** Endast nya val. Aktiva konton har en separat åtgärd för att stoppa hämtningen. */
export default function BankKontoval({ bank, konton, busy, onBekrafta }: {
  bank: string;
  konton: BankKonto[];
  busy: boolean;
  onBekrafta: (val: string[]) => Promise<void>;
}) {
  const [val, setVal] = useState<string[]>([]);
  const [granska, setGranska] = useState(false);
  const [fel, setFel] = useState('');
  const rubrik = useRef<HTMLHeadingElement>(null);
  const nya = konton.filter((k) => !k.vald);
  const valda = nya.filter((k) => val.includes(k.konto_hash));
  const harAktiva = nya.length < konton.length;
  if (!nya.length) return null;

  function bytSteg(nasta: boolean) {
    setFel('');
    setGranska(nasta);
    requestAnimationFrame(() => rubrik.current?.focus());
  }

  async function bekrafta() {
    if (busy || !valda.length) return;
    setFel('');
    try {
      await onBekrafta(valda.map((k) => k.konto_hash));
    } catch (err) {
      setFel(err instanceof Error ? err.message : 'Kunde inte spara valet. Ladda om sidan och kontrollera dina val.');
    }
  }

  return (
    <div className="mt-4 text-sm">
      <h3 ref={rubrik} tabIndex={-1} className="font-bold text-base text-brand-navy scroll-mt-24 outline-none">
        <span className="block mb-1 text-xs font-medium text-slate-500">Steg {granska ? 2 : 1} av 2 · {bank}</span>
        {granska ? 'Stämmer ditt val?' : harAktiva ? 'Lägg till fler konton' : 'Vilka konton använder du i företaget?'}
      </h3>
      <p className="mt-1 text-slate-600">
        {granska
          ? 'När du bekräftar hämtar vi transaktioner upp till två år bakåt från kontona nedan. Sedan hämtar vi nya transaktioner varje morgon.'
          : 'Välj bara företagets konton. Du kan ändra ditt val innan du bekräftar.'}
        {harAktiva && ' Hämtningen från redan aktiva konton fortsätter som vanligt.'}
      </p>
      <ul className="mt-3 space-y-2">
        {(granska ? valda : nya).map((k) => {
          const valt = val.includes(k.konto_hash);
          return (
            <li key={k.konto_hash}>
              {granska ? (
                <div className="border-l-4 border-brand-green bg-brand-mintSurface p-3"><Kontonummer konto={k} /></div>
              ) : (
                <label className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer focus-within:ring-2 focus-within:ring-brand-blue ${valt ? 'border-brand-blue bg-brand-skySurface' : 'border-slate-200 hover:border-brand-sky'}`}>
                  <input
                    type="checkbox"
                    className="mt-0.5 h-5 w-5 shrink-0 accent-brand-navy"
                    checked={valt}
                    disabled={busy}
                    onChange={() => setVal((prev) => valt ? prev.filter((v) => v !== k.konto_hash) : [...prev, k.konto_hash])}
                  />
                  <Kontonummer konto={k} />
                </label>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-xs leading-relaxed text-slate-600">
        {granska ? 'Du kan stoppa hämtningen när som helst under Integrationer.' : 'Jämför med IBAN under kontoinformation i din internetbank. Vänta med att bekräfta om du är osäker.'}
      </p>
      {fel && <p role="alert" className="mt-3 text-brand-error">{fel}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy || !valda.length} onClick={granska ? bekrafta : () => bytSteg(true)}
          className="w-full sm:w-auto py-3 px-4 rounded-xl bg-brand-navy text-white font-semibold hover:opacity-90 disabled:opacity-50">
          {granska ? 'Bekräfta och hämta transaktioner' : valda.length ? `Fortsätt med ${valda.length} ${valda.length === 1 ? 'valt konto' : 'valda konton'}` : 'Fortsätt'}
        </button>
        {granska && (
          <button type="button" disabled={busy} onClick={() => bytSteg(false)} className="w-full sm:w-auto py-3 px-2 font-semibold text-brand-navy underline">
            Ändra kontoval
          </button>
        )}
      </div>
    </div>
  );
}
