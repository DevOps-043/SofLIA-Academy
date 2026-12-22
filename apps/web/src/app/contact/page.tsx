import { publicPageMetadata } from '../publicPageMetadata'
import { ContactPageClient } from './ContactPageClient'

export const metadata = publicPageMetadata(
  'Contacto | SofLIA',
  'Habla con el equipo de SofLIA sobre los procesos y capacidades que quieres mejorar en tu organización.',
)

export default function ContactPage() {
  return <ContactPageClient />
}
