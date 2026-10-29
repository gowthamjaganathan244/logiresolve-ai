import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { AppProviders } from '@/providers/AppProviders';
import { DemoControls } from '@/components/navigation/DemoControls';
import { LegacyHashRedirect } from '@/components/navigation/LegacyHashRedirect';
import { Toaster } from '@/components/ui/Toaster';
import { THEME_BOOTSTRAP } from '@/components/ui/ThemeToggle';
import { getSession, toPublicSession } from '@/lib/auth/session';

export const metadata: Metadata = {
  title: { default: 'LogiResolve AI', template: '%s · LogiResolve AI' },
  description: 'Shipment tracking, exception handling and customer operations for Australian parcel delivery.',
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const session = toPublicSession(await getSession());
  return (
    <html lang="en-AU" suppressHydrationWarning>
      <head>
        {/* Runs before paint so a saved light/dark choice applies without a flash. Static string, no user input. */}
        {/* eslint-disable-next-line react/no-danger -- constant string defined in ThemeToggle.tsx */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font -- same fonts as the prototype, loaded once in the root layout */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Geist:wght@400..700&family=Geist+Mono:wght@400;500&display=swap"
        />
      </head>
      <body>
        <AppProviders session={session}>
          <div id="app">{children}</div>
          <DemoControls />
          <Toaster />
          <LegacyHashRedirect />
        </AppProviders>
      </body>
    </html>
  );
}
