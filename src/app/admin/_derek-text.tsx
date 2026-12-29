'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import MarkdownMessage from '@/components/MarkdownMessage';

/**
 * Text från medarbetaren. Underlag han nämner skrivs [namn](underlag:<id>)
 * och blir klickbara. I chatten öppnas filen bredvid samtalet (VisaFil);
 * utanför den öppnas den i en ny flik.
 */

export const VisaFil = createContext<((id: string) => void) | null>(null);

/** Själva filen, som kunden skickade den, i webbläsaren. */
export const filadress = (id: string) => `/api/admin/underlag/${id}/ladda-ner?visa`;

const FILLANK = /\[([^\]]*)\]\(underlag:[0-9a-f-]+\)/gi;
/** Texten utan fillänkar, till kopiering och förhandsrader. */
export const utanFillankar = (t: string) => t.replace(FILLANK, '$1');

/** En länk till ett underlag. Ctrl-klick och mittenklick öppnar en ny flik, som vanligt. */
export function Fillank({ id, className, children }: { id: string; className?: string; children: ReactNode }) {
  const visa = useContext(VisaFil);
  return (
    <a href={filadress(id)} target="_blank" rel="noreferrer"
      onClick={(e) => { if (visa && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); visa(id); } }}
      className={className ?? 'font-medium text-[#2a72b5] underline decoration-[#2a72b5]/30 underline-offset-[3px] hover:decoration-[#2a72b5] transition'}>
      {!className && (
        <svg viewBox="0 0 24 24" className="inline w-[1em] h-[1em] -mt-0.5 mr-1" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5zM14 3v5h5" />
        </svg>
      )}
      {children}
    </a>
  );
}

export default function DerekText({ content }: { content: string }) {
  return useMemo(() => (
    <MarkdownMessage content={content} fillank={(id, namn) => <Fillank id={id}>{namn}</Fillank>} />
  ), [content]);
}
