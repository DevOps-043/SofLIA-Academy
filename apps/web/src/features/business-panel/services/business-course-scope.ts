const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** Disyunción PostgREST para catálogos consultados con el rol de servicio. */
export function businessCourseScope(organizationId: string | null | undefined): string {
  const global = 'hybrid_organization_id.is.null'
  if (!organizationId) return global
  if (!uuid.test(organizationId)) throw new Error('Organización de catálogo inválida.')
  return `${global},hybrid_organization_id.eq.${organizationId}`
}
