'use client'

import { motion } from 'framer-motion'
import { BusinessSettings } from '@/features/business-panel/components/BusinessSettings'
import { useMotionSafe } from '@/lib/utils/motion'

export default function BusinessPanelSettingsPage() {
  const { disableHeavy } = useMotionSafe()
  
  return (
    <motion.div
      initial={disableHeavy ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="w-full"
    >
      <BusinessSettings />
    </motion.div>
  )
}

