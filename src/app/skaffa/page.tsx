import { redirect } from 'next/navigation';

// Upplägget och priset står i Bli kund-popupen sedan 2026-12-19. Gamla länkar hit öppnar den.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const q = new URLSearchParams({ start: 'bli-kund', k: 'skaffa' });
  if (typeof sp.ref === 'string') q.set('ref', sp.ref);
  redirect(`/?${q.toString()}`);
}
