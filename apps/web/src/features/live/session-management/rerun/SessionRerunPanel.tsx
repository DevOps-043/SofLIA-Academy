"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarPlus, CheckCircle2, History } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/shared/utils/cn";
import { liveDate } from "../../client";
import type { CalendarChoice } from "../../in-live/new-session/CalendarDeliveryPicker";
import type { RerunOptions } from "../../session-rerun.contract";
import { RerunForm } from "./RerunForm";
import { useSessionRerun, type ScheduledEdition } from "./useSessionRerun";
import styles from "../SessionManagement.module.css";

type Href = (id: string) => string;

/** Resultado de las fechas programadas en esta visita, con avisos sobre acceso y entregas. */
function ScheduledEditions({ editions, sessionHref }: { editions: ScheduledEdition[]; sessionHref: Href }) {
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
          {t("sessionRerun.audienceFailed", "No se guardaron los participantes. Configúralos en la nueva edición.")}
        </span>}
        {result.deliveryError && <span className={styles.timelineMeta}>{result.deliveryError}</span>}
      </li>)}
    </ol>
  </div>;
}

/** Reprogramaciones registradas a partir de esta sesión (de cualquier visita). */
function PreviousEditions({ editions, sessionHref }: { editions: RerunOptions["editions"]; sessionHref: Href }) {
  const { t } = useTranslation("instructor");
  return <div className={styles.block}>
    <p className={styles.sectionLabel}><History aria-hidden="true" width={11} height={11} /> {t("sessionRerun.history", "Ya se reprogramó")}</p>
    <ul className={styles.chips}>
      {editions.map(edition => <li key={edition.id}>
        <Link className={styles.chip} href={sessionHref(edition.id)}>
          <span>{liveDate(edition.starts_at)}</span> <ArrowUpRight aria-hidden="true" />
        </Link>
      </li>)}
    </ul>
  </div>;
}

/** Vuelve a dar esta sesión en otras fechas: el autor del curso o un administrador en su nombre. */
export function SessionRerunPanel({ endpoint, orgSlug, sessionHref }: { endpoint: string; orgSlug: string; sessionHref: Href }) {
  const { t } = useTranslation("instructor");
  const rerun = useSessionRerun(endpoint);
  const [calendar, setCalendar] = useState<CalendarChoice | undefined>();
  const options = rerun.options.data;
  const justScheduled = new Set(rerun.scheduled.map(item => item.result.session.id));
  const history = options?.editions.filter(edition => !justScheduled.has(edition.id)) ?? [];

  return <section className={styles.panel} aria-labelledby="session-rerun-title">
    <header className={styles.header}>
      <span className={styles.icon} aria-hidden="true"><CalendarPlus /></span>
      <div className={styles.headerCopy}>
        <h2 id="session-rerun-title" className={styles.title}>{t("sessionRerun.title", "Reprogramar en una nueva fecha")}</h2>
        <p className={styles.subtitle}>{t("sessionRerun.subtitle", "Vuelve a dar esta sesión en otras fechas. La sesión original se conserva como historial.")}</p>
      </div>
    </header>

    {rerun.options.error && <div role="alert" className={cn(styles.message, styles.messageError)}>
      {rerun.options.error.message}{" "}
      <button type="button" className={styles.button} onClick={() => void rerun.options.mutate()}>{t("sessionAudience.retry", "Reintentar")}</button>
    </div>}
    {!options && !rerun.options.error && <p role="status" className={styles.hint}>{t("sessionRerun.loading", "Consultando la configuración de la sesión…")}</p>}

    {history.length > 0 && <PreviousEditions editions={history} sessionHref={sessionHref} />}

    {options?.reason === "forbidden" && <p className={cn(styles.message, styles.messageInfo)}>
      {t("sessionRerun.forbidden", "Solo el autor del curso o un administrador de la organización pueden reprogramar esta sesión.")}
    </p>}
    {options?.reason === "template_unavailable" && <div className={cn(styles.message, styles.messageWarning)}>
      <p>{t("sessionRerun.templateUnavailable", "La plantilla de este taller ya no está en la revisión aprobada vigente o el curso no está activo. Revísalo en Talleres híbridos.")}</p>
      <Link className={styles.button} href={`/${orgSlug}/instructor/hybrid`}>
        {t("workspace.hybrid.title", "Talleres híbridos")} <ArrowUpRight aria-hidden="true" />
      </Link>
    </div>}
    {options?.canRerun && <RerunForm orgSlug={orgSlug} rerun={rerun} options={options} calendar={calendar} onCalendarChange={setCalendar} />}

    {rerun.scheduled.length > 0 && <ScheduledEditions editions={rerun.scheduled} sessionHref={sessionHref} />}
  </section>;
}
