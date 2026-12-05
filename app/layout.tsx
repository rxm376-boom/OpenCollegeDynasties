import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import './globals.css';

const title = 'College Dynasties | Build your program',
  description =
    'Your college football universe. Build a roster, recruit, invest, and lead your school through the seasons.';

// Share previews need absolute image links, so the site's own address is the base.
export async function generateMetadata(): Promise<Metadata> {
  const h = await headers(),
    host = h.get('x-forwarded-host') || h.get('host') || 'localhost',
    proto = h.get('x-forwarded-proto') || (host.startsWith('localhost') ? 'http' : 'https');
  return {
    metadataBase: new URL(proto + '://' + host),
    title,
    description,
    applicationName: 'College Dynasties',
    manifest: '/manifest.webmanifest',
    icons: {
      icon: [
        { url: '/favicon.svg', type: 'image/svg+xml' },
        { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      ],
      shortcut: '/favicon.svg',
      apple: { url: '/icon-180.png', sizes: '180x180' },
    },
    appleWebApp: { capable: true, title: 'College Dynasties', statusBarStyle: 'black-translucent' },
    openGraph: {
      type: 'website',
      siteName: 'College Dynasties',
      title,
      description,
      images: [{ url: '/og-image.png', width: 1200, height: 630, alt: 'College Dynasties' }],
    },
    twitter: { card: 'summary_large_image' },
  };
}

export const viewport: Viewport = { themeColor: '#17191c', colorScheme: 'dark' };

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" data-theme="dark">
      <body className="antialiased">{children}</body>
    </html>
  );
}
