import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireAdmin } from '@/lib/auth/requireAdmin'
import { visitSupabasePages } from '@/lib/api/pagination'
import { cacheGet, cacheSet } from '@/lib/cache/ttlCache'
import { cacheHeaders } from '@/lib/utils/cache-headers'
import { logger } from '@/lib/utils/logger'

// Métricas agregadas de engagement del dashboard: mismo resultado para todos
// los admins, sin frescura al segundo. Se cachea en servidor para no recalcular
// la consulta analítica pesada en cada carga. Auth por request.
const ENGAGEMENT_CACHE_KEY = 'admin-user-stats:engagement'
const ENGAGEMENT_CACHE_TTL_MS = 60_000

interface EngagementStats {
  activationRate: number
  weeklyReturn: number
  avgSatisfaction: number
  inactiveUsers30d: number
  newVsRecurring: Array<{ week: string; new: number; recurring: number }>
  ratingDistribution: Array<{ rating: number; count: number }>
  engagementByOrg: Array<{ org: string; ratio: number; active: number; total: number }>
  usersByCountry: Array<{ country: string; count: number }>
}

interface UserStatsEngagementRpcClient {
  rpc(
    fn: 'get_admin_user_stats_engagement',
    args?: Record<string, never>,
  ): PromiseLike<{
    data: EngagementStats | null
    error: { message?: string } | null
  }>
}

