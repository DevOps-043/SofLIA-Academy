import { publicPageMetadata } from '../publicPageMetadata'
import { DownloadsPageClient } from './DownloadsPageClient'

export const revalidate = 600

export const metadata = publicPageMetadata(
  'Descargar SofLIA Hub',
  'Descarga la aplicación de escritorio de SofLIA Hub y consulta los requisitos y las novedades de cada versión.',
)

export default function DownloadsPage() {
  return <DownloadsPageClient />
}
