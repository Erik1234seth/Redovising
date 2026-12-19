import { redirect } from 'next/navigation';

// Annonsflödet är Bli kund-popupen sedan 2026-12-19. Gamla annonslänkar hit öppnar den, med sin ref.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const q = new URLSearchParams({ start: 'bli-kund', k: 'valkommen' });
  if (typeof sp.ref === 'string') q.set('ref', sp.ref);
  redirect(`/?${q.toString()}`);
}
