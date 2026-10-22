import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import './globals.css';
import { AppProviders } from '@/providers/AppProviders';
import { Backdrop, PointerSheen } from '@/components/navigation/Effects';
import { DemoControls } from '@/components/navigation/DemoControls';
import { LegacyHashRedirect } from '@/components/navigation/LegacyHashRedirect';
import { Toaster } from '@/components/ui/Toaster';
import { THEME_BOOTSTRAP } from '@/components/ui/ThemeToggle';
import { ROLE_COOKIE, sessionFromCookieValue, DEFAULT_DEMO_ROLE } from '@/lib/auth/session';

export const metadata: Metadata = {
  title: { default: 'LogiResolve AI', template: '%s · LogiResolve AI' },
  description: 'Shipment tracking, exception handling and customer operations for Australian parcel delivery.',
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const session = sessionFromCookieValue((await cookies()).get(ROLE_COOKIE)?.value);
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
          href="https://fonts.googleapis.com/css2?family=Inter:opsz,wght@14..32,400..700&family=Geist+Mono:wght@400;500&display=swap"
        />
      </head>
      <body>
        <Backdrop />
        <AppProviders initialRole={session?.role ?? DEFAULT_DEMO_ROLE}>
          <div id="app">{children}</div>
          <DemoControls />
          <Toaster />
          <PointerSheen />
          <LegacyHashRedirect />
        </AppProviders>
      </body>
    </html>
  );
}
