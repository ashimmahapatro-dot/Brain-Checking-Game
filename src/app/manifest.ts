import type { MetadataRoute } from 'next';

// Web app manifest (installable PWA). Emitted as /manifest.webmanifest by the static export.
export const dynamic = 'force-static';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'BRAINFORGE',
    short_name: 'BRAINFORGE',
    description: 'Personal brain training: practise reasoning, memory and attention offline. Scores reflect practised tasks, not IQ.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#0f1117',
    theme_color: '#0f1117',
    categories: ['education', 'games'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
