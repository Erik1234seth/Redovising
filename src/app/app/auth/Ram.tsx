'use client';

import { BRAND, Wordmark } from '@/components/Logo';
import { useMainSiteUrl } from '@/lib/useMainSiteUrl';

/** Samma ram som inloggningen, för lösenordssidorna. */
export default function Ram({ rubrik, ingress, children }: { rubrik: string; ingress?: string; children: React.ReactNode }) {
  const mainSiteUrl = useMainSiteUrl();
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <div className="px-5 py-4" style={{ backgroundColor: BRAND.navy }}>
        <div className="max-w-md mx-auto">
          <a href={mainSiteUrl} aria-label="Enkla Bokslut, till hemsidan" className="inline-block transition-opacity hover:opacity-80">
            <Wordmark className="text-[22px]" />
          </a>
        </div>
      </div>
      <div className="flex-1 flex items-start sm:items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-md">
          <div className="text-center mb-6 sm:mb-8">
            <h1 className="text-[28px] sm:text-3xl font-extrabold tracking-tight mb-2" style={{ color: BRAND.navy }}>{rubrik}</h1>
            {ingress && <p className="text-slate-600 text-[15px]">{ingress}</p>}
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-8" style={{ boxShadow: `0 24px 64px ${BRAND.navy}12` }}>
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

export const faltKlass = 'w-full px-4 py-3 text-base text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2a72b5] focus:border-transparent transition placeholder-slate-400';
export const knappKlass = 'w-full h-12 rounded-lg font-bold text-base text-white transition-opacity duration-200 hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center';
