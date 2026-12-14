"use client";

import { Lightbulb, Lock, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/shared/utils/cn";
import type { SessionInsights } from "../../session-metrics.contract";
import management from "../SessionManagement.module.css";
import { MetricCard } from "./MetricPrimitives";
import styles from "./SessionMetrics.module.css";

function InsightList({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return <div className={styles.insightBlock}>
    <p className={styles.subTitle}>{title}</p>
    <ul className={styles.list}>{items.map((item, index) => <li key={index}>{item}</li>)}</ul>
  </div>;
}

/** «Cómo mejorar»: recomendaciones bajo demanda con la última versión guardada. */
export function InsightsCard({ insights, generating, failure, onGenerate }: {
  insights: SessionInsights | null; generating: boolean; failure: string; onGenerate: () => void;
}) {
  const { t } = useTranslation("instructor");
  const label = generating ? "sessionMetrics.insights.generating" : insights ? "sessionMetrics.insights.regenerate" : "sessionMetrics.insights.generate";
  return <MetricCard icon={<Lightbulb />} title={t("sessionMetrics.insights.title")} labelledBy="metrics-insights" wide>
    <p className={styles.note}>{t("sessionMetrics.insights.subtitle")}</p>
    <div className={management.actions}>
      <button type="button" className={cn(management.button, management.buttonPrimary)} disabled={generating} onClick={onGenerate}>
        <Sparkles aria-hidden="true" /> {t(label)}
      </button>
    </div>
    {failure && <p role="alert" className={cn(management.message, management.messageError)}>{failure}</p>}
    {insights && <>
      <p className={styles.insightText}>{insights.summary}</p>
      <InsightList title={t("sessionMetrics.insights.strengths")} items={insights.strengths} />
      <InsightList title={t("sessionMetrics.insights.difficulties")} items={insights.difficulties} />
      <InsightList title={t("sessionMetrics.insights.recommendations")} items={insights.recommendations} />
      <p className={styles.note}>{t("sessionMetrics.insights.generatedAt", { date: new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(insights.generated_at)) })}</p>
    </>}
    <p className={styles.privacy}><Lock aria-hidden="true" />{t("sessionMetrics.insights.privacy")}</p>
  </MetricCard>;
}