export async function GET() {
  try {
    const auth = await requireAdmin()
    if (auth instanceof NextResponse) return auth

    const cached = cacheGet<Record<string, unknown>>(ENGAGEMENT_CACHE_KEY)
    if (cached) {
      return NextResponse.json(cached, { headers: cacheHeaders.privateShort })
    }

    // Cachea el payload y responde (usado en el camino RPC y en el fallback).
    const respond = (payload: Record<string, unknown>) => {
      cacheSet(ENGAGEMENT_CACHE_KEY, payload, ENGAGEMENT_CACHE_TTL_MS)
      return NextResponse.json(payload, { headers: cacheHeaders.privateShort })
    }

    const supabase = createAdminClient()
    const { data: rpcEngagement, error: rpcError } = await (
      supabase as unknown as UserStatsEngagementRpcClient
    ).rpc('get_admin_user_stats_engagement', {})

    if (!rpcError && rpcEngagement) {
      return respond(rpcEngagement as unknown as Record<string, unknown>)
    }

    if (rpcError) {
      logger.warn('Admin user engagement stats RPC unavailable, using fallback', {
        error: rpcError.message,
      })
    }

    const now = new Date()
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 86_400_000).toISOString()
    const thisWeek = getWeekStart(now)
    const weeks = Array.from({ length: 8 }, (_, index) =>
      getWeekStart(new Date(now.getTime() - index * 7 * 86_400_000)),
    )
    const lastWeek = weeks[1]
    const activityByWeek = new Map(weeks.map(week => [week, new Set<string>()]))
    const newUserIds = new Set<string>()
    const newUsersByWeek = new Map<string, number>()
    const ratings = new Map<number, number>()
    const orgMetrics = new Map<string, EngagementStats['engagementByOrg'][number]>()
    const countryCounts = new Map<string, number>()
    let ratingTotal = 0
    let ratingCount = 0

    const [
      totalUsers, enrolledUsers, inactiveUsers,
      ratingsError, activityError, newUsersError, orgError, countriesError,
    ] = await Promise.all([
      supabase.from('users').select('id', { count: 'exact', head: true }),
      supabase.from('users')
        .select('id, user_course_enrollments!user_course_enrollments_user_id_fkey!inner()', {
          count: 'exact', head: true,
        }),
      supabase.from('users').select('id', { count: 'exact', head: true })
        .or(`last_login_at.is.null,last_login_at.lt.${thirtyDaysAgo}`),
      visitSupabasePages((from, to) => supabase.from('course_reviews')
        .select('rating').order('review_id').range(from, to), rows => {
        for (const { rating } of rows) {
          ratingTotal += rating
          ratingCount++
          ratings.set(rating, (ratings.get(rating) ?? 0) + 1)
        }
      }),
      visitSupabasePages((from, to) => supabase.from('daily_progress')
        .select('user_id, progress_date').gte('progress_date', weeks[weeks.length - 1])
        .eq('had_activity', true).order('id').range(from, to), rows => {
        for (const row of rows) {
          activityByWeek.get(getWeekStart(new Date(row.progress_date)))?.add(row.user_id)
        }
      }),
      visitSupabasePages((from, to) => supabase.from('users')
        .select('id, created_at').gte('created_at', new Date(now.getTime() - 56 * 86_400_000).toISOString())
        .order('id').range(from, to), rows => {
        for (const row of rows) {
          newUserIds.add(row.id)
          const week = getWeekStart(new Date(row.created_at))
          newUsersByWeek.set(week, (newUsersByWeek.get(week) ?? 0) + 1)
        }
      }),
      visitSupabasePages((from, to) => supabase.from('organization_analytics')
        .select('organization_id, active_users, total_users, organizations(name)')
        .order('date', { ascending: false }).order('id').range(from, to), rows => {
        for (const row of rows) {
          if (orgMetrics.has(row.organization_id)) continue
          const active = row.active_users ?? 0
          const total = row.total_users ?? 0
          orgMetrics.set(row.organization_id, {
            org: row.organizations?.name || 'Org desconocida',
            ratio: total > 0 ? Math.round((active / total) * 100) : 0,
            active,
            total,
          })
        }
      }),
      visitSupabasePages((from, to) => supabase.from('users')
        .select('country_code').not('country_code', 'is', null).order('id').range(from, to), rows => {
        for (const row of rows) {
          const country = row.country_code || 'Desconocido'
          countryCounts.set(country, (countryCounts.get(country) ?? 0) + 1)
        }
      }),
    ])

    const error = totalUsers.error ?? enrolledUsers.error ?? inactiveUsers.error ??
      ratingsError ?? activityError ?? newUsersError ?? orgError ?? countriesError
    if (error) throw error

    const total = totalUsers.count ?? 0
    const returningUsers = [...(activityByWeek.get(thisWeek) ?? [])]
      .filter(userId => activityByWeek.get(lastWeek)?.has(userId)).length
    const lastWeekActive = activityByWeek.get(lastWeek)?.size ?? 0

    return respond({
      activationRate: total > 0 ? Math.round(((enrolledUsers.count ?? 0) / total) * 100) : 0,
      weeklyReturn: lastWeekActive > 0 ? Math.round((returningUsers / lastWeekActive) * 100) : 0,
      avgSatisfaction: ratingCount > 0 ? Math.round((ratingTotal / ratingCount) * 10) / 10 : 0,
      inactiveUsers30d: inactiveUsers.count ?? 0,
      newVsRecurring: [...activityByWeek.entries()].reverse().map(([week, active]) => ({
        week,
        new: newUsersByWeek.get(week) ?? 0,
        recurring: [...active].filter(userId => !newUserIds.has(userId)).length,
      })),
      ratingDistribution: [1, 2, 3, 4, 5].map(rating => ({ rating, count: ratings.get(rating) ?? 0 })),
      engagementByOrg: [...orgMetrics.values()].sort((a, b) => b.ratio - a.ratio),
      usersByCountry: Array.from(countryCounts, ([country, count]) => ({ country, count }))
        .sort((a, b) => b.count - a.count),
    })

  } catch (error) {
    logger.error('Unexpected error in admin user stats engagement route', { error })
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    )
  }
}

function getWeekStart(date: Date): string {
  const d = new Date(date)
  d.setUTCDate(d.getUTCDate() - d.getUTCDay())
  return d.toISOString().split('T')[0]
}
