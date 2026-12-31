'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { createClient } from '@/lib/supabase';
import BankKontoval, { Kontonummer, type BankKonto } from '@/components/BankKontoval';
import BankKoppla from '@/components/BankKoppla';
import BankHamtar from '@/components/BankHamtar';
import { BRAND } from '@/components/Logo';

const NAV_BG = BRAND.navy;

interface ZettleStatus {
  kopplad: boolean;
  status: 'aktiv' | 'utgangen' | null;
  kopplad_at: string | null;
  senast_synkad_at: string | null;
  senaste_fel: string | null;
}

interface ShopifyStatus {
  kopplad: boolean;
  shop: string | null;
  status: 'aktiv' | 'avinstallerad' | null;
  kopplad_at: string | null;
  senast_synkad_at: string | null;
  senaste_fel: string | null;
}

const SHOPIFY_RESULTAT: Record<string, { text: string; ok: boolean }> = {
  kopplad: { text: 'Shopify är kopplat! Vi hämtar butikens försäljning nu.', ok: true },
  avbruten: { text: 'Kopplingen avbröts. Du kan försöka igen när du vill.', ok: false },
  fel: { text: 'Något gick fel när Shopify skulle kopplas. Försök igen.', ok: false },
};

const RESULTAT: Record<string, { text: string; ok: boolean }> = {
  kopplad: { text: 'Zettle är kopplat! Vi hämtar din försäljning nu.', ok: true },
  avbruten: { text: 'Kopplingen avbröts. Du kan försöka igen när du vill.', ok: false },
  fel: { text: 'Något gick fel när Zettle skulle kopplas. Försök igen.', ok: false },
};

function formatTid(iso: string | null) {
  if (!iso) return '–';
  return new Date(iso).toLocaleString('sv-SE', { dateStyle: 'medium', timeStyle: 'short' });
}

