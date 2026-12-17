"use client";

import Link from "next/link";
import { ArrowUpRight, CalendarDays, FileText, Radio } from "lucide-react";
import { cn } from "@/shared/utils/cn";
import { liveDate } from "../client";
import type { CourseSchedulingGuide } from "../scheduling-guide.contract";
import { ScheduleTemplate } from "./ScheduleTemplate";
import type { DeliverySession, SessionPreparation } from "./types";
import { useHybridLabels } from "./useHybridLabels";
import styles from "./HybridWorkshops.module.css";

type HybridGuide = Extract<CourseSchedulingGuide, { kind: "hybrid" }>;
type Edition = HybridGuide["sessions"][number];
type PreparationDocument = NonNullable<SessionPreparation["template"]["preparation"]["documents"]>[number];

function DocumentCard({ document }: { document: PreparationDocument }) {
  const { t } = useHybridLabels();
  const groups = [
    { key: "participant", title: t("hybridWorkspace.forParticipants", "Para participantes"), sections: document.participant_sections },
    { key: "facilitator", title: t("hybridWorkspace.forFacilitator", "Para quien facilita"), sections: document.facilitator_sections },
  ].filter(group => group.sections.length);
  return <details className={styles.disclosure}>
    <summary>
      <FileText aria-hidden="true" width={15} height={15} />
      <span className={styles.lessonTitle}>{document.title}</span>
      <span className={styles.summaryMeta}>
        {!document.applicable && <span className={styles.pill}>{t("hybridWorkspace.notApplicable", "No aplica")}</span>}
        {document.participant_sections.length > 0 && <span className={styles.kindLive}>{t("hybridWorkspace.participantVisible", "Visible para participantes")}</span>}
      </span>
    </summary>
    <div className={styles.disclosureBody}>
      {document.reason && <p className={styles.muted}>{document.reason}</p>}
      {groups.map(group => <div key={group.key} className={styles.documentSection}>
        <p className={styles.label}>{group.title}</p>
        {group.sections.map((section, index) => document.kind === "facilitator_guide" ? (
          <details key={index} className={styles.guideSection} open={index === 0}>
            <summary>{section.heading}</summary>
            <p className={styles.documentText}>{section.body}</p>
          </details>
        ) : (
          <div key={index} className={styles.documentSection}>
            <h4>{section.heading}</h4>
            <p className={styles.documentText}>{section.body}</p>
          </div>
        ))}
      </div>)}
    </div>
  </details>;
}

function EditionList({ editions, orgSlug }: { editions: Edition[]; orgSlug: string }) {
  const { t, edition: editionStatus } = useHybridLabels();
  return <div className={styles.documentSection}>
    <p className={styles.label}>{t("hybridWorkspace.editions", "Ediciones programadas")}</p>
    <ul className={styles.editions} aria-label={t("hybridWorkspace.editionsLabel", "Ediciones del taller")}>
      {editions.map(edition => <li key={edition.id} className={styles.edition}>
        <span className={styles.editionMain}>
          {edition.canManage
            ? <Link className={styles.link} href={`/${orgSlug}/instructor/in-live/${edition.id}`}>{edition.title}</Link>
            : <span>{edition.title}</span>}
          <span className={styles.muted}><CalendarDays aria-hidden="true" width={12} height={12} /> {liveDate(edition.startsAt)}</span>
        </span>
        <span className={styles.status} data-status={edition.status}>{editionStatus(edition.status)}</span>
      </li>)}
    </ul>
  </div>;
}

interface SessionTemplateProps {
  orgSlug: string;
  preparation: SessionPreparation;
  session?: DeliverySession;
  editions: Edition[];
  schedule?: { endpoint: string; key: string; reservation?: HybridGuide["templates"][number]["reservation"]; completed: () => Promise<unknown> };
}

