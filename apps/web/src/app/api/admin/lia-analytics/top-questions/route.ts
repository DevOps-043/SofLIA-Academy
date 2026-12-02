import { logger as techDebtLogger } from '@/lib/utils/logger'
/**
 * API de LIA Analytics - Top Questions/Temas Frecuentes
 * 
 * Analiza los mensajes de usuarios para identificar temas y preguntas frecuentes
 */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/auth/requireAdmin';
import { parsePositiveInteger, visitSupabasePages } from '@/lib/api/pagination';

export const dynamic = 'force-dynamic';

function getDateRange(period: string): { startDate: Date; endDate: Date } {
  const now = new Date();
  const endDate = new Date(now);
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

  return { startDate, endDate };
}

// Patrones para categorizar preguntas
const CATEGORY_PATTERNS: Record<string, RegExp[]> = {
  course: [
    /curso/i, /lección/i, /módulo/i, /tema/i, /capítulo/i, /contenido/i,
    /aprender/i, /estudiar/i, /clase/i, /material/i
  ],
  activity: [
    /actividad/i, /ejercicio/i, /práctica/i, /tarea/i, /quiz/i,
    /evaluación/i, /respuesta/i, /completar/i, /resolver/i
  ],
  technical: [
    /error/i, /problema/i, /no funciona/i, /bug/i, /falla/i,
    /ayuda/i, /cómo puedo/i, /no puedo/i, /no me deja/i
  ],
  concept: [
    /qué es/i, /qué significa/i, /definición/i, /concepto/i, /explica/i,
    /por qué/i, /cómo funciona/i, /diferencia/i, /ejemplo/i
  ],
  general: [
    /hola/i, /buenos días/i, /gracias/i, /ayuda/i
  ]
};

function categorizeMessage(content: string): string {
  for (const [category, patterns] of Object.entries(CATEGORY_PATTERNS)) {
    for (const pattern of patterns) {
      if (pattern.test(content)) {
        return category;
      }
    }
  }
  return 'other';
}

function detectSentiment(content: string): 'positive' | 'neutral' | 'negative' {
  const positiveWords = /gracias|excelente|perfecto|genial|increíble|entendí|claro|bien|👍|😊|🙏/i;
  const negativeWords = /no entiendo|confundido|difícil|problema|error|mal|no funciona|frustrado|😕|😢/i;
  
  if (positiveWords.test(content)) return 'positive';
  if (negativeWords.test(content)) return 'negative';
  return 'neutral';
}

// Extraer el tema principal de un mensaje
function extractTopic(content: string): string {
  // Limpiar y truncar el mensaje
  let topic = content
    .replace(/[¿?¡!.,;:()[\]{}]/g, '')
    .trim()
    .slice(0, 80);
  
  // Capitalizar primera letra
  if (topic.length > 0) {
    topic = topic.charAt(0).toUpperCase() + topic.slice(1);
  }
  
  return topic || 'Pregunta general';
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin();
    if (auth instanceof NextResponse) return auth;

    const supabase = await createClient();
    const { searchParams } = new URL(request.url);
    const period = searchParams.get('period') || 'month';
    const limit = parsePositiveInteger(searchParams.get('limit'), 10, 100);

    const { startDate, endDate } = getDateRange(period);

    const topicCounts = new Map<string, {
      question: string;
      count: number;
      category: string;
      totalResponseTime: number;
      sentiments: { positive: number; neutral: number; negative: number };
    }>();
    const categoryCounter: Record<string, number> = {};
    let totalQuestions = 0;

    const error = await visitSupabasePages(
      (from, to) => supabase
        .from('lia_messages')
        .select('content, response_time_ms')
        .eq('role', 'user')
        .gte('created_at', startDate.toISOString())
        .lte('created_at', endDate.toISOString())
        .order('created_at', { ascending: false })
        .order('message_id')
        .range(from, to),
      (page) => {
        totalQuestions += page.length;
        for (const message of page) {
          if (!message.content || message.content.length < 5) continue;
          const topic = extractTopic(message.content);
          const key = topic.slice(0, 30).toLowerCase();
          const category = categorizeMessage(message.content);
          const sentiment = detectSentiment(message.content);

          categoryCounter[category] = (categoryCounter[category] || 0) + 1;
          const group = topicCounts.get(key) || {
            question: topic,
            count: 0,
            category,
            totalResponseTime: 0,
            sentiments: { positive: 0, neutral: 0, negative: 0 },
          };
          group.count++;
          group.totalResponseTime += message.response_time_ms || 0;
          group.sentiments[sentiment]++;
          topicCounts.set(key, group);
        }
      },
    );
    if (error) {
      techDebtLogger.error('Error fetching messages for top questions:', error);
      return NextResponse.json({ success: false, error: 'Error al obtener datos' }, { status: 500 });
    }

    // Convertir a array y ordenar por frecuencia
    const sortedTopics = Array.from(topicCounts.values())
      .map(data => ({
        question: data.question,
        count: data.count,
        category: data.category,
        avgResponseTime: data.count > 0 ? Math.round(data.totalResponseTime / data.count) : 0,
        sentiment: data.sentiments.positive > data.sentiments.negative 
          ? 'positive' as const
          : data.sentiments.negative > data.sentiments.positive 
            ? 'negative' as const
            : 'neutral' as const
      }))
      .filter(t => t.count >= 2) // Solo mostrar temas con al menos 2 ocurrencias
      .sort((a, b) => b.count - a.count)
      .slice(0, limit);

    // Encontrar categoría más frecuente
    const topCategory = Object.entries(categoryCounter)
      .sort((a, b) => b[1] - a[1])[0]?.[0] || null;

    return NextResponse.json({
      success: true,
      data: {
        questions: sortedTopics,
        totalQuestions,
        topCategory,
        categoryCounts: categoryCounter,
        period: {
          start: startDate.toISOString(),
          end: endDate.toISOString()
        }
      }
    });

  } catch (error) {
    techDebtLogger.error('Error en LIA Analytics Top Questions:', error);
    return NextResponse.json(
      { success: false, error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
