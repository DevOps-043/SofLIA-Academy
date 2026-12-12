'use client'

import { logger as techDebtLogger } from '@/lib/utils/logger'
import { useEffect, useState } from 'react'
import type { BusinessUser } from '../../services/businessUsers.service'
import type { TFunction } from 'i18next'
import { useBusinessUsers } from '../../hooks/useBusinessUsers'
import type { BusinessLearningPathHierarchyNode } from '../../services/businessLearningPaths.service'
import {
  areAllUsersSelected,
  buildBusinessAssignCoursePayload,
  filterBusinessAssignableUsers,
  getSelectableUserIds,
  getCourseAssignmentErrorMessage,
  normalizeLiaSuggestedDate,
  toggleSelectedUserId,
} from './service'
import type { AssignmentMode } from './types'

interface UseBusinessAssignCourseModalParams {
  isOpen: boolean
  courseId: string
  courseTitle: string
  orgSlug: string
  onAssignComplete: () => void
  onClose: () => void
  t: TFunction
}

export function useBusinessAssignCourseModal({
  isOpen,
  courseId,
  courseTitle,
  orgSlug,
  onAssignComplete,
  onClose,
  t,
}: UseBusinessAssignCourseModalParams) {
  const [searchTerm, setSearchTerm] = useState('')
  const [directorySearch, setDirectorySearch] = useState('')
  useEffect(() => {
    const timer = window.setTimeout(() => setDirectorySearch(searchTerm.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [searchTerm])
  const { users, stats, isLoading: loadingUsers, syncOrgData: refetchUsers } =
    useBusinessUsers(orgSlug, { searchTerm: directorySearch })

  const [assignmentMode, setAssignmentMode] = useState<AssignmentMode>('users')
  const [selectedUserIds, setSelectedUserIds] = useState<Set<string>>(new Set())
  const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(new Set())
  const [includeDescendants, setIncludeDescendants] = useState(true)
  const [hierarchyNodes, setHierarchyNodes] = useState<BusinessLearningPathHierarchyNode[]>([])
  const [dueDate, setDueDate] = useState('')
  const [isAssigning, setIsAssigning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selectedProfiles, setSelectedProfiles] = useState<Map<string, BusinessUser>>(new Map())
  const [alreadyAssignedUserIds, setAlreadyAssignedUserIds] = useState<Set<string>>(new Set())
  const [assignedUserSources, setAssignedUserSources] = useState<Map<string, { source: string; team_name?: string; learning_path_title?: string }>>(new Map())
  const [pendingRemovalIds, setPendingRemovalIds] = useState<Set<string>>(new Set())
  const [isSuggesting, setIsSuggesting] = useState(false)
  const [suggestionReason, setSuggestionReason] = useState<string | null>(null)
  const [loadingAssignments, setLoadingAssignments] = useState(true)
  const [assignmentsReady, setAssignmentsReady] = useState(false)
  const [assignmentsReloadVersion, setAssignmentsReloadVersion] = useState(0)

  useEffect(() => {
    if (isOpen) {
      refetchUsers()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen])

  // Fetch already-assigned users
  useEffect(() => {
    if (!isOpen || !courseId || !orgSlug) return

    let isCancelled = false
    setLoadingAssignments(true)
    setAssignmentsReady(false)
    setAlreadyAssignedUserIds(new Set())
    setAssignedUserSources(new Map())
    setSelectedUserIds(new Set())
    setSelectedProfiles(new Map())
    setPendingRemovalIds(new Set())

    async function fetchAssignedUsers() {
      try {
        const response = await fetch(
          `/api/${orgSlug}/business/courses/${courseId}/assigned-users`,
          { credentials: 'include', cache: 'no-store' },
        )
        if (!response.ok) throw new Error('No se pudieron consultar las asignaciones del curso. Vuelve a abrir esta ventana para intentar de nuevo.')

        const data = (await response.json()) as {
          user_ids?: string[]
          assigned_users?: Array<{ user_id: string; source: string; team_name?: string; learning_path_title?: string }>
          success?: boolean
        }
        if (!data.success || !Array.isArray(data.user_ids)) throw new Error('No se pudieron consultar las asignaciones del curso. Vuelve a abrir esta ventana para intentar de nuevo.')
        if (!isCancelled) {
          setAlreadyAssignedUserIds(new Set(data.user_ids))
          if (Array.isArray(data.assigned_users)) {
            const sourceMap = new Map<string, { source: string; team_name?: string; learning_path_title?: string }>()
            for (const user of data.assigned_users) {
              sourceMap.set(user.user_id, { source: user.source, team_name: user.team_name, learning_path_title: user.learning_path_title })
            }
            setAssignedUserSources(sourceMap)
          }
          setAssignmentsReady(true)
        }
      } catch (fetchError) {
        techDebtLogger.error('Error fetching assigned users:', fetchError)
        if (!isCancelled) setError(fetchError instanceof Error ? fetchError.message : 'No se pudieron consultar las asignaciones del curso.')
      } finally {
        if (!isCancelled) setLoadingAssignments(false)
      }
    }

    void fetchAssignedUsers()
    return () => { isCancelled = true }
  }, [courseId, isOpen, orgSlug, assignmentsReloadVersion])

  // Fetch hierarchy nodes for structure-based assignment
  useEffect(() => {
    if (!isOpen || !orgSlug) return

    let isCancelled = false

    async function fetchHierarchyNodes() {
      try {
        const response = await fetch(`/api/${orgSlug}/business/hierarchy-nodes`, {
          credentials: 'include',
          cache: 'no-store',
        })
        if (!response.ok || isCancelled) return
        const data = (await response.json()) as { hierarchyNodes?: BusinessLearningPathHierarchyNode[] }
        if (!isCancelled && Array.isArray(data.hierarchyNodes)) {
          setHierarchyNodes(data.hierarchyNodes)
        }
      } catch {
        // Non-critical: structure tab will show an empty state
      }
    }

    void fetchHierarchyNodes()
    return () => { isCancelled = true }
  }, [isOpen, orgSlug])

  const availableUsers = filterBusinessAssignableUsers(users, directorySearch)
  const selectableUserIds = getSelectableUserIds(availableUsers, alreadyAssignedUserIds)
  const availableUserCount = selectableUserIds.length
  const activeUserCount = stats.active
  const allUsersSelected = areAllUsersSelected(selectableUserIds, selectedUserIds)
  const selectedUserCount = selectedUserIds.size
  const selectedUsers = [...selectedProfiles.values()].filter(user => selectedUserIds.has(user.id))

  function resetState() {
    setAssignmentMode('users')
    setSelectedUserIds(new Set())
    setSelectedProfiles(new Map())
    setSelectedNodeIds(new Set())
    setIncludeDescendants(true)
    setPendingRemovalIds(new Set())
    setDueDate('')
    setError(null)
    setSearchTerm('')
    setSuggestionReason(null)
    setIsSuggesting(false)
  }

  function handleToggleUser(userId: string) {
    if (!assignmentsReady || alreadyAssignedUserIds.has(userId)) return
    const profile = availableUsers.find(user => user.id === userId)
    if (profile) setSelectedProfiles(current => new Map(current).set(userId, profile))
    setSelectedUserIds((current) => toggleSelectedUserId(current, userId))
  }

  function handleToggleNode(nodeId: string) {
    setSelectedNodeIds((current) => {
      const next = new Set(current)
      if (next.has(nodeId)) next.delete(nodeId)
      else next.add(nodeId)
      return next
    })
  }

  function handleToggleRemoval(userId: string) {
    if (!assignmentsReady) return
    const source = assignedUserSources.get(userId)?.source
    if (source !== 'direct') return
    setPendingRemovalIds((prev) => {
      const next = new Set(prev)
      if (next.has(userId)) next.delete(userId)
      else next.add(userId)
      return next
    })
  }

  function handleSelectAllUsers() {
    if (!assignmentsReady) return
    if (selectableUserIds.length === 0) return
    setSelectedProfiles(current => new Map([...current, ...availableUsers.map(user => [user.id, user] as const)]))
    setSelectedUserIds(current => {
      const next = new Set(current)
      for (const userId of selectableUserIds) {
        if (allUsersSelected) next.delete(userId)
        else next.add(userId)
      }
      return next
    })
  }

  async function handleAssign() {
    if (!assignmentsReady || loadingAssignments || isAssigning) return
    if (assignmentMode === 'users') {
      if (selectedUserIds.size === 0 && pendingRemovalIds.size === 0) {
        setError(t('assignCourse.errors.selectUser'))
        return
      }
    } else if (assignmentMode === 'node' && selectedNodeIds.size === 0) {
      setError(t('assignCourse.errors.selectNode', { defaultValue: 'Selecciona al menos un nodo de estructura' }))
      return
    }

    setIsAssigning(true)
    setError(null)

    try {
      if (assignmentMode === 'users') {
        if (pendingRemovalIds.size > 0) {
          const deleteResponse = await fetch(`/api/${orgSlug}/business/courses/${courseId}/assign`, {
            method: 'DELETE',
            credentials: 'include',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ user_ids: Array.from(pendingRemovalIds) }),
          })
          const deleteData = (await deleteResponse.json()) as { error?: string; message?: string }
          if (!deleteResponse.ok) throw new Error(getCourseAssignmentErrorMessage(deleteData, t('assignCourse.errors.assignFailed')))
        }

        if (selectedUserIds.size > 0) {
          const response = await fetch(`/api/${orgSlug}/business/courses/${courseId}/assign`, {
            method: 'POST',
            credentials: 'include',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(buildBusinessAssignCoursePayload({ selectedUserIds, dueDate })),
          })
          const data = (await response.json()) as { error?: string; message?: string }
          if (!response.ok) throw new Error(getCourseAssignmentErrorMessage(data, t('assignCourse.errors.assignFailed')))
        }
      } else {
        const target =
          assignmentMode === 'all'
            ? { type: 'all' as const }
            : { type: 'node' as const, nodeIds: Array.from(selectedNodeIds), includeDescendants }

        const response = await fetch(`/api/${orgSlug}/business/courses/${courseId}/assign`, {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ target, due_date: dueDate || null, start_date: null, approach: null, message: null }),
        })
        const data = (await response.json()) as { error?: string; message?: string }
        if (!response.ok) throw new Error(getCourseAssignmentErrorMessage(data, t('assignCourse.errors.assignFailed')))
      }

      resetState()
      onAssignComplete()
      onClose()
    } catch (assignError) {
      // A concurrent assignment (or partial removal) changed server state.
      // Reload the badges so the next action is based on current assignments.
      setAssignmentsReloadVersion(current => current + 1)
      setError(
        assignError instanceof Error ? assignError.message : t('assignCourse.errors.assignFailed'),
      )
    } finally {
      setIsAssigning(false)
    }
  }

  async function handleSuggestLiaDate() {
    setIsSuggesting(true)
    setSuggestionReason(null)

    try {
      const today = new Date().toLocaleDateString('es-MX')
      const response = await fetch('/api/lia/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [
            {
              role: 'user',
              content: `Actúa como un planificador de formación experto (SofLIA).
Estoy asignando el curso "${courseTitle}" (ID: ${courseId}).
Analiza la duración típica y complejidad de un curso con este título.
Sugiere una fecha límite realista (deadline) contando desde hoy (${today}), asumiendo un ritmo de estudio profesional (2-3 horas semanales).

IMPORTANTE: Tu respuesta debe ser EXCLUSIVAMENTE un objeto JSON válido con este formato exacto (sin bloques de código markdown):
{ "suggested_date": "YYYY-MM-DD", "reason": "breve explicación de 15 palabras máximo" }`,
            },
          ],
          stream: false,
        }),
      })

      const data = (await response.json()) as { message?: { content?: string } }
      const content = data.message?.content || ''
      const jsonMatch = content.match(/\{[\s\S]*\}/)
      if (!jsonMatch) return

      const parsed = JSON.parse(jsonMatch[0]) as { suggested_date?: string; reason?: string }
      const suggestedDate = normalizeLiaSuggestedDate(parsed.suggested_date)
      if (!suggestedDate) return

      setDueDate(suggestedDate)
      setSuggestionReason(parsed.reason || null)
    } catch (suggestError) {
      techDebtLogger.error('Error obteniendo sugerencia de LIA:', suggestError)
    } finally {
      setIsSuggesting(false)
    }
  }

  function handleClose() {
    resetState()
    onClose()
  }

  return {
    // Mode
    assignmentMode,
    setAssignmentMode,
    // Users mode
    availableUsers,
    availableUserCount,
    activeUserCount,
    allUsersSelected,
    alreadyAssignedUserIds,
    assignedUserSources,
    selectedUserCount,
    selectedUserIds,
    selectedUsers,
    handleToggleUser,
    handleSelectAllUsers,
    handleToggleRemoval,
    pendingRemovalIds,
    // Node mode
    hierarchyNodes,
    selectedNodeIds,
    includeDescendants,
    handleToggleNode,
    setIncludeDescendants,
    // Config
    dueDate,
    setDueDate,
    setSuggestionReason,
    suggestionReason,
    isSuggesting,
    handleSuggestLiaDate,
    // Common
    error,
    isAssigning,
    loadingUsers,
    loadingAssignments,
    assignmentsReady,
    searchTerm,
    setSearchTerm,
    handleAssign,
    handleClose,
  }
}
