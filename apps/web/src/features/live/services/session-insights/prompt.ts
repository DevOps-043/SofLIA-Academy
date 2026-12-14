import { selectPromptVariant, type PromptModelProfile } from '@/lib/ai/prompts';
import type { SessionMetricsLocale } from '../../session-metrics.contract';
import { buildSessionInsightsPromptForGoogle } from './prompt.google';
import { buildSessionInsightsPromptForOpenAi } from './prompt.openai';

/** Instrucción de sistema de las recomendaciones de sesión: elige la variante del proveedor. */
export function buildSessionInsightsPrompt(profile: PromptModelProfile, locale: SessionMetricsLocale): string {
  return selectPromptVariant<[SessionMetricsLocale]>(
    profile,
    { google: buildSessionInsightsPromptForGoogle, openai: buildSessionInsightsPromptForOpenAi },
    locale,
  );
}
