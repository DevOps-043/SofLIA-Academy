import { logger as techDebtLogger } from '@/lib/utils/logger'
/**
 * API de LIA Analytics - Actividades
 * 
 * Métricas de rendimiento de actividades interactivas
 */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/auth/requireAdmin';
import { visitSupabasePages } from '@/lib/api/pagination';

export const dynamic = 'force-dynamic';

function percent(count: number, total: number) {
  return total > 0 ? Number(((count / total) * 100).toFixed(1)) : 0;
}

export async function GET(request: NextRequest) {
  try {
    // ✅ SEGURIDAD: Verificar autenticación y autorización de admin
    const auth = await requireAdmin();
    if (auth instanceof NextResponse) return auth;
    
    const supabase = await createClient();
    
    // Obtener parámetros
    const { searchParams } = new URL(request.url);
    const period = searchParams.get('period') || 'month';
    
    // Calcular fechas según el período
    const endDate = new Date();
    let startDate = new Date();
    
    switch (period) {
      case 'day':
        startDate.setHours(0, 0, 0, 0);
        break;
      case 'week':
        startDate.setDate(startDate.getDate() - 7);
        break;
      case 'month':
        startDate.setMonth(startDate.getMonth() - 1);
        break;
      case 'year':
        startDate.setFullYear(startDate.getFullYear() - 1);
        break;
    }
    
    const statusCounts = {
      started: 0,
      in_progress: 0,
      completed: 0,
      abandoned: 0
    };
    const activityGroups = new Map<string, {
      activityId: string;
      total: number;
      completed: number;
      abandoned: number;
      time: number;
      timed: number;
      redirections: number;
    }>();
    let totalActivities = 0;
    let totalCompletionTime = 0;
    let completionTimeCount = 0;
    let totalRedirections = 0;

    const error = await visitSupabasePages(
      (from, to) => supabase
        .from('lia_activity_completions')
        .select('activity_id, status, time_to_complete_seconds, lia_had_to_redirect')
        .gte('started_at', startDate.toISOString())
        .lte('started_at', endDate.toISOString())
        .order('started_at')
        .order('completion_id')
        .range(from, to),
      (page) => {
        totalActivities += page.length;
        for (const row of page) {
          const status = row.status as keyof typeof statusCounts;
          if (Object.hasOwn(statusCounts, status)) statusCounts[status]++;

          const activityId = row.activity_id || 'unknown';
          const group = activityGroups.get(activityId) || {
            activityId, total: 0, completed: 0, abandoned: 0, time: 0, timed: 0, redirections: 0,
          };
          group.total++;
          if (status === 'completed') group.completed++;
          if (status === 'abandoned') group.abandoned++;
          if (row.time_to_complete_seconds) {
            totalCompletionTime += row.time_to_complete_seconds;
            completionTimeCount++;
            group.time += row.time_to_complete_seconds;
            group.timed++;
          }
          const redirections = row.lia_had_to_redirect || 0;
          totalRedirections += redirections;
          group.redirections += redirections;
          activityGroups.set(activityId, group);
        }
      },
    );
    if (error) throw error;

    const completionRate = percent(statusCounts.completed, totalActivities);
    const abandonRate = percent(statusCounts.abandoned, totalActivities);
    const avgCompletionTimeSeconds = completionTimeCount > 0
      ? Math.round(totalCompletionTime / completionTimeCount)
      : 0;
    const avgRedirections = totalActivities > 0
      ? Number((totalRedirections / totalActivities).toFixed(2))
      : 0;

    const byActivity = Array.from(activityGroups.values()).map(group => ({
      activityId: group.activityId,
      total: group.total,
      completed: group.completed,
      abandoned: group.abandoned,
      completionRate: percent(group.completed, group.total),
      avgCompletionTimeSeconds: group.timed > 0 ? Math.round(group.time / group.timed) : 0,
      avgRedirections: Number((group.redirections / group.total).toFixed(2)),
    })).sort((a, b) => b.total - a.total);

    // Distribución por estado
    const byStatus = [
      { status: 'completed', count: statusCounts.completed, percentage: completionRate, color: 'var(--color-success)' },
      { status: 'in_progress', count: statusCounts.in_progress, percentage: percent(statusCounts.in_progress, totalActivities), color: 'var(--color-info)' },
      { status: 'started', count: statusCounts.started, percentage: percent(statusCounts.started, totalActivities), color: 'var(--color-warning)' },
      { status: 'abandoned', count: statusCounts.abandoned, percentage: abandonRate, color: 'var(--color-error)' }
    ].filter(s => s.count > 0);
    
    return NextResponse.json({
      success: true,
      data: {
        summary: {
          totalActivities,
          completedActivities: statusCounts.completed,
          abandonedActivities: statusCounts.abandoned,
          inProgressActivities: statusCounts.in_progress + statusCounts.started,
          completionRate,
          abandonRate,
          avgCompletionTimeSeconds,
          avgRedirections
        },
        byStatus,
        byActivity: byActivity.slice(0, 10), // Top 10 actividades
        period: {
          start: startDate.toISOString(),
          end: endDate.toISOString(),
          ...(totalActivities > 0 ? { type: period } : {})
        }
      }
    });
    
  } catch (error) {
    techDebtLogger.error('Error en LIA Analytics Activities:', error);
    return NextResponse.json(
      { success: false, error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
