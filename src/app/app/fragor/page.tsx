'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { createClient } from '@/lib/supabase';
import Fragevy from '@/components/Fragevy';
import type { KundensFraga, Svar } from '@/lib/kundfragor/typer';

/**
 * Frågorna vi har om kundens kvitton och fakturor: app.enklabokslut.se/fragor.
 * Mejlet länkar hit. En fråga i taget, med underlaget bredvid. Varje svar
 * sparas direkt, så kunden kan sluta mitt i och fortsätta senare. Hur det ser
 * ut står i @/components/Fragevy.
 *
 * Länken i mejlet är personlig: då är kunden känd genom en kaka och behöver
 * inte logga in (?lank=1, se @/lib/kundfragor/lank). Alla andra får logga in.
 * Ligger utan sidomeny och låsning (BARE_PREFIXES i AppShell) och sköter
 * inloggningen själv, så att man alltid kommer tillbaka hit.
 */

const SIDAN = '/fragor';

/** Kom kunden via länken i mejlet? Då gäller den, också när någon annan är inloggad i webbläsaren. */
const viaLank = () => new URLSearchParams(window.location.search).has('lank');

async function api(path: string, init: RequestInit = {}) {
  if (viaLank()) return fetch(path, init);
  const { data } = await createClient().auth.getSession();
  return fetch(path, { ...init, headers: { ...init.headers, Authorization: `Bearer ${data.session?.access_token ?? ''}` } });
}

async function apiJson(path: string, body: unknown) {
  const res = await api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? 'Något gick fel. Försök igen om en stund.');
  return json;
}

/** Laddar upp filerna och svarar med deras id. */
async function laddaUpp(frageId: string, filer: File[]): Promise<string[]> {
  const ids: string[] = [];
  for (const f of filer) {
    const uppgifter = { fraga: frageId, fileName: f.name, size: f.size, mimeType: f.type };
    const { path, signedUrl } = await apiJson('/api/fragor/fil', { action: 'prepare', ...uppgifter });
    const put = await fetch(signedUrl, { method: 'PUT', headers: { 'Content-Type': f.type || 'application/octet-stream' }, body: f });
    if (!put.ok) throw new Error(`${f.name} gick inte att ladda upp. Försök igen.`);
    ids.push((await apiJson('/api/fragor/fil', { action: 'confirm', path, ...uppgifter })).id);
  }
  return ids;
}

const sparaSvar = (id: string, svar: Svar) => apiJson('/api/fragor', { id, svar });

async function hamtaPdf(id: string): Promise<string[]> {
  const res = await api(`/api/fragor/fil?id=${id}`);
  const json = await res.json();
  if (!res.ok || !json.bilder?.length) throw new Error(json.error ?? 'Inga sidor');
  return json.bilder;
}

export default function FragorPage() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const [fragor, setFragor] = useState<KundensFraga[] | null>(null);
  const [fel, setFel] = useState('');
  const [gast, setGast] = useState(false);

  const loggaIn = useCallback(() => router.replace(`/auth/login?redirect=${encodeURIComponent(SIDAN)}`), [router]);
  const ladda = useCallback(async () => {
    setFel('');
    try {
      const res = await api('/api/fragor');
      if (res.status === 401) { loggaIn(); return; }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setFragor(json.fragor as KundensFraga[]);
    } catch (err) {
      setFel(err instanceof Error && err.message ? err.message : 'Frågorna gick inte att hämta.');
    }
  }, [loggaIn]);

  const userId = user?.id;
  useEffect(() => {
    if (viaLank()) { setGast(true); ladda(); return; }
    if (loading) return;
    if (!userId) loggaIn(); else ladda();
  }, [loading, userId, ladda, loggaIn]);

  return <Fragevy fragor={fragor} fel={fel} onForsokIgen={ladda} sparaSvar={sparaSvar} laddaUpp={laddaUpp} hamtaPdf={hamtaPdf} gast={gast && !userId} />;
}
