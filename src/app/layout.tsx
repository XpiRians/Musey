import type { Metadata } from 'next';
import Script from 'next/script';
import { getDictionary } from '@/i18n';
import { I18nProvider } from '@/i18n/I18nProvider';
import { resolveServerLocale } from '@/i18n/locale.server';
import { TgToastProvider } from '@/components/common/TgToast';
import './globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await resolveServerLocale();
  const dict = getDictionary(locale);
  return {
    title: dict.meta.title,
    description: dict.meta.description,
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
          <TgToastProvider>{children}</TgToastProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
