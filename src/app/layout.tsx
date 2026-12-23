import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { AppNav } from '@/components/AppNav';
import { ServiceWorkerRegistrar } from '@/components/ServiceWorkerRegistrar';
import { withBase } from '@/lib/basePath';
import './globals.css';

export const metadata: Metadata = {
  title: 'BRAINFORGE',
  description: 'Personal brain training: practise reasoning, memory and attention offline.',
  icons: { icon: withBase('/icons/icon-192.png'), apple: withBase('/icons/apple-touch-icon.png') },
  appleWebApp: { capable: true, title: 'BRAINFORGE', statusBarStyle: 'black-translucent' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0f1117',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh antialiased">
        <div className="app-shell">
          <AppNav />
          <div className="app-main">{children}</div>
        </div>
        <ServiceWorkerRegistrar />
      </body>
    </html>
  );
}
