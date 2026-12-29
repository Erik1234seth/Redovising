'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { createClient } from '@/lib/supabase';
import Bokslutsvy from '@/components/Bokslutsvy';
import type { BesvaradFraga, Bokslutssvar } from '@/lib/bokslut/typer';

/**
 * Frågorna inför bokslutet: app.enklabokslut.se/fragor/bokslut. Mejlet länkar
 * hit med samma personliga länk som till de andra frågorna (../page), så
 * kunden behöver inte logga in. Hur det ser ut står i @/components/Bokslutsvy.
 */

const SIDAN = '/fragor/bokslut';
const viaLank = () => new URLSearchParams(window.location.search).has('lank');

async function api(path: string, body?: unknown) {
  const headers: Record<string, string> = body ? { 'Content-Type': 'application/json' } : {};
  if (!viaLank()) headers.Authorization = `Bearer ${(await createClient().auth.getSession()).data.session?.access_token ?? ''}`;
  const res = await fetch(path, body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers });
  const json = await res.json().catch(() => ({}));
  if (res.status === 401) throw new Utloggad();
  if (!res.ok) throw new Error(json.error ?? 'Något gick fel. Försök igen om en stund.');
  return json;
}
class Utloggad extends Error { message = 'Länken har gått ut. Ladda om sidan och logga in för att fortsätta.'; }

const sparaSvar = (id: string, svar: Bokslutssvar) => api('/api/fragor/bokslut', { id, svar });

async function laddaUpp(fraga: string, falt: string, f: File): Promise<string> {
  const uppgifter = { fraga, falt, fileName: f.name, size: f.size, mimeType: f.type };
  const { path, signedUrl } = await api('/api/fragor/bokslut/fil', { action: 'prepare', ...uppgifter });
  const put = await fetch(signedUrl, { method: 'PUT', headers: { 'Content-Type': f.type || 'application/octet-stream' }, body: f });
  if (!put.ok) throw new Error(`${f.name} gick inte att ladda upp. Försök igen.`);
  return (await api('/api/fragor/bokslut/fil', { action: 'confirm', path, ...uppgifter })).id;
}

export default function BokslutsfragorPage() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const [data, setData] = useState<{ ar: number; kund: string; fragor: BesvaradFraga[] } | null>(null);
  const [fel, setFel] = useState('');
  const [gast, setGast] = useState(false);

  const loggaIn = useCallback(() => router.replace(`/auth/login?redirect=${encodeURIComponent(SIDAN)}`), [router]);
  const ladda = useCallback(async () => {
    setFel('');
    try {
      setData(await api('/api/fragor/bokslut'));
    } catch (err) {
      if (err instanceof Utloggad) { loggaIn(); return; }
      setFel(err instanceof Error && err.message ? err.message : 'Frågorna gick inte att hämta.');
    }
  }, [loggaIn]);

  const userId = user?.id;
  useEffect(() => {
    if (viaLank()) { setGast(true); ladda(); return; }
    if (loading) return;
    if (!userId) loggaIn(); else ladda();
  }, [loading, userId, ladda, loggaIn]);

  return <Bokslutsvy ar={data?.ar ?? null} fragor={data?.fragor ?? null} utkastNyckel={data?.kund} fel={fel} onForsokIgen={ladda} sparaSvar={sparaSvar} laddaUpp={laddaUpp} gast={gast && !userId} />;
}