/** Appens API-anrop bär sessionen, så servern vet vilken kund det gäller. */
async function api(path: string, init: RequestInit = {}) {
  const { data } = await createClient().auth.getSession();
  return fetch(path, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${data.session?.access_token ?? ''}` },
  });
}

type Meddela = (m: { text: string; ok: boolean } | null) => void;

function ShopifyKort({ meddela }: { meddela: Meddela }) {
  const [shopify, setShopify] = useState<ShopifyStatus | null>(null);
  const [adress, setAdress] = useState('');
  const [busy, setBusy] = useState<'koppla' | 'synka' | 'koppla-bort' | null>(null);
  const startad = useRef(false);

  const laddaStatus = useCallback(async () => {
    const res = await api('/api/shopify');
    if (res.ok) setShopify(await res.json());
  }, []);

  const synka = useCallback(async () => {
    setBusy('synka');
    try {
      const res = await api('/api/shopify', { method: 'POST' });
      const data = await res.json();
      meddela(!res.ok
        ? { text: data.error ?? 'Hämtningen misslyckades.', ok: false }
        : data.klar
          ? { text: `Klart! ${data.ordrar} ordrar hämtade och ${data.dagar} dagar bokförda.`, ok: true }
          : { text: `${data.ordrar} ordrar hämtade. Det finns fler — tryck Hämta nu igen för att fortsätta.`, ok: true });
    } catch {
      meddela({ text: 'Hämtningen misslyckades.', ok: false });
    }
    setBusy(null);
    laddaStatus();
  }, [laddaStatus, meddela]);

  useEffect(() => {
    if (startad.current) return;
    startad.current = true;
    const params = new URLSearchParams(window.location.search);
    const kod = params.get('shopify');
    const resultat = params.get('shopify_resultat');
    if (kod || resultat) window.history.replaceState(null, '', window.location.pathname);

    (async () => {
      // Tillbaka från appen i Shopify-admin med en engångskod: koppla butiken hit
      if (kod) {
        const res = await api('/api/shopify/anslut', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kod }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          meddela({ text: data.error ?? 'Kunde inte koppla butiken.', ok: false });
          laddaStatus();
          return;
        }
        meddela(SHOPIFY_RESULTAT.kopplad);
        await laddaStatus();
        synka();
        return;
      }
      if (resultat && SHOPIFY_RESULTAT[resultat]) {
        meddela(SHOPIFY_RESULTAT[resultat]);
        await laddaStatus();
        if (resultat === 'kopplad') synka();
        return;
      }
      laddaStatus();
    })();
  }, [laddaStatus, synka, meddela]);

  async function koppla() {
    setBusy('koppla');
    const res = await api('/api/shopify/koppla', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shop: adress }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.url) {
      window.location.href = data.url;
      return;
    }
    meddela({ text: data.error ?? 'Kunde inte starta kopplingen.', ok: false });
    setBusy(null);
  }

  async function kopplaBort() {
    if (!window.confirm('Koppla bort Shopify? Appen avinstalleras från butiken. Det som redan är bokfört ligger kvar.')) return;
    setBusy('koppla-bort');
    await api('/api/shopify/koppla', { method: 'DELETE' });
    meddela(null);
    setBusy(null);
    laddaStatus();
  }

  const avinstallerad = shopify?.status === 'avinstallerad';
  const aktiv = shopify?.kopplad && !avinstallerad;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6">
      <div className="flex items-start gap-4">
        <div className="w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0 text-white font-extrabold text-lg" style={{ backgroundColor: NAV_BG }}>
          S
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="font-semibold text-slate-800 text-[15px]">Shopify</p>
            {aktiv && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">Kopplad</span>}
            {avinstallerad && (
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700">Appen är avinstallerad</span>
            )}
          </div>
          <p className="text-sm text-slate-400 mt-0.5 leading-snug">
            Ordrar, returer, Shopify Payments-avgifter och utbetalningar bokförs som en dagskassa per dag.
          </p>

          {shopify?.kopplad && (
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-xs font-semibold text-slate-400 uppercase tracking-wide">Butik</dt>
                <dd className="text-slate-700 mt-0.5 truncate">{shopify.shop}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-slate-400 uppercase tracking-wide">Senast hämtad</dt>
                <dd className="text-slate-700 mt-0.5">{formatTid(shopify.senast_synkad_at)}</dd>
              </div>
            </dl>
          )}
          {shopify?.senaste_fel && (
            <p className="mt-3 text-sm text-rose-600">{shopify.senaste_fel}</p>
          )}

          {(!shopify?.kopplad || avinstallerad) && (
            <input
              value={adress}
              onChange={(e) => setAdress(e.target.value)}
              placeholder="din-butik.myshopify.com"
              className="mt-4 w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
            />
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            {(!shopify?.kopplad || avinstallerad) && (
              <button
                onClick={koppla}
                disabled={busy !== null || shopify === null || !adress.trim()}
                className="px-5 py-2.5 rounded-xl text-sm font-semibold text-white disabled:opacity-60 transition hover:opacity-90"
                style={{ backgroundColor: NAV_BG }}
              >
                {busy === 'koppla' ? 'Skickar dig till Shopify…' : avinstallerad ? 'Koppla om Shopify' : 'Koppla Shopify'}
              </button>
            )}
            {aktiv && (
              <button
                onClick={synka}
                disabled={busy !== null}
                className="px-5 py-2.5 rounded-xl text-sm font-semibold text-white disabled:opacity-60 transition hover:opacity-90"
                style={{ backgroundColor: NAV_BG }}
              >
                {busy === 'synka' ? 'Hämtar…' : 'Hämta nu'}
              </button>
            )}
            {shopify?.kopplad && (
              <button
                onClick={kopplaBort}
                disabled={busy !== null}
                className="px-5 py-2.5 rounded-xl text-sm font-semibold text-slate-500 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 transition"
              >
                Koppla bort
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

interface WooStatus {
  kopplad: boolean;
  url: string | null;
  kopplad_at: string | null;
  senast_synkad_at: string | null;
  senaste_fel: string | null;
}

function WooKort({ meddela }: { meddela: Meddela }) {
  const [woo, setWoo] = useState<WooStatus | null>(null);
  const [adress, setAdress] = useState('');
  const [egenNyckel, setEgenNyckel] = useState(false);
  const [nyckel, setNyckel] = useState('');
  const [hemlighet, setHemlighet] = useState('');
  const [busy, setBusy] = useState<'koppla' | 'synka' | 'koppla-bort' | null>(null);
  const startad = useRef(false);

  const laddaStatus = useCallback(async () => {
    const res = await api('/api/woocommerce');
    if (res.ok) setWoo(await res.json());
  }, []);

  const synka = useCallback(async () => {
    setBusy('synka');
    try {
      const res = await api('/api/woocommerce', { method: 'POST' });
      const data = await res.json();
      const aterbet = data.aterbetalningar ? ` och ${data.aterbetalningar} återbetalningar` : '';
      meddela(!res.ok
        ? { text: data.error ?? 'Hämtningen misslyckades.', ok: false }
        : data.klar
          ? { text: `Klart! ${data.ordrar} betalda ordrar${aterbet} hämtade.`, ok: true }
          : { text: `${data.ordrar} ordrar hämtade. Det finns fler — tryck Hämta nu igen för att fortsätta.`, ok: true });
    } catch {
      meddela({ text: 'Hämtningen misslyckades.', ok: false });
    }
    setBusy(null);
    laddaStatus();
  }, [laddaStatus, meddela]);

  useEffect(() => {
    if (startad.current) return;
    startad.current = true;
    // Tillbaka från godkännandet i kundens WordPress. WooCommerce lägger till success=1 eller 0.
    const params = new URLSearchParams(window.location.search);
    if (params.get('woocommerce') === 'retur') {
      window.history.replaceState(null, '', window.location.pathname);
      if (params.get('success') === '1') {
        meddela({ text: 'WooCommerce är kopplat! Vi hämtar butikens ordrar nu.', ok: true });
        laddaStatus().then(synka);
        return;
      }
      meddela({ text: 'Kopplingen avbröts. Du kan försöka igen när du vill.', ok: false });
    }
    laddaStatus();
  }, [laddaStatus, synka, meddela]);

  async function koppla() {
    setBusy('koppla');
    const res = await api('/api/woocommerce/koppla', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(egenNyckel ? { url: adress, key: nyckel, secret: hemlighet } : { url: adress }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.url) {
      window.location.href = data.url;
      return;
    }
    if (res.ok && data.ok) {
      setNyckel('');
      setHemlighet('');
      meddela({ text: 'WooCommerce är kopplat! Vi hämtar butikens ordrar nu.', ok: true });
      setBusy(null);
      await laddaStatus();
      synka();
      return;
    }
    meddela({ text: data.error ?? 'Kunde inte starta kopplingen.', ok: false });
    setBusy(null);
  }

  async function kopplaBort() {
    if (!window.confirm('Koppla bort WooCommerce? Ordrar som redan hämtats ligger kvar.')) return;
    setBusy('koppla-bort');
    await api('/api/woocommerce/koppla', { method: 'DELETE' });
    meddela(null);
    setBusy(null);
    laddaStatus();
  }

  // Färgerna sätts uttryckligen — annars följer fälten datorns mörka läge och texten blir vit på vitt
  const falt = 'w-full rounded-xl border border-slate-200 bg-white text-slate-800 placeholder:text-slate-400 px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-slate-200';

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6">
      <div className="flex items-start gap-4">
        <div className="w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0 text-white font-extrabold text-lg" style={{ backgroundColor: NAV_BG }}>
          W
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="font-semibold text-slate-800 text-[15px]">WooCommerce</p>
            {woo?.kopplad && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">Kopplad</span>}
          </div>
          <p className="text-sm text-slate-400 mt-0.5 leading-snug">
            Vi hämtar butikens betalda ordrar och återbetalningar varje morgon. Vi kan bara läsa, aldrig ändra något i butiken.
          </p>

          {woo?.kopplad && (
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-xs font-semibold text-slate-400 uppercase tracking-wide">Butik</dt>
                <dd className="text-slate-700 mt-0.5 truncate">{woo.url?.replace(/^https:\/\//, '')}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-slate-400 uppercase tracking-wide">Senast hämtad</dt>
                <dd className="text-slate-700 mt-0.5">{formatTid(woo.senast_synkad_at)}</dd>
              </div>
            </dl>
          )}
          {woo?.senaste_fel && <p className="mt-3 text-sm text-rose-600">{woo.senaste_fel}</p>}

          {woo && !woo.kopplad && (
            <div className="mt-4 flex flex-col gap-2">
              <input value={adress} onChange={(e) => setAdress(e.target.value)} placeholder="https://dinbutik.se" className={falt} />
              {egenNyckel && (
                <>
                  <input value={nyckel} onChange={(e) => setNyckel(e.target.value)} placeholder="Consumer key (ck_…)" className={falt} />
                  <input value={hemlighet} onChange={(e) => setHemlighet(e.target.value)} placeholder="Consumer secret (cs_…)" className={falt} />
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Skapa nyckeln i WordPress under WooCommerce → Inställningar → Avancerat → REST API, med behörigheten Läs.
                  </p>
                </>
              )}
              <button onClick={() => setEgenNyckel(!egenNyckel)} className="self-start text-xs text-slate-400 hover:text-slate-600 underline">
                {egenNyckel ? 'Koppla via godkännande i stället' : 'Har du skapat en API-nyckel själv?'}
              </button>
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            {woo && !woo.kopplad && (
              <button
                onClick={koppla}
                disabled={busy !== null || !adress.trim() || (egenNyckel && (!nyckel.trim() || !hemlighet.trim()))}
                className="px-5 py-2.5 rounded-xl text-sm font-semibold text-white disabled:opacity-60 transition hover:opacity-90"
                style={{ backgroundColor: NAV_BG }}
              >
                {busy === 'koppla' ? (egenNyckel ? 'Provar nyckeln…' : 'Skickar dig till din butik…') : 'Koppla WooCommerce'}
              </button>
            )}
            {woo?.kopplad && (
              <button
                onClick={synka}
                disabled={busy !== null}
                className="px-5 py-2.5 rounded-xl text-sm font-semibold text-white disabled:opacity-60 transition hover:opacity-90"
                style={{ backgroundColor: NAV_BG }}
              >
                {busy === 'synka' ? 'Hämtar…' : 'Hämta nu'}
              </button>
            )}
            {woo?.kopplad && (
              <button
                onClick={kopplaBort}
                disabled={busy !== null}
                className="px-5 py-2.5 rounded-xl text-sm font-semibold text-slate-500 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 transition"
              >
                Koppla bort
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

interface BankKoppling {
  session_id: string;
  aspsp_name: string;
  status: 'aktiv' | 'utgangen';
  giltig_till: string | null;
  kopplad_at: string;
  senast_synkad_at: string | null;
  senaste_fel: string | null;
  konton: BankKonto[];
}

interface BankTransaktion {
  transaktion_id: string;
  konto_hash: string;
  bokforingsdag: string;
  belopp_ore: number;
  valuta: string;
  text: string | null;
  motpart: string | null;
  /** Det banken skickat utöver det vanliga; bara det som finns är med */
  falt: {
    kopdag?: string;
    ocr?: string;
    utlandskt_belopp?: { belopp: number; valuta: string; kurs?: number };
    motpart_konto?: string;
    motpart_namn?: string;
    typ?: string;
    branschkod?: string;
  };
}

interface BankStatus {
  kopplingar: BankKoppling[];
  senaste: BankTransaktion[];
}

/** De uppgifter banken skickat om transaktionen, i en rad under den. */
function bankDetaljer(t: BankTransaktion, kontonamn: string | null): string[] {
  const f = t.falt;
  const ub = f.utlandskt_belopp;
  return [
    f.kopdag && f.kopdag !== t.bokforingsdag ? `Köpdag ${f.kopdag}` : null,
    f.typ ?? null,
    t.motpart && t.text && t.text !== t.motpart ? t.text : null,
    f.motpart_konto ? `Konto ${f.motpart_konto}` : null,
    f.ocr ? `OCR ${f.ocr}` : null,
    ub ? `${ub.belopp.toLocaleString('sv-SE', { style: 'currency', currency: ub.valuta })}${ub.kurs ? ` (kurs ${ub.kurs.toLocaleString('sv-SE')})` : ''}` : null,
    f.branschkod ? `Branschkod ${f.branschkod}` : null,
    kontonamn,
  ].filter((x): x is string => !!x);
}

function BankRad({ t, kontonamn }: { t: BankTransaktion; kontonamn: string | null }) {
  const detaljer = bankDetaljer(t, kontonamn);
  return (
    <li className="py-2">
      <div className="flex items-baseline gap-3">
        <span className="text-slate-400 tabular-nums flex-shrink-0">{t.bokforingsdag}</span>
        <span className="text-slate-600 truncate flex-1">{t.motpart || t.text || '–'}</span>
        <span className={`tabular-nums flex-shrink-0 ${t.belopp_ore < 0 ? 'text-slate-700' : 'text-emerald-700'}`}>
          {formatBelopp(t.belopp_ore, t.valuta)}
        </span>
      </div>
      {detaljer.length > 0 && (
        <p className="mt-0.5 text-xs text-slate-400 break-words sm:pl-[6.5rem]">{detaljer.join(' · ')}</p>
      )}
    </li>
  );
}

const BANK_RESULTAT: Record<string, { text: string; ok: boolean }> = {
  kopplad: { text: 'Banken är kopplad! Vi hämtar transaktionerna nu.', ok: true },
  valj: { text: 'Banken är ansluten. Välj och bekräfta vilka konton vi ska hämta transaktioner från.', ok: true },
  avbruten: { text: 'Bankkopplingen avbröts. Du kan försöka igen när du vill.', ok: false },
  fel: { text: 'Något gick fel när banken skulle kopplas. Försök igen.', ok: false },
};

/**
 * Varje hämtning tar om de senaste dagarna, så antalet hämtade säger inte hur
 * mycket som är nytt. Visa nya och totalt i stället.
 */
function synkMeddelande(data: { transaktioner?: number; nya?: number | null; totalt?: number | null }) {
  const tal = (n: number) => n.toLocaleString('sv-SE');
  if (data.nya == null || data.totalt == null) return `Klart! Banken är hämtad (${tal(data.transaktioner ?? 0)} transaktioner kontrollerade).`;
  const nya = data.nya === 0 ? 'Inga nya transaktioner' : data.nya === 1 ? '1 ny transaktion' : `${tal(data.nya)} nya transaktioner`;
  return `Klart! ${nya}. Totalt ${tal(data.totalt)} transaktioner från banken.`;
}

function kontoText(a: BankKonto) {
  const nr = a.iban?.replace(/\s/g, '');
  return [a.namn, nr ? `•••• ${nr.slice(-4)}` : null].filter(Boolean).join(' · ') || 'Konto';
}

function formatBelopp(ore: number, valuta: string) {
  return (ore / 100).toLocaleString('sv-SE', { style: 'currency', currency: valuta || 'SEK' });
}

function BankKort({ meddela }: { meddela: Meddela }) {
  const [bank, setBank] = useState<BankStatus | null>(null);
  const [visaVal, setVisaVal] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [alla, setAlla] = useState<BankTransaktion[] | null>(null);
  const [visaAlla, setVisaAlla] = useState(false);
  /** Första hämtningen efter en ny koppling, som går längre bakåt och tar längre tid. */
  const [forstaHamtning, setForstaHamtning] = useState(false);
  const [visaNya, setVisaNya] = useState(false);
  const [bortval, setBortval] = useState<BankKonto | null>(null);
  const startad = useRef(false);

  const laddaAlla = useCallback(async () => {
    const res = await api('/api/bank?alla=1');
    const data = await res.json().catch(() => ({}));
    if (res.ok) setAlla(data.transaktioner ?? []);
    else meddela({ text: data.error ?? 'Kunde inte hämta transaktionerna.', ok: false });
    return res.ok;
  }, [meddela]);

  const laddaStatus = useCallback(async () => {
    const res = await api('/api/bank');
    if (res.ok) setBank(await res.json());
    // En öppen lista över alla följer med när nya transaktioner hämtats
    setAlla(null);
    setVisaAlla(false);
  }, []);

  async function vaxlaAlla() {
    if (visaAlla) { setVisaAlla(false); return; }
    if (!alla) {
      setBusy('alla');
      const ok = await laddaAlla();
      setBusy(null);
      if (!ok) return;
    }
    setVisaAlla(true);
  }

  const synka = useCallback(async () => {
    setBusy('synka');
    try {
      const res = await api('/api/bank', { method: 'POST' });
      const data = await res.json();
      meddela(!res.ok
        ? { text: data.error ?? 'Hämtningen misslyckades.', ok: false }
        : data.fel?.length
          ? { text: data.fel.join(' '), ok: false }
          : { text: synkMeddelande(data), ok: true });
    } catch {
      meddela({ text: 'Hämtningen misslyckades.', ok: false });
    }
    // Rutan om hämtningen står kvar tills de nya raderna syns
    try {
      await laddaStatus();
    } catch {
      meddela({ text: 'Kunde inte uppdatera banköversikten. Ladda om sidan.', ok: false });
    } finally {
      setBusy(null);
      setForstaHamtning(false);
    }
  }, [laddaStatus, meddela]);

  useEffect(() => {
    if (startad.current) return;
    startad.current = true;
    // Tillbaka från banken: visa utfallet, rensa adressraden och gör första hämtningen
    const resultat = new URLSearchParams(window.location.search).get('bank');
    if (resultat && BANK_RESULTAT[resultat]) {
      window.history.replaceState(null, '', window.location.pathname);
      if (resultat === 'kopplad') {
        // Rutan för första hämtningen säger att banken är kopplad, så ingen grön rad ovanpå
        meddela(null);
        setForstaHamtning(true);
        laddaStatus().then(synka);
        return;
      }
      if (resultat === 'valj') setVisaNya(true);
      meddela(BANK_RESULTAT[resultat]);
    }
    laddaStatus();
  }, [laddaStatus, synka, meddela]);

  const kopplingsfel = useCallback((text: string) => meddela({ text, ok: false }), [meddela]);

  async function bekrafta(k: BankKoppling, bekraftade: string[]) {
    setBusy('bekrafta');
    meddela(null);
    try {
      const res = await api('/api/bank', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: k.session_id, bekraftade }),
      }).catch(() => null);
      if (!res) throw new Error('Anslutningen bröts. Ladda om sidan och kontrollera dina val.');
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error ?? 'Kunde inte bekräfta valet.');
      setVisaNya(false);
      setForstaHamtning(true);
      setBank((prev) => prev && {
        ...prev,
        kopplingar: prev.kopplingar.map((b) => b.session_id !== k.session_id ? b : {
          ...b, konton: b.konton.map((a) => bekraftade.includes(a.konto_hash) ? { ...a, vald: true } : a),
        }),
      });
      await synka();
    } finally {
      setBusy(null);
      setForstaHamtning(false);
    }
  }

  async function valjBort(a: BankKonto, rensa = false) {
    setBusy(a.konto_hash);
    setBortval(null);
    const res = await api('/api/bank', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ konto_hash: a.konto_hash, vald: false, rensa }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) {
      meddela({ text: data.error ?? 'Kunde inte spara valet.', ok: false });
      return;
    }
    meddela({
      text: rensa
        ? `Vi läser inte längre ${kontoText(a)}. ${data.borttagna} hämtade transaktioner togs bort${data.kvar ? `, ${data.kvar} som redan bokförts ligger kvar` : ''}.`
        : `Vi läser inte längre ${kontoText(a)}. Det som redan hämtats ligger kvar.`,
      ok: true,
    });
    laddaStatus();
  }

  async function kopplaBort(k: BankKoppling) {
    if (!window.confirm(`Koppla bort ${k.aspsp_name}? Transaktioner som redan hämtats ligger kvar.`)) return;
    setBusy(k.session_id);
    await api('/api/bank/koppla', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: k.session_id }),
    });
    meddela(null);
    setBusy(null);
    laddaStatus();
  }

  const harVal = bank?.kopplingar.some((k) => k.status === 'aktiv' && k.konton.some((a) => a.vald));
  // Kontots namn på varje rad, men bara när kunden har fler än ett konto
  const allaKonton = bank?.kopplingar.flatMap((k) => k.konton) ?? [];
  const kontonamn = (hash: string) =>
    allaKonton.length > 1 ? allaKonton.find((a) => a.konto_hash === hash)?.namn ?? null : null;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6">
      <div className="flex items-start gap-4">
        <div className="hidden sm:flex w-12 h-12 rounded-xl items-center justify-center flex-shrink-0 text-white font-extrabold text-lg bg-brand-navy">B</div>
        <div className="flex-1 min-w-0">
          <h2 className="font-semibold text-slate-800 text-[15px]">Bankkonto</h2>
          <p className="text-sm text-slate-500 mt-0.5 leading-snug">
            Vi kan bara läsa transaktioner. Vi kan aldrig flytta pengar eller göra betalningar.
          </p>

          {bank?.kopplingar.map((k) => {
            const valda = k.konton.filter((a) => a.vald);
            const aktiv = k.status === 'aktiv';
            const kontoval = (
              <BankKontoval bank={k.aspsp_name} konton={k.konton} busy={busy !== null} onBekrafta={(val) => bekrafta(k, val)} />
            );
            return (
              <div key={k.session_id} className="mt-4 rounded-xl border border-slate-100 p-4">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-semibold text-slate-700 text-sm">{k.aspsp_name}</p>
                  {k.status === 'utgangen' && (
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700">Behöver kopplas om</span>
                  )}
                </div>
                {aktiv && !valda.length && (
                  <p className="mt-2 text-sm font-medium text-amber-800">
                    {k.konton.length ? 'Banken är ansluten. Hämtningen börjar först när du bekräftar ditt kontoval.' : 'Banken lämnade inga konton. Koppla om banken eller kontakta oss.'}
                  </p>
                )}
                {valda.length > 0 && (
                  <p className="mt-2 text-sm font-semibold text-brand-green">{aktiv ? 'Aktiva konton' : 'Tidigare valda konton'}</p>
                )}
                <ul className="divide-y divide-slate-100">
                  {valda.map((a) => (
                    <li key={a.konto_hash} className="py-3">
                      <Kontonummer konto={a} />
                      {bortval?.konto_hash !== a.konto_hash && (
                        <button type="button" className="mt-2 text-sm font-semibold underline text-slate-600"
                          disabled={busy !== null} onClick={() => setBortval(a)}>
                          Sluta hämta
                        </button>
                      )}
                      {bortval?.konto_hash === a.konto_hash && (
                        <div className="ml-9 mt-1 mb-2 rounded-xl bg-slate-50 border border-slate-100 p-3">
                          <p className="text-sm text-slate-600">Sluta läsa det här kontot. Vad ska hända med transaktionerna vi redan hämtat?</p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            <button
                              onClick={() => valjBort(a, true)}
                              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white hover:opacity-90 transition"
                              style={{ backgroundColor: BRAND.error }}
                            >
                              Ta bort dem
                            </button>
                            <button
                              onClick={() => valjBort(a)}
                              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 transition"
                            >
                              Behåll dem
                            </button>
                            <button
                              onClick={() => setBortval(null)}
                              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-slate-600 transition"
                            >
                              Avbryt
                            </button>
                          </div>
                          <p className="mt-2 text-xs text-slate-400">Transaktioner som redan bokförts tas aldrig bort.</p>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
                {aktiv && k.konton.length > valda.length && (valda.length === 0 ? kontoval : (
                  <details open={visaNya} className="mt-2" key={JSON.stringify(valda.map((a) => a.konto_hash))}>
                    <summary className="cursor-pointer text-sm font-semibold text-brand-navy">Välj fler konton</summary>
                    {kontoval}
                  </details>
                ))}
                <dl className="mt-4 grid sm:grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-xs font-semibold text-slate-400 uppercase tracking-wide">Senast hämtad</dt>
                    <dd className="text-slate-700 mt-0.5">{valda.length ? formatTid(k.senast_synkad_at) : '–'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold text-slate-400 uppercase tracking-wide">Medgivande till</dt>
                    <dd className="text-slate-700 mt-0.5">{k.giltig_till ? new Date(k.giltig_till).toLocaleDateString('sv-SE') : '–'}</dd>
                  </div>
                </dl>
                {k.senaste_fel && <p className="mt-3 text-sm text-rose-600">{k.senaste_fel}</p>}
                <button
                  onClick={() => kopplaBort(k)}
                  disabled={busy !== null}
                  className="mt-3 px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 transition"
                >
                  Koppla bort
                </button>
              </div>
            );
          })}

          {visaVal && (
            <div className="mt-4">
              <BankKoppla tillbaka="/integrationer" onAvbryt={() => setVisaVal(false)} onFel={kopplingsfel} />
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            {!visaVal && (
              <button
                onClick={() => setVisaVal(true)}
                disabled={busy !== null || bank === null}
                className="px-5 py-2.5 rounded-xl text-sm font-semibold text-white disabled:opacity-60 transition hover:opacity-90"
                style={{ backgroundColor: NAV_BG }}
              >
                {bank?.kopplingar.length ? 'Koppla en bank till' : 'Koppla bank'}
              </button>
            )}
            {harVal && (
              <button
                onClick={synka}
                disabled={busy !== null}
                className="px-5 py-2.5 rounded-xl text-sm font-semibold text-white disabled:opacity-60 transition hover:opacity-90"
                style={{ backgroundColor: NAV_BG }}
              >
                {busy === 'synka' ? 'Hämtar…' : 'Hämta nu'}
              </button>
            )}
          </div>

          {busy === 'bekrafta' && <p role="status" className="mt-3 text-sm">Sparar kontoval…</p>}
          {busy === 'synka' && <div className="mt-4"><BankHamtar forsta={forstaHamtning} /></div>}

          {!!bank?.senaste.length && (
            <div className="mt-5">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide">
                  {visaAlla && alla ? `Alla transaktioner (${alla.length})` : 'Senaste transaktioner'}
                </p>
                <button
                  onClick={vaxlaAlla}
                  disabled={busy !== null}
                  className="text-sm font-semibold hover:underline disabled:opacity-60"
                  style={{ color: NAV_BG }}
                >
                  {busy === 'alla' ? 'Hämtar…' : visaAlla ? 'Visa färre' : 'Visa alla'}
                </button>
              </div>
              <ul className={`mt-2 divide-y divide-slate-100 text-sm ${visaAlla ? 'max-h-[32rem] overflow-y-auto pr-1' : ''}`}>
                {(visaAlla && alla ? alla : bank.senaste).map((t) => (
                  <BankRad key={`${t.konto_hash}:${t.transaktion_id}`} t={t} kontonamn={kontonamn(t.konto_hash)} />
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function IntegrationerPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [zettle, setZettle] = useState<ZettleStatus | null>(null);
  const [busy, setBusy] = useState<'koppla' | 'synka' | 'koppla-bort' | null>(null);
  const [meddelande, setMeddelande] = useState<{ text: string; ok: boolean } | null>(null);
  const startadSynk = useRef(false);

  useEffect(() => {
    if (!loading && !user) router.push('/auth/login');
  }, [user, loading, router]);

  const laddaStatus = useCallback(async () => {
    const res = await api('/api/zettle');
    if (res.ok) setZettle(await res.json());
  }, []);

  const synka = useCallback(async () => {
    setBusy('synka');
    try {
      const res = await api('/api/zettle', { method: 'POST' });
      const data = await res.json();
      setMeddelande(res.ok
        ? { text: `Klart! ${data.kop} köp hämtade och ${data.dagar} dagar bokförda.`, ok: true }
        : { text: data.error ?? 'Hämtningen misslyckades.', ok: false });
    } catch {
      setMeddelande({ text: 'Hämtningen misslyckades.', ok: false });
    }
    setBusy(null);
    laddaStatus();
  }, [laddaStatus]);

  useEffect(() => {
    if (!user) return;
    laddaStatus();

    // Tillbaka från Zettle: visa utfallet, rensa adressraden och gör första hämtningen
    const resultat = new URLSearchParams(window.location.search).get('zettle');
    if (resultat && RESULTAT[resultat]) {
      setMeddelande(RESULTAT[resultat]);
      window.history.replaceState(null, '', window.location.pathname);
      if (resultat === 'kopplad' && !startadSynk.current) {
        startadSynk.current = true;
        synka();
      }
    }
  }, [user, laddaStatus, synka]);

  async function koppla() {
    setBusy('koppla');
    const res = await api('/api/zettle/koppla', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.url) {
      window.location.href = data.url;
      return;
    }
    setMeddelande({ text: data.error ?? 'Kunde inte starta kopplingen.', ok: false });
    setBusy(null);
  }

  async function kopplaBort() {
    if (!window.confirm('Koppla bort Zettle? Det som redan är bokfört ligger kvar.')) return;
    setBusy('koppla-bort');
    await api('/api/zettle/koppla', { method: 'DELETE' });
    setMeddelande(null);
    setBusy(null);
    laddaStatus();
  }

  if (loading || !user) {
    return (
      <div className="flex-1 flex items-center justify-center h-screen bg-slate-50">
        <div className="w-5 h-5 border-2 border-slate-300 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const utgangen = zettle?.status === 'utgangen';

  return (
    <div className="flex flex-col min-h-full bg-slate-50">
      <div className="px-4 sm:px-8 pt-8 sm:pt-12 pb-6">
        <p className="text-sm font-medium text-slate-400 mb-1">Integrationer</p>
        <h1 className="text-3xl font-extrabold text-slate-800 tracking-tight">Koppla dina system</h1>
        <p className="text-slate-400 text-sm mt-2">Koppla din kassa, webbutik eller bank så hämtar vi uppgifterna automatiskt varje morgon.</p>
      </div>

      <div className="px-4 sm:px-8 pb-12 max-w-2xl flex flex-col gap-5">
        {meddelande && (
          <div className={`rounded-xl px-4 py-3 text-sm font-medium ${meddelande.ok ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}`}>
            {meddelande.text}
          </div>
        )}

        <BankKort meddela={setMeddelande} />

        <div className="bg-white rounded-2xl border border-slate-200 p-6">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0 text-white font-extrabold text-lg" style={{ backgroundColor: NAV_BG }}>
              Z
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="font-semibold text-slate-800 text-[15px]">Zettle</p>
                {zettle?.kopplad && !utgangen && (
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">Kopplad</span>
                )}
                {utgangen && (
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700">Behöver kopplas om</span>
                )}
              </div>
              <p className="text-sm text-slate-400 mt-0.5 leading-snug">
                Försäljning per momssats, betalsätt, avgifter och utbetalningar bokförs som en dagskassa per dag.
              </p>

              {zettle?.kopplad && (
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-xs font-semibold text-slate-400 uppercase tracking-wide">Kopplad</dt>
                    <dd className="text-slate-700 mt-0.5">{formatTid(zettle.kopplad_at)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold text-slate-400 uppercase tracking-wide">Senast hämtad</dt>
                    <dd className="text-slate-700 mt-0.5">{formatTid(zettle.senast_synkad_at)}</dd>
                  </div>
                </dl>
              )}
              {zettle?.senaste_fel && !meddelande && (
                <p className="mt-3 text-sm text-rose-600">{zettle.senaste_fel}</p>
              )}

              <div className="mt-5 flex flex-wrap gap-2">
                {(!zettle?.kopplad || utgangen) && (
                  <button
                    onClick={koppla}
                    disabled={busy !== null || zettle === null}
                    className="px-5 py-2.5 rounded-xl text-sm font-semibold text-white disabled:opacity-60 transition hover:opacity-90"
                    style={{ backgroundColor: NAV_BG }}
                  >
                    {busy === 'koppla' ? 'Skickar dig till Zettle…' : utgangen ? 'Koppla om Zettle' : 'Koppla Zettle'}
                  </button>
                )}
                {zettle?.kopplad && !utgangen && (
                  <button
                    onClick={synka}
                    disabled={busy !== null}
                    className="px-5 py-2.5 rounded-xl text-sm font-semibold text-white disabled:opacity-60 transition hover:opacity-90"
                    style={{ backgroundColor: NAV_BG }}
                  >
                    {busy === 'synka' ? 'Hämtar…' : 'Hämta nu'}
                  </button>
                )}
                {zettle?.kopplad && (
                  <button
                    onClick={kopplaBort}
                    disabled={busy !== null}
                    className="px-5 py-2.5 rounded-xl text-sm font-semibold text-slate-500 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 transition"
                  >
                    Koppla bort
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        <ShopifyKort meddela={setMeddelande} />

        <WooKort meddela={setMeddelande} />

        {zettle?.kopplad && !utgangen && (
          <p className="text-xs text-slate-400 leading-relaxed px-1">
            Skicka inte in Zettle-exporter som underlag nu när kontot är kopplat — då bokförs försäljningen dubbelt.
          </p>
        )}
      </div>
    </div>
  );
}
