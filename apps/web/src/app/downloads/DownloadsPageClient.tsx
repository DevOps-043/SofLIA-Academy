'use client'

import { useState } from 'react'
import { PublicLayout } from '@/features/landing/components/home/PublicLayout'

import {
  PulseHubChangelogModal,
  PulseHubFeatures,
  PulseHubHero,
  PulseHubPlatforms,
  PulseHubSteps,
  usePlatformDetection,
} from './components/hub'
import { useDownloadsPageData } from './hooks/useDownloadsPageData'

export function DownloadsPageClient() {
  const {
    release,
    changelogs,
    loading,
    error,
    expandedVersions,
    toggleVersion,
    refetchRelease,
  } = useDownloadsPageData()
  const detectedPlatform = usePlatformDetection()
  const [isChangelogOpen, setIsChangelogOpen] = useState(false)

  return (
    <PublicLayout>
      <PulseHubHero
        release={release}
        loading={loading}
        error={error}
        detectedPlatform={detectedPlatform}
        onRetry={refetchRelease}
        onOpenChangelog={() => setIsChangelogOpen(true)}
      />
      <PulseHubPlatforms
        loading={loading}
        release={release}
        detectedPlatform={detectedPlatform}
      />
      <PulseHubFeatures />
      <PulseHubSteps />

      <PulseHubChangelogModal
        loading={loading}
        isOpen={isChangelogOpen}
        changelogs={changelogs}
        expandedVersions={expandedVersions}
        onToggleVersion={toggleVersion}
        onClose={() => setIsChangelogOpen(false)}
      />
    </PublicLayout>
  )
}
