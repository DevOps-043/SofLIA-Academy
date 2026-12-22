import { redirect } from 'next/navigation'

// Conserva los enlaces antiguos sin cargar el catálogo ni controles de cobro.
export default async function LegacySubscriptionPage({
  params,
}: {
  params: Promise<{ orgSlug: string }>
}) {
  const { orgSlug } = await params
  redirect(`/${encodeURIComponent(orgSlug)}/business-panel/settings`)
}
