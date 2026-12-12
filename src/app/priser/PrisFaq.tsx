'use client';

import { useState } from 'react';
import { BRAND } from '@/components/Logo';

const NAV_BG = BRAND.navy;
const BLUE = BRAND.blue;
const SKY_SURFACE = BRAND.skySurface;

// Samma fällbara lista som frågorna på startsidan. Svaren är vanlig text,
// tomrad (\n\n) delar ett svar i stycken.
export function PrisFaq({ items }: { items: { q: string; a: string }[] }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <ul className="border-t border-slate-200">
      {items.map((item, i) => {
        const isOpen = open === i;
        return (
          <li key={item.q} className="border-b border-slate-200">
            <button
              type="button"
              onClick={() => setOpen(isOpen ? null : i)}
              aria-expanded={isOpen}
              aria-controls={`prisfraga-svar-${i}`}
              className="group w-full flex items-center justify-between gap-6 py-5 sm:py-6 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2a72b5] focus-visible:ring-offset-2 rounded-sm"
            >
              <span
                className="text-[17px] sm:text-lg font-semibold leading-snug transition-colors group-hover:text-[#2a72b5]"
                style={{ color: isOpen ? BLUE : NAV_BG }}
              >
                {item.q}
              </span>
              <span
                className="flex-shrink-0 w-9 h-9 rounded-full flex items-center justify-center transition-colors duration-200"
                style={{ backgroundColor: isOpen ? NAV_BG : SKY_SURFACE, color: isOpen ? '#ffffff' : NAV_BG }}
                aria-hidden="true"
              >
                <svg
                  viewBox="0 0 24 24"
                  className={`w-4 h-4 transition-transform duration-200 ${isOpen ? 'rotate-45' : ''}`}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.2}
                  strokeLinecap="round"
                >
                  <path d="M12 5v14M5 12h14" />
                </svg>
              </span>
            </button>
            <div
              id={`prisfraga-svar-${i}`}
              className={`grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none ${isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}
            >
              <div className="overflow-hidden">
                <div className="pb-6 pr-12 space-y-3 max-w-[62ch]">
                  {item.a.split('\n\n').map((stycke) => (
                    <p key={stycke} className="text-slate-600 text-[15px] sm:text-base leading-relaxed">{stycke}</p>
                  ))}
                </div>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
