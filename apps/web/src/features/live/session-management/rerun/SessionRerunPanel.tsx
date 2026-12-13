"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarPlus, CheckCircle2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/shared/utils/cn";
import { liveDate } from "../../client";
import type { CalendarChoice } from "../../in-live/new-session/CalendarDeliveryPicker";
import { RerunForm } from "./RerunForm";
import { useSessionRerun, type ScheduledEdition } from "./useSessionRerun";
import styles from "../SessionManagement.module.css";

function ScheduledEditions({ editions, sessionHref }: { editions: ScheduledEdition[]; sessionHref: (id: string) => string }) {
  const { t } = useTranslation("instructor");
  return <div className={styles.block} role="status">
    <p className={styles.sectionLabel}>{t("sessionRerun.scheduledTitle", "Ediciones programadas")}</p>
    <ol className={styles.timeline}>
      {editions.map(({ startsAt, result }) => <li key={result.session.id} className={styles.timelineItem}>
        <Link className={styles.change} href={sessionHref(result.session.id)}>
          <CheckCircle2 aria-hidden="true" /> {liveDate(startsAt)} <ArrowUpRight aria-hidden="true" />
        </Link>
        {result.audience === "copied" && result.dropped > 0 && <span className={styles.timelineMeta}>
          {t("sessionRerun.dropped", { count: result.dropped, defaultValue: `${result.dropped} participantes ya no están disponibles y no se copiaron.` })}
        </span>}
        {result.audience === "failed" && <span className={styles.timelineMeta}>
          {t("sessionRerun.audienceFailed", "No se copiaron los participantes. Configúralos en la nueva edición.")}
        </span>}
        {result.deliveryError && <span className={styles.timelineMeta}>{result.deliveryError}</span>}
      </li>)}
    </ol>
  </div>;
}

/** Vuelve a dar esta sesión en otras fechas: mismo curso, contenido, duración y participantes. */
export function SessionRerunPanel({ endpoint, orgSlug, sessionHref }: {
  endpoint: string; orgSlug: string; sessionHref: (id: string) => string;
}) {
  const { t } = useTranslation("instructor");
  const rerun = useSessionRerun(endpoint);
  const [calendar, setCalendar] = useState<CalendarChoice | undefined>();
  const options = rerun.options.data;

  return <section className={styles.panel} aria-labelledby="session-rerun-title">
    <header className={styles.header}>
      <span className={styles.icon} aria-hidden="true"><CalendarPlus /></span>
      <div className={styles.headerCopy}>
        <h2 id="session-rerun-title" className={styles.title}>{t("sessionRerun.title", "Programar nueva edición")}</h2>
        <p className={styles.subtitle}>{t("sessionRerun.subtitle", "Vuelve a dar esta sesión en otras fechas sin capturar de nuevo su configuración.")}</p>
      </div>
    </header>

    {rerun.options.error && <div role="alert" className={cn(styles.message, styles.messageError)}>
      {rerun.options.error.message}{" "}
      <button type="button" className={styles.button} onClick={() => void rerun.options.mutate()}>{t("sessionAudience.retry", "Reintentar")}</button>
    </div>}
    {!options && !rerun.options.error && <p role="status" className={styles.hint}>{t("sessionRerun.loading", "Consultando la configuración de la sesión…")}</p>}

    {options?.kind === "hybrid" && <div className={cn(styles.message, styles.messageInfo)}>
      <p>{t("sessionRerun.hybrid", "Esta sesión pertenece a un taller híbrido. Las nuevas ediciones se programan desde su plantilla aprobada para conservar la preparación de Architect.")}</p>
      <Link className={cn(styles.button, styles.buttonPrimary)} href={options.href}>
        {t("sessionRerun.openTemplate", "Programar desde la plantilla")} <ArrowUpRight aria-hidden="true" />
      </Link>
    </div>}
    {options?.kind === "standard" && !options.canRerun && <p className={cn(styles.message, styles.messageInfo)}>
      {t("sessionRerun.authorOnly", "Solo el autor del curso puede programar nuevas ediciones de esta sesión.")}
    </p>}
    {options?.kind === "standard" && options.canRerun &&
      <RerunForm orgSlug={orgSlug} rerun={rerun} options={options} calendar={calendar} onCalendarChange={setCalendar} />}

    {rerun.scheduled.length > 0 && <ScheduledEditions editions={rerun.scheduled} sessionHref={sessionHref} />}
  </section>;
}
