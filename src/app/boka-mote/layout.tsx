import type { Metadata } from 'next';

// Sidan är 'use client', så metadata ligger här.
export const metadata: Metadata = {
  title: 'Boka ett gratis möte | Enkla Bokslut',
  description:
    'Boka ett kostnadsfritt telefonsamtal med Enkla Bokslut. Du väljer en tid och vi ringer upp, går igenom om tjänsten passar din enskilda firma och svarar på dina frågor.',
  alternates: { canonical: 'https://enklabokslut.se/boka-mote' },
};

export default function BokaMoteLayout({ children }: { children: React.ReactNode }) {
  return children;
}
