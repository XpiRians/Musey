import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import { getDictionary } from '@/i18n';
import { I18nProvider } from '@/i18n/I18nProvider';
import { resolveServerLocale } from '@/i18n/locale.server';
import { TgToastProvider } from '@/components/common/TgToast';
import { PwaRegister } from '@/components/pwa/PwaRegister';
import './globals.css';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#17212b' },
  ],
};

export async function generateMetadata(): Promise<Metadata> {
  const locale = await resolveServerLocale();
  const dict = getDictionary(locale);
  return {
    title: dict.meta.title,
    description: dict.meta.description,
    manifest: '/manifest.webmanifest',
    appleWebApp: {
      capable: true,
      title: 'MUSEY',
      statusBarStyle: 'black-translucent',
    },
    icons: {
      icon: [
        { url: '/favicon.ico', sizes: '32x32 48x48' },
        { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
        { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      ],
      apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180' }],
    },
  };
}

const COLOR_SCHEME_INIT_SCRIPT = `
try {
  var stored = localStorage.getItem("color-scheme");
  if (stored === "light" || stored === "dark") {
    var meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.setAttribute("content", stored);
  }
} catch (e) {}
`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const initialLocale = await resolveServerLocale();

  return (
    <html lang={initialLocale}>
      <head>
        <meta name="color-scheme" content="light dark" />
      </head>
      <body className="antialiased selection:bg-[var(--tg-accent-soft)] selection:text-[var(--tg-text-primary)]">
        <Script id="musey-color-scheme-init" strategy="beforeInteractive">
          {COLOR_SCHEME_INIT_SCRIPT}
        </Script>
        <I18nProvider initialLocale={initialLocale}>
          <PwaRegister />
          <TgToastProvider>{children}</TgToastProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
