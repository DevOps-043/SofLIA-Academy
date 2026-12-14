import 'server-only';
import { generateAiText, isAiPurposeAvailable } from '@/lib/ai/providers/ai-text-gateway.server';
import { logger } from '@/lib/utils/logger';
import { checked, LiveError, liveSession, type LiveContext } from '../../server';
import { buildSessionMetrics } from '../../session-metrics.aggregate';
import { sessionInsightsSchema, type SessionInsights, type SessionMetricsLocale } from '../../session-metrics.contract';
import { loadSessionMetricsSources } from '../session-metrics.service';
import { buildSessionInsightsPayload, hasSessionActivity } from './payload';
import { parseSessionInsightsOutput } from './parse';
import { buildSessionInsightsPrompt } from './prompt';

const PURPOSE = 'reports_analytics_insights' as const;
/** Evita regenerar en ráfaga; el límite por usuario de la ruta cubre el resto. */
export const SESSION_INSIGHTS_COOLDOWN_MS = 60_000;

/**
 * «Cómo mejorar»: recomendaciones bajo demanda sobre métricas agregadas, el chat conservado
 * y los temas anónimos de SofLIA. Guarda el último resultado por sesión.
 */
export async function generateSessionInsights(context: LiveContext, sessionId: string, locale: SessionMetricsLocale): Promise<SessionInsights> {
  const { session } = await liveSession(context, sessionId, true);
  const previous = checked(await context.db.from('live_session_metric_insights').select('generated_at').eq('session_id', sessionId).maybeSingle());
  if (previous && Date.now() - Date.parse(previous.generated_at) < SESSION_INSIGHTS_COOLDOWN_MS) {
    throw new LiveError(429, 'Espera un minuto antes de generar nuevas recomendaciones.');
  }
  if (!await isAiPurposeAvailable(PURPOSE)) throw new LiveError(503, 'La IA no está disponible en esta organización por ahora.');

  const sources = await loadSessionMetricsSources(context, session);
  const metrics = buildSessionMetrics(sources);
  if (!hasSessionActivity(metrics)) throw new LiveError(409, 'Aún no hay actividad suficiente en la sesión para generar recomendaciones.');

  let output: ReturnType<typeof parseSessionInsightsOutput> = null;
  let model: string | null = null;
  try {
    const result = await generateAiText({
      purpose: PURPOSE,
      circuitBreakerName: 'live_session_insights',
      systemInstruction: profile => buildSessionInsightsPrompt(profile, locale),
      prompt: JSON.stringify(buildSessionInsightsPayload(session.title, metrics, sources)),
      responseAsJson: true,
      maxOutputTokens: 2000,
      timeoutMs: 30_000,
      maxRetries: 0,
    });
    model = result.model;
    output = parseSessionInsightsOutput(result.text);
  } catch (error) {
    logger.error('Live session insights failed', { errorType: error instanceof Error ? error.name : 'unknown' });
  }
  if (!output) throw new LiveError(503, 'SofLIA no pudo generar recomendaciones. Vuelve a intentarlo en unos minutos.');

  const insights = sessionInsightsSchema.parse({ ...output, locale, generated_at: new Date().toISOString() });
  checked(await context.db.from('live_session_metric_insights').upsert({
    session_id: sessionId, insights, model: model?.slice(0, 200) ?? null, locale,
    generated_by: context.userId, generated_at: insights.generated_at,
  }, { onConflict: 'session_id' }));
  return insights;
}
