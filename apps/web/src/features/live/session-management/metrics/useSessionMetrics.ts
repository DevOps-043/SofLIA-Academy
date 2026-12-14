"use client";

import { useState } from "react";
import useSWR from "swr";
import { useTranslation } from "react-i18next";
import { liveFetch } from "../../client";
import {
  SESSION_METRICS_LOCALES, sessionInsightsSchema, sessionMetricsSchema,
  type SessionMetrics, type SessionMetricsLocale,
} from "../../session-metrics.contract";

function metricsLocale(language: string | undefined): SessionMetricsLocale {
  const base = (language ?? "es").slice(0, 2) as SessionMetricsLocale;
  return SESSION_METRICS_LOCALES.includes(base) ? base : "es";
}

/** Carga las métricas solo cuando el panel está abierto y genera recomendaciones bajo demanda. */
export function useSessionMetrics(endpoint: string, open: boolean) {
  const { t, i18n } = useTranslation("instructor");
  const { data, error, mutate, isValidating } = useSWR<SessionMetrics>(open ? `${endpoint}/metrics` : null, async (url: string) => {
    const parsed = sessionMetricsSchema.safeParse(await liveFetch<unknown>(url));
    if (!parsed.success) throw new Error(t("sessionMetrics.incompatible"));
    return parsed.data;
  }, { revalidateOnFocus: false });
  const [generating, setGenerating] = useState(false);
  const [failure, setFailure] = useState("");

  async function generate() {
    if (generating) return;
    setGenerating(true); setFailure("");
    try {
      const result = await liveFetch<{ insights: unknown }>(`${endpoint}/metrics/insights`, { locale: metricsLocale(i18n?.language) });
      const insights = sessionInsightsSchema.safeParse(result.insights);
      if (!insights.success) throw new Error(t("sessionMetrics.incompatible"));
      await mutate(current => current ? { ...current, insights: insights.data } : current, { revalidate: false });
    } catch (cause) {
      setFailure(cause instanceof Error && cause.message ? cause.message : t("sessionMetrics.insights.failed"));
    } finally { setGenerating(false); }
  }

  return { data, error: error as Error | undefined, isValidating, reload: () => mutate(), generate, generating, failure };
}

export type SessionMetricsState = ReturnType<typeof useSessionMetrics>;
