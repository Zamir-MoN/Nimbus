import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { Inter, Manrope, JetBrains_Mono } from 'next/font/google';
import { Providers } from '@/components/providers/Providers';
import '@/styles/globals.css';

const vcrOsdMono = localFont({
  src: './fonts/VCR_OSD_MONO_1.001.ttf',
  variable: '--font-vcr',
  display: 'swap',
});

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const manrope = Manrope({
  subsets: ['latin'],
  variable: '--font-manrope',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-jetbrains',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'NIMBUS — Personal Control Centre',
  description: 'Private personal dashboard, multi-account WhatsApp control, toolbox, and server manager.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0B0D12',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${vcrOsdMono.variable} ${inter.variable} ${manrope.variable} ${jetbrainsMono.variable}`}
      data-theme="dark"
      data-accent="indigo"
      data-animations="true"
    >
      <body className="font-sans bg-bg-primary text-text-primary min-h-screen antialiased selection:bg-accent-primary/30 selection:text-text-primary">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
