import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = {
  title: 'Shanaya — Your Private World',
  description: 'Interactive AI companion experience and media world.',
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
    shortcut: '/icon.svg',
    apple: '/icon.svg',
  },
};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>}
