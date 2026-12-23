import { createElement } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { FakturaPDFData } from '@/components/FakturaPDF';
import { fakturaTexter } from '@/lib/fakturasprak';
import type { FakturaMejl } from './mejl';

/**
 * Kundens egen faktura eller offert, läst och ritad på servern, för mobilappen.
 * Webben bygger samma PDF i webbläsaren (app/fakturor/[id]) med samma komponent.
 */

type Rad = FakturaPDFData['rader'][number];
type Faktura = Omit<FakturaPDFData, `säljar_${string}`> & { id: string };
interface Profil {
  full_name: string | null; company_name: string | null; org_nr: string | null; phone: string | null; email: string | null;
  adress: string | null; postnummer: string | null; ort: string | null; momsnr: string | null;
}
export interface FakturaMedSaljare { faktura: Faktura; profil: Profil }

/** Null när fakturan inte finns eller inte är kundens. */
export async function lasFaktura(supabase: SupabaseClient, userId: string, id: string): Promise<FakturaMedSaljare | null> {
  const [f, p] = await Promise.all([
    supabase.from('fakturor').select('*').eq('id', id).eq('user_id', userId).maybeSingle(),
    supabase.from('profiles').select('full_name, company_name, org_nr, phone, email, adress, postnummer, ort, momsnr').eq('id', userId).single(),
  ]);
  if (f.error || p.error) throw new Error((f.error ?? p.error)!.message);
  return f.data ? { faktura: f.data as Faktura, profil: p.data as Profil } : null;
}

export const filnamn = ({ faktura: f }: FakturaMedSaljare) => `${fakturaTexter(f.sprak, f.dokumenttyp ?? 'faktura').dok.namn}-${f.faktura_nr}`;

export async function fakturaPdf({ faktura: f, profil: p }: FakturaMedSaljare): Promise<Buffer> {
  const [{ renderToBuffer }, { FakturaPDF }] = await Promise.all([import('@react-pdf/renderer'), import('@/components/FakturaPDF')]);
  const data: FakturaPDFData = {
    ...f,
    säljar_namn: p.full_name ?? '', säljar_foretag: p.company_name, säljar_org_nr: p.org_nr, säljar_telefon: p.phone, säljar_email: p.email,
    säljar_adress: p.adress, säljar_postnummer: p.postnummer, säljar_ort: p.ort, säljar_momsnr: p.momsnr,
  };
  // FakturaPDF ger ett Document, men typen på elementet är komponentens egen
  return renderToBuffer(createElement(FakturaPDF, { data }) as unknown as Parameters<typeof renderToBuffer>[0]);
}

const dag = (d: string) => new Date(d).toLocaleDateString('sv-SE');

export function fakturaMejl(fs: FakturaMedSaljare, to: string): FakturaMejl {
  const { faktura: f, profil: p } = fs;
  const rader: Rad[] = f.rader ?? [];
  const netto = (r: Rad) => r.antal * r.apris;
  const momsByRate = [25, 12, 6].map((sats) => {
    const n = rader.filter((r) => r.momssats === sats).reduce((s, r) => s + netto(r), 0);
    return { sats, netto: n, belopp: n * sats / 100 };
  }).filter((m) => m.belopp > 0);
  const totalExkl = rader.reduce((s, r) => s + netto(r), 0);
  return {
    to,
    fakturaName: filnamn(fs),
    fakturaId: f.id,
    fakturaInfo: {
      faktura_nr: f.faktura_nr, faktura_datum: dag(f.faktura_datum), forfallo_datum: dag(f.forfallo_datum),
      betalningsdagar: Math.round((Date.parse(f.forfallo_datum) - Date.parse(f.faktura_datum)) / 86_400_000),
    },
    säljarInfo: {
      company_name: p.company_name ?? '', full_name: p.full_name ?? '', adress: p.adress ?? '', postnummer: p.postnummer ?? '', ort: p.ort ?? '',
      org_nr: p.org_nr ?? '', momsnr: p.momsnr ?? '', email: p.email ?? '',
    },
    kundInfo: {
      namn: f.kund_namn, org_nr: f.kund_org_nr ?? '', vat_nr: f.kund_vat_nr ?? '', adress: f.kund_adress ?? '', postnummer: f.kund_postnummer ?? '',
      ort: f.kund_ort ?? '', email: f.kund_email ?? '',
    },
    rader, momsByRate, totalExkl, totalInkl: totalExkl + momsByRate.reduce((s, m) => s + m.belopp, 0),
    betalningsinfo: f.betalningsinfo, husavdrag: f.husavdrag, dokumenttyp: f.dokumenttyp, valuta: f.valuta, sprak: f.sprak,
  };
}
