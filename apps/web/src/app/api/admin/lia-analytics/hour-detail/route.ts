import { logger as techDebtLogger } from '@/lib/utils/logger'
/**
 * API de LIA Analytics - Detalle por Hora
 * 
 * Obtiene información detallada de actividad para un día/hora específico
 */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { readSupabasePagesByIds, visitSupabasePages } from '@/lib/api/pagination';
import { requireAdmin } from '@/lib/auth/requireAdmin';
import {
  resolveLiaMessageCost,
  resolveLiaMessageModel,
  resolveLiaMessageTokens,
} from '../lia-analytics/message-metrics'

export const dynamic = 'force-dynamic';

interface LiaAnalyticsMessageRow {
  message_id: string
  conversation_id: string
  role: string
  content: string | null
  tokens_used: number | null
  cost_usd: number | null
  response_time_ms: number | null
  created_at: string
  model_used: string | null
}

interface LiaAnalyticsUserRow {
  id: string
  username: string | null
  first_name: string | null
  last_name: string | null
  display_name: string | null
  email: string | null
  profile_picture_url: string | null
}

interface UserActivityEntry {
  user: LiaAnalyticsUserRow | undefined
  messageCount: number
  conversations: Set<string>
  questions: string[]
  tokens: number
  cost: number
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin();
    if (auth instanceof NextResponse) return auth;

    const supabase = await createClient();
    const { searchParams } = new URL(request.url);
    
    const dayOfWeek = parseInt(searchParams.get('dayOfWeek') || '0');
    const hour = parseInt(searchParams.get('hour') || '0');
    const period = searchParams.get('period') || 'month';

    // Calcular rango de fechas según el período
    const now = new Date();
    let startDate = new Date(now);
    
    switch (period) {
      case 'today':
        startDate.setUTCHours(0, 0, 0, 0);
        break;
      case 'week':
        startDate.setUTCDate(startDate.getUTCDate() - 7);
        break;
      case 'month':
        startDate.setUTCMonth(startDate.getUTCMonth() - 1);
        break;
      case 'quarter':
        startDate.setUTCMonth(startDate.getUTCMonth() - 3);
        break;
      case 'year':
        startDate.setUTCFullYear(startDate.getUTCFullYear() - 1);
        break;
      default:
        startDate.setUTCMonth(startDate.getUTCMonth() - 1);
    }

    const filteredMessages: LiaAnalyticsMessageRow[] = [];
    const messageError = await visitSupabasePages(
      (from, to) => supabase
        .from('lia_messages')
        .select('message_id, conversation_id, role, content, tokens_used, cost_usd, response_time_ms, created_at, model_used')
        .gte('created_at', startDate.toISOString())
        .lte('created_at', now.toISOString())
        .order('created_at', { ascending: false })
        .order('message_id')
        .range(from, to),
      (messages) => {
        for (const message of messages) {
          const { created_at } = message;
          if (!created_at) continue;
          const date = new Date(created_at);
          if (date.getUTCDay() === dayOfWeek && date.getUTCHours() === hour) {
            filteredMessages.push({ ...message, created_at });
          }
        }
      },
    );
    if (messageError) throw messageError;

    const conversationIds = [...new Set(filteredMessages.map(message => message.conversation_id))];
    const { data: conversations, error: conversationError } = await readSupabasePagesByIds(conversationIds, (ids, from, to) => supabase
      .from('lia_conversations')
      .select('conversation_id, user_id, context_type')
      .in('conversation_id', ids)
      .order('conversation_id')
      .range(from, to));
    if (conversationError) throw conversationError;

    const conversationById = new Map(conversations.map(conversation => [conversation.conversation_id, conversation]));
    const userIds = [...new Set(conversations.map(conversation => conversation.user_id))];
    const { data: users, error: userError } = await readSupabasePagesByIds(userIds, (ids, from, to) => supabase
      .from('users')
      .select('id, username, first_name, last_name, display_name, email, profile_picture_url')
      .in('id', ids)
      .order('id')
      .range(from, to));
    if (userError) throw userError;

    const usersMap = new Map(users.map(user => [user.id, user]));

    // Helper para nombre de usuario
    const getUserName = (u: LiaAnalyticsUserRow | undefined) => {
      if (!u) return 'Usuario desconocido';
      if (u.display_name) return u.display_name;
      const fullName = `${u.first_name || ''} ${u.last_name || ''}`.trim();
      if (fullName) return fullName;
      return u.username || u.email?.split('@')[0] || 'Usuario';
    };

