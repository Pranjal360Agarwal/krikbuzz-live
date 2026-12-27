import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import { Barlow_Condensed, Manrope } from 'next/font/google'
import { PwaRegister } from '@/components/pwa-register'
import { ToastProvider } from '@/components/toast'
import { AuthProvider } from '@/lib/auth'
import './globals.css'

const manrope = Manrope({
  subsets: ['latin'],
  variable: '--font-manrope',
  display: 'swap',
})

const barlow = Barlow_Condensed({
  subsets: ['latin'],
  weight: ['500', '600', '700', '800'],
  variable: '--font-barlow',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'Krikbuzz Live — every ball, live',
  description:
    'Night-match cricket, live: ball-by-ball commentary, call-the-over predictions with a fan leaderboard, moderated fan chat, wicket alerts and an Ask-the-match analyst grounded in the live scorebook.',
  applicationName: 'Krikbuzz Live',
  appleWebApp: { capable: true, title: 'Krikbuzz Live', statusBarStyle: 'black-translucent' },
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/icon-32.png', type: 'image/png', sizes: '32x32' },
      { url: '/icon-512.png', type: 'image/png', sizes: '512x512' },
    ],
    apple: '/apple-icon.png',
  },
  openGraph: {
    title: 'Krikbuzz Live — every ball, live',
    description:
      'Live ball-by-ball commentary, over predictions, moderated fan chat and a grounded match analyst.',
    type: 'website',
    siteName: 'Krikbuzz Live',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  colorScheme: 'dark',
  themeColor: '#05130f',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" data-scroll-behavior="smooth" className={`dark bg-background ${manrope.variable} ${barlow.variable}`}>
      <body className="min-h-dvh bg-background font-sans text-foreground antialiased">
        <AuthProvider>
          <ToastProvider>
            {children}
            <PwaRegister />
          </ToastProvider>
        </AuthProvider>
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
