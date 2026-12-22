import { publicPageMetadata } from '../publicPageMetadata'
import { LegalPage } from '@/features/landing/components/legal/LegalPage'

export const metadata = publicPageMetadata(
  'Política de privacidad | SofLIA',
  'Conoce qué datos trata SofLIA, con qué fines y cómo ejercer tus derechos de privacidad.',
)

export default function PrivacyPage() {
  return <LegalPage kind="privacy" />
}
