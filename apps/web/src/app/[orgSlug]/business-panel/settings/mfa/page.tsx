import type { Metadata } from 'next'

import styles from '@/features/business-panel/components/PanelDetails.module.css'
import { MfaSettingsPanel } from '@/features/auth/components/MfaSettingsPanel'

export const metadata: Metadata = {
  title: 'MFA | SofLIA Academy',
  description: 'Multi-factor authentication settings for business administrators.',
}

export default function BusinessPanelMfaSettingsPage() {
  return (
    <main className={styles.security}>
      <MfaSettingsPanel />
    </main>
  )
}
