import type { NextConfig } from "next";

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
    '/api/**': ['./regelverk/**/*'],
    '/api/inmail': ['./src/lib/inmail/knowledge/**/*'],
    '/api/inmail/reply': ['./src/lib/inmail/knowledge/**/*'],
    // PDF:er på kundens frågesida och i medarbetarens chatt läses och ritas med pdfjs
    '/api/fragor/fil': [
      './node_modules/pdfjs-dist/legacy/build/**/*',
      './node_modules/pdfjs-dist/standard_fonts/**/*',
      './node_modules/pdfjs-dist/cmaps/**/*',
      './node_modules/pdfjs-dist/wasm/**/*',
      './node_modules/@napi-rs/canvas/**/*',
      './node_modules/@napi-rs/canvas-linux-x64-gnu/**/*',
    ],
    '/api/admin/agent/fil': [
      './node_modules/pdfjs-dist/legacy/build/**/*',
      './node_modules/pdfjs-dist/standard_fonts/**/*',
      './node_modules/pdfjs-dist/cmaps/**/*',
      './node_modules/pdfjs-dist/wasm/**/*',
      './node_modules/@napi-rs/canvas/**/*',
      './node_modules/@napi-rs/canvas-linux-x64-gnu/**/*',
    ],
  },
  turbopack: {},
  // Prisförklaringen låg först på /varfor-sa-billigt (sitelänk i Google Ads).
  async redirects() {
    return [{ source: '/varfor-sa-billigt', destination: '/prisforklaring', permanent: true }];
  },
};

export default nextConfig;
