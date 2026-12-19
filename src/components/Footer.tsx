import Link from 'next/link';
import { Wordmark, BRAND } from '@/components/Logo';

// En nyans mörkare än menyraden, så att sidfoten läses som sidans botten.
const NAV_BG = BRAND.navyDeep;

export default function Footer() {
  return (
    <footer style={{ backgroundColor: NAV_BG }} className="border-t border-white/10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-12 mb-12">

          {/* Brand */}
          <div>
            <div className="flex items-center gap-2.5 mb-4">
              <Wordmark className="text-[24px]" />
            </div>
            <p className="text-white/50 text-sm leading-relaxed mb-4">
              Specialister på redovisning för enskilda firmor.
              Låga priser, professionellt resultat.
            </p>
            <div className="flex flex-col items-start gap-2.5">
              <a
                href="mailto:erik@enklabokslut.se"
                className="inline-flex items-center gap-2 text-sm font-medium text-white/60 hover:text-white transition-colors"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                </svg>
                erik@enklabokslut.se
              </a>
              <a
                href="https://www.facebook.com/people/Enkla-Bokslut/61591841676029/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Enkla Bokslut på Facebook"
                className="inline-flex items-center gap-2 text-sm font-medium text-white/60 hover:text-white transition-colors"
              >
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M22 12.06C22 6.5 17.52 2 12 2S2 6.5 2 12.06c0 5 3.66 9.15 8.44 9.94v-7.03H7.9v-2.91h2.54V9.85c0-2.5 1.49-3.89 3.77-3.89 1.09 0 2.24.2 2.24.2v2.46h-1.26c-1.24 0-1.63.77-1.63 1.56v1.88h2.78l-.44 2.91h-2.34V22c4.78-.79 8.44-4.94 8.44-9.94z" />
                </svg>
                Facebook
              </a>
            </div>
            <p className="text-white/60 text-xs mt-4">
              Org.nr 559555-3586
            </p>
          </div>

          {/* Kom igång */}
          <div>
            <h3 className="text-[15px] font-bold text-white mb-5">Kom igång</h3>
            <ul className="space-y-3">
              {[
                { href: '/priser', label: 'Priser' },
                { href: '/sa-fungerar-det', label: 'Så fungerar det' },
                { href: '/?start=bli-kund&k=sidfot', label: 'Bli kund' },
                { href: '/kontakt', label: 'Kontakt' },
              ].map(({ href, label }) => (
                <li key={href}>
                  <Link href={href} className="group flex items-center gap-2 text-sm text-white/70 hover:text-white transition-colors">
                    <span className="w-1 h-1 rounded-full bg-white/30 group-hover:bg-white transition-colors" />
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Kunskap */}
          <div>
            <h3 className="text-[15px] font-bold text-white mb-5">Kunskap</h3>
            <ul className="space-y-3">
              {[
                { href: '/vanliga-fragor', label: 'Vanliga frågor' },
                { href: '/prisforklaring', label: 'Prisförklaring' },
                { href: '/sa-skickar-du-in', label: 'Så skickar du in' },
                { href: '/bankkoppling', label: 'Bankkoppling' },
              ].map(({ href, label }) => (
                <li key={href}>
                  <Link href={href} className="group flex items-center gap-2 text-sm text-white/70 hover:text-white transition-colors">
                    <span className="w-1 h-1 rounded-full bg-white/30 group-hover:bg-white transition-colors" />
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Juridiskt */}
          <div>
            <h3 className="text-[15px] font-bold text-white mb-5">Juridiskt</h3>
            <ul className="space-y-3">
              {[
                { href: '/integritetspolicy', label: 'Integritetspolicy' },
                { href: '/cookiepolicy', label: 'Cookiepolicy' },
                { href: '/allmanna-villkor', label: 'Allmänna villkor' },
                { href: '/pub', label: 'Personuppgiftsbiträdesavtal' },
              ].map(({ href, label }) => (
                <li key={href}>
                  <Link href={href} className="group flex items-center gap-2 text-sm text-white/70 hover:text-white transition-colors">
                    <span className="w-1 h-1 rounded-full bg-white/30 group-hover:bg-white transition-colors" />
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Bottom bar */}
        <div className="border-t border-white/10 pt-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <p className="text-white/60 text-xs">
            © {new Date().getFullYear()} Enkla Bokslut. Alla rättigheter förbehållna.
          </p>
          {/* Namnet står som vanlig text så att sökmotorer kopplar Erik Seth till Enkla Bokslut */}
          <p className="text-white/60 text-xs">
            Enkla Bokslut är en del av Sethapp Innovation, grundat av Erik Seth
          </p>
        </div>
      </div>
    </footer>
  );
}
