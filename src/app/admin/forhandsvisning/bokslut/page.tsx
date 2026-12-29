'use client';

import { useCallback, useEffect, useState } from 'react';
import Bokslutsvy from '@/components/Bokslutsvy';
import type { BesvaradFraga } from '@/lib/bokslut/typer';
import { Avstangd } from '../_avstangd';

/** Kundens frågor inför bokslutet för byrån. Går att klicka igenom hela vägen, men inget sparas eller laddas upp. */

const sparaInget = async () => {};
const laddaInteUpp = async (_fraga: string, _falt: string, fil: File) => fil.name;

export default function ForhandsvisningBokslut() {
  const [data, setData] = useState<{ ar: number; fragor: BesvaradFraga[] } | null>(null);
  const [fel, setFel] = useState('');

  const ladda = useCallback(async () => {
    setFel('');
    const id = new URLSearchParams(window.location.search).get('userId') ?? '';
    try {
      const res = await fetch(`/api/admin/bokslutsfragor?userId=${encodeURIComponent(id)}&visa=kund`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setData(json);
    } catch (err) {
      setFel(err instanceof Error && err.message ? err.message : 'Frågorna gick inte att hämta.');
    }
  }, []);
  useEffect(() => { ladda(); }, [ladda]);

  return <Avstangd><Bokslutsvy ar={data?.ar ?? null} fragor={data?.fragor ?? null} fel={fel} onForsokIgen={ladda} sparaSvar={sparaInget} laddaUpp={laddaInteUpp} gast /></Avstangd>;
}
