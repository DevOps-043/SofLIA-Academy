import { AuthShell } from '../AuthShell'
import { Loader2 } from 'lucide-react'

export default function Loading() {
  return (
    <AuthShell
      organization={{ identity: null, style: {}, registration: false }}
    >
      <div
        role="status"
        className="flex min-h-64 flex-col items-center justify-center gap-4"
      >
        <Loader2 className="h-7 w-7 animate-spin" aria-hidden />
        <p>Preparando el acceso de tu organización…</p>
      </div>
    </AuthShell>
  )
}
