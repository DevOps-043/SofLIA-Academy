import type { Metadata } from 'next'
import { HomePageClient } from './HomePageClient'

export const revalidate = 3600

const title = 'SofLIA | Workforce Evolution'
const description =
  'Ayudamos a las organizaciones a transformar su forma de trabajar y desarrollar capacidades que perduran. Conoce SofLIA Checkup, Architect, Academy y Hub.'

export const metadata: Metadata = {
  title,
  description,
  authors: [{ name: 'SofLIA' }],
  keywords: [
    'SofLIA',
    'evolución del trabajo',
    'Workforce Evolution',
    'diseño del trabajo',
    'desarrollo de capacidades',
  ],
  openGraph: {
    title,
    description,
    siteName: 'SofLIA',
    type: 'website',
    locale: 'es_MX',
    images: [
      {
        url: '/products/academy.webp',
        width: 1200,
        height: 1200,
        alt: 'SofLIA · Move to Evolve',
      },
    ],
  },
  twitter: {
    card: 'summary',
    title,
    description,
    images: ['/products/academy.webp'],
  },
}

export default function HomePage() {
  return <HomePageClient />
}
