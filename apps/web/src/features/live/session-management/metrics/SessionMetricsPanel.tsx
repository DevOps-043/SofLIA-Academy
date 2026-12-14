"use client";

import { useState } from "react";
import { BarChart3, ChevronDown, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/shared/utils/cn";
import management from "../SessionManagement.module.css";
import { PracticesCard, QuizzesCard } from "./MetricsActivities";
import { ChatCard, SofliaCard } from "./MetricsConversation";
import { InsightsCard } from "./MetricsInsights";
import { AttendanceCard, NotesCard, RatingCard } from "./MetricsOverview";
import { useSessionMetrics } from "./useSessionMetrics";
import styles from "./SessionMetrics.module.css";

/**
 * «Métricas» de la sesión para quien la gestiona. Se carga al abrirla para no calcular
 * agregados en cada refresco de la ficha.
 */
export function SessionMetricsPanel({ endpoint }: { endpoint: string }) {
  const { t } = useTranslation("instructor");
  const [open, setOpen] = useState(false);
  const metrics = useSessionMetrics(endpoint, open);
  const { data, error } = metrics;

  return <section className={management.panel} aria-labelledby="session-metrics">
    <header className={management.header}>
      <span className={management.icon} aria-hidden="true"><BarChart3 /></span>
      <div className={management.headerCopy}>
        <h2 id="session-metrics" className={management.title}>{t("sessionMetrics.title")}</h2>
        <p className={management.subtitle}>{t("sessionMetrics.subtitle")}</p>
      </div>
      {open && <button type="button" className={cn(management.iconButton, metrics.isValidating && management.spinning)}
        onClick={() => void metrics.reload()} aria-label={t("sessionMetrics.reload")} title={t("sessionMetrics.reload")}>
        <RefreshCw aria-hidden="true" />
      </button>}
    </header>
    <div className={management.actions}>
      <button type="button" className={management.button} aria-expanded={open} aria-controls="session-metrics-body" onClick={() => setOpen(value => !value)}>
        <ChevronDown aria-hidden="true" style={open ? { transform: "rotate(180deg)" } : undefined} /> {t(open ? "sessionMetrics.hide" : "sessionMetrics.show")}
      </button>
    </div>

    {open && <div id="session-metrics-body" className={styles.body}>
      {error && <p role="alert" className={cn(management.message, management.messageError)}>{error.message}</p>}
      {!data && !error && <p role="status" className={management.hint}>{t("sessionMetrics.loading")}</p>}
      {data && <>
        <div className={styles.grid}>
          <AttendanceCard attendance={data.attendance} />
          <RatingCard rating={data.rating} />
          <PracticesCard practices={data.activities.practices} />
          <QuizzesCard quizzes={data.activities.quizzes} />
          <ChatCard chat={data.chat} summary={data.insights?.chat_summary || null} />
          <NotesCard notes={data.notes} />
          <SofliaCard soflia={data.soflia} />
          <InsightsCard insights={data.insights} generating={metrics.generating} failure={metrics.failure} onGenerate={() => void metrics.generate()} />
        </div>
        <p className={management.hint}>{t("sessionMetrics.retention", { days: data.retention_days })}</p>
      </>}
    </div>}
  </section>;
}
