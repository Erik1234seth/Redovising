/** Ikonerna på medarbetarens sida. */
export const Ikon = ({ d, className = 'w-5 h-5', bredd = 1.8 }: { d: string; className?: string; bredd?: number }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={bredd} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);
export const IKON = {
  sidomeny: 'M4 5h16a1 1 0 011 1v12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zM9 5v14',
  ny: 'M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4 12.5-12.5z',
  anteckningar: 'M8 4h8a2 2 0 012 2v14l-6-3-6 3V6a2 2 0 012-2z',
  godkann: 'M9 12l2 2 4-4M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z',
  korningar: 'M12 7v5l3 2M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  pil: 'M12 19V5M5 12l7-7 7 7',
  ner: 'M12 5v14M5 12l7 7 7-7',
  kopiera: 'M9 9h10v10H9zM5 15V5h10',
  bock: 'M5 12l5 5L20 7',
  kryss: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  dokument: 'M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5zM14 3v5h5',
  chevron: 'M9 6l6 6-6 6',
  meny: 'M4 7h16M4 12h16M4 17h10',
  bild: 'M5 4h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1zM4 16l4.5-4.5 4 4L15 13l5 5M15 8.5h.01',
  dator: 'M12 15V4M7.5 8.5L12 4l4.5 4.5M4 15v4a1 1 0 001 1h14a1 1 0 001-1v-4',
  person: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4.5 20a7.5 7.5 0 0115 0',
  sok: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4',
  oga: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
  nyflik: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5',
};
