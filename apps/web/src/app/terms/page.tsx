import { publicPageMetadata } from '../publicPageMetadata'
import { LegalPage } from '@/features/landing/components/legal/LegalPage'

export const metadata = publicPageMetadata(
  'Términos y condiciones | SofLIA',
  'Consulta las condiciones de uso de SofLIA y las responsabilidades de cada parte.',
)

export default function TermsPage() {
  return <LegalPage kind="terms" />
}
