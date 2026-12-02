import { describe, expect, it, vi } from 'vitest'

import { buildBusinessPanelNavigation } from '../business-panel-sidebar/navigation'
import type { SidebarTranslator } from '../business-panel-sidebar/types'

describe('business panel sidebar', () => {
  it('contains every restored section and course reviews under the correct organization', () => {
    const t = vi.fn((key: string) => key) as unknown as SidebarTranslator

    expect(buildBusinessPanelNavigation(t, 'acme').map(({ href }) => href)).toEqual([
      '/acme/business-panel/dashboard',
      '/acme/business-panel/users',
      '/acme/business-panel/hierarchy',
      '/acme/business-panel/courses',
      '/acme/instructor',
      '/acme/business-panel/reports',
      '/acme/business-panel/reviews',
      '/acme/business-panel/settings',
    ])
  })
})
