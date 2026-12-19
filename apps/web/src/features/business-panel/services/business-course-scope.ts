const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** Disyunción PostgREST para catálogos consultados con el rol de servicio. */
export function businessCourseScope(organizationId: string | null | undefined): string {
  const global = 'hybrid_organization_id.is.null'
  if (!organizationId) return global
  if (!uuid.test(organizationId)) throw new Error('Organización de catálogo inválida.')
  return `${global},hybrid_organization_id.eq.${organizationId}`
}

/** Un taller publicado y activado pertenece a la organización que lo recibió. */
export function isActivatedOwnHybridCourse(course: {
  hybrid_organization_id: string | null
  hybrid_activated_at: string | null
  is_active: boolean | null
  approval_status: string | null
}, organizationId: string | null | undefined): boolean {
  return Boolean(organizationId && course.hybrid_organization_id === organizationId &&
    course.hybrid_activated_at && course.is_active === true && course.approval_status === 'approved')
}
