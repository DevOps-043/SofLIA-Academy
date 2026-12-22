
'use client'

import { AdminPendingCourseDetailPage } from '@/features/admin/components/AdminPendingCourseDetailPage'
import styles from '@/features/business-panel/components/PanelDetails.module.css'

interface PageProps {
    params: {
        id: string
        orgSlug: string // Next.js passes parent dynamic params automatically
    }
}

export default function BusinessReviewDetailPage({ params }: PageProps) {
    // params in page component includes parent dynamic segments
    // but to be safe/consistent with client components logic:
    const orgSlug = params.orgSlug
    const successRedirectPath = `/${orgSlug}/business-panel/reviews`

    return (
        <div className={styles.review}>
            <AdminPendingCourseDetailPage courseId={params.id} successRedirectPath={successRedirectPath} />
        </div>
    )
}
