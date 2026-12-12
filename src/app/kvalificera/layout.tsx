import type { Metadata } from 'next';

// Sidan är 'use client', så metadata ligger här.
export const metadata: Metadata = {
  title: 'Kom igång | Enkla Bokslut',
  description:
    'Svara på några korta ja/nej-frågor och se om Enkla Bokslut passar din enskilda firma. Bokföring, moms, förenklat årsbokslut, NE-bilaga och deklaration till fast pris.',
  alternates: { canonical: 'https://enklabokslut.se/kvalificera' },
};

export default function KvalificeraLayout({ children }: { children: React.ReactNode }) {
  return children;
}
