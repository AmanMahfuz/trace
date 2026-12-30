import type { Metadata } from 'next';
import './globals.css';

const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://trace-resume.vercel.app';

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  title: 'trace — Fact-Locked Resume & Interview Arena',
  description:
    'Tailor your resume to any job description without fabricating a single claim, then drill in an adaptive mock interview.',
  openGraph: {
    title: 'trace — Fact-Locked Resume & Interview Arena',
    description:
      'Build or tailor your resume without fabricating a single claim, check truth flags, track jobs, and drill in an adaptive mock interview.',
    url: '/',
    siteName: 'trace',
    type: 'website',
  },
  twitter: {
    card: 'summary',
    title: 'trace — Fact-Locked Resume & Interview Arena',
    description:
      'Tailor your resume without fabricating a single claim, then defend every line in an adaptive mock interview.',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap"
          rel="stylesheet"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=swap"
          rel="stylesheet"
        />
      </head>
      <body
        suppressHydrationWarning
        className="min-h-screen bg-surface-subtle text-on-surface font-body antialiased selection:bg-primary-container selection:text-on-primary-container"
      >
        {children}
      </body>
    </html>
  );
}
