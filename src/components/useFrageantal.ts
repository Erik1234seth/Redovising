'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { createClient } from '@/lib/supabase';

/** Hur många frågor kunden inte svarat på än. Läses om när kunden byter sida. */
export function useFrageantal(): number {
  const pathname = usePathname();
  const [antal, setAntal] = useState(0);
  useEffect(() => {
    let av = false;
    (async () => {
      const { data } = await createClient().auth.getSession();
      if (!data.session) return;
      const res = await fetch('/api/fragor?antal=1', { headers: { Authorization: `Bearer ${data.session.access_token}` } });
      if (res.ok && !av) setAntal((await res.json()).antal ?? 0);
    })().catch(() => {});
    return () => { av = true; };
  }, [pathname]);
  return antal;
}
