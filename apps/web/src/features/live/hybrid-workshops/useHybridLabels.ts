"use client";

import { useTranslation } from "react-i18next";
import type { LessonActivity, PublicationLesson, PublicationStatus } from "./types";

type EditionStatus = "scheduled" | "live" | "ended" | "cancelled";

const PUBLICATION_STATUS: Record<PublicationStatus, string> = { RECEIVED: "Recibido", APPROVED: "Aprobado", REJECTED: "Rechazado" };
const EDITION_STATUS: Record<EditionStatus, string> = { scheduled: "Programada", live: "En vivo", ended: "Finalizada", cancelled: "Cancelada" };
const ACTIVITY: Record<LessonActivity["type"], string> = { reading: "Lectura", exercise: "Ejercicio", quiz: "Evaluación", ai_chat: "Diálogo con SofLIA" };
const VIDEO: Record<PublicationLesson["video"]["provider"], string> = { file: "Archivo privado", youtube: "YouTube", vimeo: "Vimeo" };
const LEVEL: Record<string, string> = { beginner: "Inicial", intermediate: "Intermedio", advanced: "Avanzado" };

/**
 * Textos compartidos de la vista. Cada clave lleva su texto en español por defecto: la vista
 * también se usa sin instancia de i18n (pruebas), donde t() devuelve ese valor.
 */
export function useHybridLabels() {
  const { t } = useTranslation("instructor");
  return {
    t,
    status: (status: PublicationStatus) => t(`hybridWorkspace.status.${status}`, PUBLICATION_STATUS[status]),
    edition: (status: EditionStatus) => t(`hybridScheduling.status.${status}`, EDITION_STATUS[status]),
    activity: (type: LessonActivity["type"]) => t(`hybridWorkspace.activity.${type}`, ACTIVITY[type]),
    video: (provider: PublicationLesson["video"]["provider"]) => t(`hybridWorkspace.video.${provider}`, VIDEO[provider]),
    level: (level: string) => t(`hybridWorkspace.level.${level}`, LEVEL[level] ?? level),
    minutes: (count: number) => t("hybridWorkspace.minutes", { count, defaultValue: `${count} min` }),
    revision: (count: number) => t("hybridWorkspace.revision", { count, defaultValue: `Revisión ${count}` }),
    /** 90 → "1 h 30 min"; menos de una hora se muestra en minutos. */
    duration(total: number) {
      const hours = Math.floor(total / 60);
      const minutes = total % 60;
      if (!hours) return t("hybridWorkspace.minutes", { count: total, defaultValue: `${total} min` });
      return minutes
        ? t("hybridWorkspace.hoursMinutes", { hours, minutes, defaultValue: `${hours} h ${minutes} min` })
        : t("hybridWorkspace.hours", { hours, defaultValue: `${hours} h` });
    },
  };
}
