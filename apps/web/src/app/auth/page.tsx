import { AuthTabs } from '@/features/auth/components/AuthTabs'
import { AuthShell } from './AuthShell'

export default function AuthPage() {
  return (
    <AuthShell>
      <AuthTabs />
    </AuthShell>
  )
}
