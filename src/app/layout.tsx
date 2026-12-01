import './globals.css'
import localFont from 'next/font/local'
import { THEME_TOKENS, themeTokenCss } from '@/lib/themeTokens'
import { referenceLabelCss } from '@/lib/mapLayerPalette'

const barlow = localFont({
  src: [
    { path: './fonts/barlow-400-latin.woff2', weight: '400', style: 'normal' },
    { path: './fonts/barlow-400-latin-ext.woff2', weight: '400', style: 'normal' },
    { path: './fonts/barlow-600-latin.woff2', weight: '600', style: 'normal' },
    { path: './fonts/barlow-600-latin-ext.woff2', weight: '600', style: 'normal' },
    { path: './fonts/barlow-700-latin.woff2', weight: '700', style: 'normal' },
    { path: './fonts/barlow-700-latin-ext.woff2', weight: '700', style: 'normal' },
  ],
  variable: '--font-ui',
  display: 'swap',
})

const barlowSemi = localFont({
  src: [
    { path: './fonts/barlow-semi-condensed-400-latin.woff2', weight: '400', style: 'normal' },
    { path: './fonts/barlow-semi-condensed-400-latin-ext.woff2', weight: '400', style: 'normal' },
    { path: './fonts/barlow-semi-condensed-600-latin.woff2', weight: '600', style: 'normal' },
    { path: './fonts/barlow-semi-condensed-600-latin-ext.woff2', weight: '600', style: 'normal' },
    { path: './fonts/barlow-semi-condensed-700-latin.woff2', weight: '700', style: 'normal' },
    { path: './fonts/barlow-semi-condensed-700-latin-ext.woff2', weight: '700', style: 'normal' },
  ],
  variable: '--font-semi',
  display: 'swap',
})

const barlowCondensed = localFont({
  src: [
    { path: './fonts/barlow-condensed-400-latin.woff2', weight: '400', style: 'normal' },
    { path: './fonts/barlow-condensed-400-latin-ext.woff2', weight: '400', style: 'normal' },
    { path: './fonts/barlow-condensed-700-latin.woff2', weight: '700', style: 'normal' },
    { path: './fonts/barlow-condensed-700-latin-ext.woff2', weight: '700', style: 'normal' },
  ],
  variable: '--font-cond',
  display: 'swap',
})

// Applies a stored night theme before first paint, so a returning reader who
// chose it does not see the light board flash.
const themeBoot = `try{var s=JSON.parse(localStorage.getItem('sri-lanka-visualizer')||'null');var m=s&&s.state&&s.state.themeMode;if(m==='dark'||(m==='system'&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.dataset.theme='dark'}catch(e){}`

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? ''

  return (
    <html lang="en" className={`${barlow.variable} ${barlowSemi.variable} ${barlowCondensed.variable}`} suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        {/* Never disable zoom (WCAG 1.4.4 / 1.4.10). */}
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta
          name="description"
          content="Lanka Mapper: Sri Lanka's open district and provincial statistics on a map, with year playback, time-series plots, tables and sources, from LDFLK, nuuuwan's Lanka time series and curated tables."
        />
        <meta name="theme-color" content={THEME_TOKENS.light.rail} />
        <meta property="og:title" content="Lanka Mapper" />
        <meta
          property="og:description"
          content="Compare Sri Lanka's districts and provinces on published statistics: map, plots, table and sources."
        />
        <link rel="icon" type="image/svg+xml" href={`${basePath}/favicon.svg`} />
        <title>Lanka Mapper</title>
        <style dangerouslySetInnerHTML={{ __html: themeTokenCss() + referenceLabelCss() }} />
        <script dangerouslySetInnerHTML={{ __html: themeBoot }} />
      </head>
      <body>
        {children}
      </body>
    </html>
  )
}
