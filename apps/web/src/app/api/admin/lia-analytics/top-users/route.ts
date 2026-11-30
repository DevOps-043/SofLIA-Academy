import { logger as techDebtLogger } from '@/lib/utils/logger'
/**
 * API de LIA Analytics - Top Usuarios
 * 
 * Obtiene los usuarios con mayor uso de LIA
 */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/auth/requireAdmin';
import { parsePositiveInteger, readAllSupabasePages, visitSupabasePages } from '@/lib/api/pagination';
import {
  resolveLiaMessageCost,
  resolveLiaMessageTokens,
} from '../lia-analytics/message-metrics'

export const dynamic = 'force-dynamic';

interface AnalyticsUserInfo {
  id: string
  username?: string | null
  first_name?: string | null
  last_name?: string | null
  display_name?: string | null
  email?: string | null
  profile_picture_url?: string | null
  platform_role?: string | null
}

export async function GET(request: NextRequest) {
  try {
    // ✅ SEGURIDAD: Verificar autenticación y autorización de admin
    const auth = await requireAdmin();
    if (auth instanceof NextResponse) return auth;
    
    const supabase = await createClient();
    
    // Obtener parámetros
    const { searchParams } = new URL(request.url);
    const limit = parsePositiveInteger(searchParams.get('limit'), 10, 100);
    const sortBy = searchParams.get('sortBy') || 'cost'; // 'cost', 'messages', 'tokens'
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
      case 'all':
        startDate = new Date('2020-01-01');
        break;
    }
    
    // Obtener conversaciones en el período
    const { data: conversations, error: conversationsError } = await readAllSupabasePages((from, to) => supabase
      .from('lia_conversations')
      .select('conversation_id, user_id, total_messages, total_lia_messages')
      .gte('started_at', startDate.toISOString())
      .lte('started_at', endDate.toISOString())
      .order('started_at')
      .order('conversation_id')
      .range(from, to));
    if (conversationsError) throw conversationsError;
    
    if (!conversations || conversations.length === 0) {
      return NextResponse.json({
        success: true,
        data: {
          users: [],
          period: { start: startDate.toISOString(), end: endDate.toISOString() }
        }
      });
    }
    
    // Agrupar por usuario
    const userStats = new Map<string, {
      userId: string;
      conversations: number;
      messages: number;
      liaMessages: number;
      tokens: number;
      cost: number;
    }>();
    
    conversations.forEach(conv => {
      const existing = userStats.get(conv.user_id) || {
        userId: conv.user_id,
        conversations: 0,
        messages: 0,
        liaMessages: 0,
        tokens: 0,
        cost: 0
      };
      
      userStats.set(conv.user_id, {
        userId: conv.user_id,
        conversations: existing.conversations + 1,
        messages: existing.messages + (conv.total_messages || 0),
        liaMessages: existing.liaMessages + (conv.total_lia_messages || 0),
        tokens: existing.tokens,
        cost: existing.cost,
      });
    });

    const usersByConversation = new Map(conversations.map(row => [row.conversation_id, row.user_id]));
    const messagesError = await visitSupabasePages(
      (from, to) => supabase
        .from('lia_messages')
        .select('conversation_id, content, tokens_used, cost_usd, model_used, role, lia_conversations!lia_messages_conversation_id_fkey!inner()')
        .gte('lia_conversations.started_at', startDate.toISOString())
        .lte('lia_conversations.started_at', endDate.toISOString())
        .order('message_id')
        .range(from, to),
      (page) => {
        for (const message of page) {
          if (!message.conversation_id) continue;
          const userId = usersByConversation.get(message.conversation_id);
          const stats = userId ? userStats.get(userId) : undefined;
          if (!stats) continue;
          stats.tokens += resolveLiaMessageTokens(message);
          stats.cost += resolveLiaMessageCost(message);
        }
      },
    );
    if (messagesError) throw messagesError;
    
    // Convertir a array y ordenar
    let sortedUsers = Array.from(userStats.values());
    
    switch (sortBy) {
      case 'cost':
        sortedUsers.sort((a, b) => b.cost - a.cost);
        break;
      case 'tokens':
        sortedUsers.sort((a, b) => b.tokens - a.tokens);
        break;
      case 'messages':
        sortedUsers.sort((a, b) => b.messages - a.messages);
        break;
      case 'conversations':
        sortedUsers.sort((a, b) => b.conversations - a.conversations);
        break;
    }
    
    // Limitar resultados
    sortedUsers = sortedUsers.slice(0, limit);
    
    // Obtener información de usuarios (usando tabla 'users')
    const userIds = sortedUsers.map(u => u.userId);
    let usersMap = new Map<string, AnalyticsUserInfo>();
    
    if (userIds.length > 0) {
      const { data: users, error: usersError } = await supabase
        .from('users')
        .select('id, username, first_name, last_name, display_name, email, profile_picture_url, platform_role')
        .in('id', userIds)
        .limit(limit);
      if (usersError) throw usersError;
      
      usersMap = new Map(users?.map(u => [u.id, u]) || []);
    }
    
    // Enriquecer datos
    const enrichedUsers = sortedUsers.map((stats, index) => {
      const userInfo = usersMap.get(stats.userId);
      
      // Construir nombre: priorizar display_name, luego first_name + last_name, luego username
      const getUserName = (u: AnalyticsUserInfo) => {
        if (u.display_name) return u.display_name;
        const fullName = `${u.first_name || ''} ${u.last_name || ''}`.trim();
        if (fullName) return fullName;
        return u.username || 'Usuario';
      };
      
      return {
        rank: index + 1,
        user: userInfo ? {
          id: userInfo.id,
          name: getUserName(userInfo),
          email: userInfo.email,
          avatar: userInfo.profile_picture_url,
          role: userInfo.platform_role
        } : null,
        stats: {
          conversations: stats.conversations,
          messages: stats.messages,
          liaMessages: stats.liaMessages,
          tokens: stats.tokens,
          cost: Number(stats.cost.toFixed(6)),
          avgTokensPerConversation: stats.conversations > 0 
            ? Math.round(stats.tokens / stats.conversations)
            : 0,
          avgCostPerConversation: stats.conversations > 0 
            ? Number((stats.cost / stats.conversations).toFixed(6))
            : 0
        }
      };
    });
    
    // Calcular totales
    const totals = {
      totalUsers: userStats.size,
      totalConversations: Array.from(userStats.values()).reduce((sum, u) => sum + u.conversations, 0),
      totalMessages: Array.from(userStats.values()).reduce((sum, u) => sum + u.messages, 0),
      totalTokens: Array.from(userStats.values()).reduce((sum, u) => sum + u.tokens, 0),
      totalCost: Array.from(userStats.values()).reduce((sum, u) => sum + u.cost, 0)
    };
    
    return NextResponse.json({
      success: true,
      data: {
        users: enrichedUsers,
        totals: {
          ...totals,
          totalCost: Number(totals.totalCost.toFixed(6))
        },
        period: {
          start: startDate.toISOString(),
          end: endDate.toISOString(),
          type: period
        }
      }
    });
    
  } catch (error) {
    techDebtLogger.error('Error en LIA Analytics Top Users:', error);
    return NextResponse.json(
      { success: false, error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
