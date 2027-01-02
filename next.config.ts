import type { NextConfig } from "next";

/** Filerna @/lib/pdfjs behöver för att läsa och rita PDF:er på Vercel. */
const PDFJS = [
  './node_modules/pdfjs-dist/legacy/build/**/*',
  './node_modules/pdfjs-dist/standard_fonts/**/*',
  './node_modules/pdfjs-dist/cmaps/**/*',
  './node_modules/pdfjs-dist/wasm/**/*',
  './node_modules/@napi-rs/canvas/**/*',
  './node_modules/@napi-rs/canvas-linux-x64-gnu/**/*',
];

const nextConfig: NextConfig = {
  images: {
    // 90 för fotona på startsidan och Om oss, annars standard.
    qualities: [75, 90],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
    ],
  },
  allowedDevOrigins: ['192.168.68.109', '192.168.68.112'],
  serverExternalPackages: ['pdfjs-dist', '@napi-rs/canvas', 'xlsx'],
  // Se till att mail-AI:ns kunskapsmapp bundlas med i serverless-deployen.
  outputFileTracingIncludes: {
    // Kontoplanen, reglerna och prompterna (regelverk/) läses när Flöde och kundsvaren körs
    // AI-medarbetarens instruktioner och länkregistret läses när en körning startar och i Ändra prompt
    '/api/**': ['./regelverk/**/*', './src/lib/agent/instruktioner.md', './src/lib/inmail/knowledge/*.md'],
    '/api/inmail': ['./src/lib/inmail/knowledge/**/*'],
    '/api/inmail/reply': ['./src/lib/inmail/knowledge/**/*'],
    // PDF:er på kundens frågesida och i medarbetarens chatt läses och ritas med pdfjs
    '/api/fragor/fil': PDFJS,
    '/api/admin/agent/fil': PDFJS,
    // Flöde ritar om låsta PDF:er innan de skickas till AI:n: byråns körningar och kundens svar med en ny fil
    '/api/admin/kontering-prov': PDFJS,
    // Förra årets NE-bilaga läses av när den laddas upp, och annars nästa gång bokslutet räknas (@/lib/bokslut/rad)
    '/api/admin/people': PDFJS,
    '/api/admin/people/bokslut': PDFJS,
    '/api/cron/verifikationer': PDFJS,
    '/api/admin/kundfragor': PDFJS,
    '/api/queues/kundsvar': PDFJS,
  },
  turbopack: {},
  // Prisförklaringen låg först på /varfor-sa-billigt (sitelänk i Google Ads).
  async redirects() {
    return [
      { source: '/varfor-sa-billigt', destination: '/prisforklaring', permanent: true },
      // Kundens rapporter ligger på en sida sedan 2026-12-28, rapporten väljs med ?r=
      ...Object.entries({
        resultatrapport: 'resultat', balansrapport: 'balans', momsredovisning: 'moms', moms: 'moms', kontosaldo: 'huvudbok',
        transaktionslista: 'verifikationer', historik: 'resultat', 'preliminar-skatt': 'resultat', 'ne-bilaga': 'ne',
      }).map(([gammal, r]) => ({ source: `/rapporter/${gammal}`, destination: `/rapporter?r=${r}`, permanent: false })),
      // Bokslutsformulären sparar ingenting och är dolda tills de gör det
      { source: '/rapporter/bokslut/:sida*', destination: '/rapporter', permanent: false },
    ];
  },
};

export default nextConfig;