/** Plantilla aprobada de una sesión en vivo: agenda, documentos, ediciones y programación. */
export function SessionTemplate({ orgSlug, preparation: { session_id, template }, session, editions, schedule }: SessionTemplateProps) {
  const { t, duration } = useHybridLabels();
  const { blocks, documents = [], minutes } = template.preparation;
  const priority = ["quick_guide", "session_plan", "facilitator_guide", "presentation"];
  const essentials = priority.flatMap(kind => documents.filter(doc => doc.applicable && doc.kind === kind));
  const supporting = documents.filter(doc => !essentials.includes(doc));
  const longest = Math.max(1, ...blocks.map(block => block.minutes));

  return <article id={`template-${session_id}`} className={styles.template}>
    <div className={styles.stepHeader}>
      <span className={styles.kindLive}><Radio aria-hidden="true" /> {t("hybridWorkspace.liveSession", "En vivo · Soflia Hub")}</span>
      <span className={styles.pill}>{duration(minutes)}</span>
    </div>
    <div>
      <p className={styles.label}>{t("hybridReview.titleSource", "Título de la plantilla aprobada en Architect")}</p>
      <h4 className={styles.templateTitle}>{session?.title}</h4>
    </div>

    {blocks.length > 0 && <div className={styles.documentSection}>
      <p className={styles.label}>{t("hybridWorkspace.agenda", "Agenda de la sesión")}</p>
      <ol className={styles.agenda}>
        {blocks.map(block => <li key={block.id} className={styles.block}>
          <span className={styles.blockRow}><span>{block.purpose}</span><span className={styles.pill}>{duration(block.minutes)}</span></span>
          <span className={styles.bar} aria-hidden="true"><span style={{ width: `${(block.minutes / longest) * 100}%` }} /></span>
        </li>)}
      </ol>
    </div>}

    {documents.length > 0 && <details className={styles.disclosure}>
      <summary>
        {t("hybridWorkspace.preparationDocuments", "Ver preparación y documentos")}
        <span className={styles.summaryMeta}>
          <span className={styles.pill}>{t("hybridWorkspace.documentsCount", { count: documents.length, defaultValue: `${documents.length} documentos` })}</span>
        </span>
      </summary>
      <div className={styles.disclosureBody}>
        {essentials.length > 0 && <>
          <h4>{t("hybridWorkspace.essential", "Imprescindibles para impartir")}</h4>
          <ol className={styles.preparationSteps}>
            <li>{t("hybridWorkspace.reviewAgenda", "Comprueba la agenda y los tiempos de cada bloque.")}</li>
            <li>{t("hybridWorkspace.reviewPractice", "Ensaya la actividad y define qué evidencia recogerás.")}</li>
            <li>{t("hybridWorkspace.reviewSlides", "Prueba la presentación y prepara una alternativa técnica.")}</li>
          </ol>
          {essentials.map(document => <DocumentCard key={document.id} document={document} />)}
        </>}
        {supporting.length > 0 && <details className={styles.disclosure}>
          <summary>{t("hybridWorkspace.support", "Documentos de apoyo")} ({supporting.length})</summary>
          <div className={styles.disclosureBody}>{supporting.map(document => <DocumentCard key={document.id} document={document} />)}</div>
        </details>}
      </div>
    </details>}

    {editions.length > 0 && <EditionList editions={editions} orgSlug={orgSlug} />}

    {schedule && session && <ScheduleTemplate key={schedule.key} endpoint={schedule.endpoint} reservation={schedule.reservation}
      templateId={session_id} templateTitle={session.title} minutes={minutes} completed={schedule.completed} />}

    {editions.some(edition => edition.canManage) && <Link className={cn(styles.link, styles.manageLink)} href={`/${orgSlug}/instructor/in-live`}>
      {t("hybridWorkspace.openInLive", "Gestionar participantes y horarios en In Live")} <ArrowUpRight aria-hidden="true" />
    </Link>}
  </article>;
}
