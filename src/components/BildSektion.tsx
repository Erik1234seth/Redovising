import Image from 'next/image';

/**
 * Heronas svängda kant, lagd över ett fotos inre kant i samma färg som ytan
 * bredvid: bred upptill, smal nedtill. `mirror` vänder den för foton som sitter
 * till vänster, så att kanten hamnar på fotots högra sida.
 */
export function Svang({ color, mirror = false, className = '' }: { color: string; mirror?: boolean; className?: string }) {
  return (
    <svg
      className={`absolute inset-y-0 h-full ${mirror ? '-right-px -scale-x-100' : '-left-px'} ${className}`}
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d="M0 0H100C88 12 80 25 70.4 37.5L47.2 71C38 84 32 93 20 97C14.4 99 8 100 0 100Z" fill={color} />
    </svg>
  );
}

/**
 * Sektion med text på ena halvan och ett foto som går ut i sidans kant på den
 * andra, med den svängda kanten in mot texten. På mobil ligger fotot överst.
 * `position` är object-position, så att personen hamnar utanför kanten.
 */
export function BildSektion({
  id, src, alt, side, bg, position = 'center', children,
}: {
  id?: string;
  src: string;
  alt: string;
  side: 'left' | 'right';
  bg: string;
  position?: string;
  children: React.ReactNode;
}) {
  const left = side === 'left';
  return (
    <section id={id} className="relative overflow-hidden flex flex-col lg:block scroll-mt-16 lg:scroll-mt-[72px]" style={{ backgroundColor: bg }}>
      <div className={`relative h-[240px] sm:h-[360px] lg:absolute lg:inset-y-0 lg:h-auto lg:w-1/2 ${left ? 'lg:left-0' : 'lg:right-0'}`}>
        {/* Rutan är oftast högre än bildens format, så bilden skalas efter höjden
            och måste vara bredare än rutan. På dator hämtas hela originalet. */}
        <Image src={src} alt={alt} fill sizes="(min-width: 1024px) 1672px, (min-width: 640px) 100vw, 120vw" quality={90} className="object-cover" style={{ objectPosition: position }} />
        <Svang color={bg} mirror={left} className="hidden lg:block w-[22%]" />
      </div>
      <div className="relative max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-14 sm:py-16 lg:py-24 lg:min-h-[560px] lg:flex lg:items-center">
        <div className={`lg:w-1/2 ${left ? 'lg:ml-auto lg:pl-14 xl:pl-20' : 'lg:pr-14 xl:pr-20'}`}>
          {children}
        </div>
      </div>
    </section>
  );
}
