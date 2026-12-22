import type { Metadata } from 'next'

export function publicPageMetadata(
  title: string,
  description: string,
): Metadata {
  return {
    title,
    description,
    authors: [{ name: 'SofLIA' }],
    openGraph: { title, description, siteName: 'SofLIA', type: 'website' },
    twitter: { card: 'summary', title, description },
  }
}