    // Calcular métricas
    const userMessages = filteredMessages.filter(m => m.role === 'user');
    const assistantMessages = filteredMessages.filter(m => m.role === 'assistant');
    
    const totalTokens = filteredMessages.reduce((sum, m) => sum + resolveLiaMessageTokens(m), 0);
    const totalCost = filteredMessages.reduce((sum, m) => sum + resolveLiaMessageCost(m), 0);
    const avgResponseTime = assistantMessages.length > 0
      ? Math.round(assistantMessages.reduce((sum, m) => sum + (m.response_time_ms || 0), 0) / assistantMessages.length)
      : 0;

    // Agrupar por usuario con detalles
    const userActivity = new Map<string, UserActivityEntry>();

    filteredMessages.forEach(msg => {
      const conv = conversationById.get(msg.conversation_id);
      if (!conv) return;

      const userId = conv.user_id;
      const existing = userActivity.get(userId) || {
        user: usersMap.get(userId),
        messageCount: 0,
        conversations: new Set<string>(),
        questions: [],
        tokens: 0,
        cost: 0
      };

      existing.messageCount++;
      existing.tokens += resolveLiaMessageTokens(msg);
      existing.cost += resolveLiaMessageCost(msg);

      existing.conversations.add(msg.conversation_id);

      if (msg.role === 'user' && msg.content && msg.content.length > 10 && existing.questions.length < 3) {
        existing.questions.push(msg.content.slice(0, 100));
      }

      userActivity.set(userId, existing);
    });

    // Convertir a array ordenado por actividad
    const topUsers = Array.from(userActivity.values())
      .map(ua => ({
        name: getUserName(ua.user),
        email: ua.user?.email,
        avatar: ua.user?.profile_picture_url,
        messageCount: ua.messageCount,
        conversationCount: ua.conversations.size,
        questions: ua.questions.slice(0, 3),
        tokens: ua.tokens,
        cost: Number(ua.cost.toFixed(6))
      }))
      .sort((a, b) => b.messageCount - a.messageCount)
      .slice(0, 10);

    // Obtener preguntas más interesantes (más largas = probablemente más sustanciales)
    const topQuestions = userMessages
      .filter(m => m.content && m.content.length > 20)
      .sort((a, b) => (b.content?.length || 0) - (a.content?.length || 0))
      .slice(0, 10)
      .map(m => ({
        content: m.content?.slice(0, 150) ?? '',
        timestamp: m.created_at,
        responseTime: assistantMessages.find(am => 
          am.conversation_id === m.conversation_id && 
          new Date(am.created_at) > new Date(m.created_at)
        )?.response_time_ms || null
      }));

    // Distribución por contexto
    const contextCounts: Record<string, number> = {};
    conversations.forEach(conv => {
      const ctx = conv.context_type || 'general';
      contextCounts[ctx] = (contextCounts[ctx] || 0) + 1;
    });

    // Modelos usados
    const modelCounts: Record<string, number> = {};
    assistantMessages.forEach(msg => {
      const model = resolveLiaMessageModel(msg);
      modelCounts[model] = (modelCounts[model] || 0) + 1;
    });

    // Fechas específicas en que ocurrió actividad
    const activityDates = [...new Set(filteredMessages.map(m => {
      const d = new Date(m.created_at);
      return d.toISOString().split('T')[0];
    }))].sort().reverse().slice(0, 10);

    const DAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

    return NextResponse.json({
      success: true,
      data: {
        slot: {
          dayOfWeek,
          dayName: DAYS[dayOfWeek],
          hour,
          hourFormatted: `${hour}:00 - ${hour}:59`
        },
        summary: {
          totalMessages: filteredMessages.length,
          userMessages: userMessages.length,
          assistantMessages: assistantMessages.length,
          uniqueUsers: userIds.length,
          uniqueConversations: conversationIds.length,
          totalTokens,
          totalCost: Number(totalCost.toFixed(6)),
          avgResponseTime
        },
        topUsers,
        topQuestions,
        contextDistribution: Object.entries(contextCounts).map(([context, count]) => ({
          context,
          count,
          percentage: Math.round((count / conversationIds.length) * 100)
        })),
        modelsUsed: Object.entries(modelCounts).map(([model, count]) => ({
          model: model.replace('gemini-', 'Gemini '),
          count
        })),
        activityDates,
        period: {
          start: startDate.toISOString(),
          end: now.toISOString()
        }
      }
    });

  } catch (error) {
    techDebtLogger.error('Error en LIA Analytics Hour Detail:', error);
    return NextResponse.json(
      { success: false, error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
