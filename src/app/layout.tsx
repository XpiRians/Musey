import type { Metadata } from 'next';
import { JetBrains_Mono, Manrope } from 'next/font/google';
import Script from 'next/script';
import { getDictionary } from '@/i18n';
import { I18nProvider } from '@/i18n/I18nProvider';
import { resolveServerLocale } from '@/i18n/locale.server';
import './globals.css';

const manrope = Manrope({
  subsets: ['latin', 'cyrillic'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin', 'cyrillic'],
  variable: '--font-mono',
  display: 'swap',
});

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
    <html
      lang={initialLocale}
      className={`${manrope.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <meta name="color-scheme" content="light dark" />
      </head>
      <body className="antialiased selection:bg-[var(--musey-accent-soft)] selection:text-[var(--musey-text-primary)]">
        <Script id="musey-color-scheme-init" strategy="beforeInteractive">
          {COLOR_SCHEME_INIT_SCRIPT}
        </Script>
        <I18nProvider initialLocale={initialLocale}>{children}</I18nProvider>
      </body>
    </html>
  );
}
