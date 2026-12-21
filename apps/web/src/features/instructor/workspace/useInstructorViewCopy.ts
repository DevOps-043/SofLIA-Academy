"use client";

import { useTranslation } from "react-i18next";
import { BarChart3, BookOpen, MessageSquare, Star, type LucideIcon } from "lucide-react";

/** Herramientas que se abren por curso desde el panel del instructor. */
export type CourseToolView = "courses" | "statistics" | "messages" | "reviews";

export interface CourseToolCopy {
  icon: LucideIcon;
  eyebrow: string;
  title: string;
  description: string;
  /** Píldora sobre la portada del curso. */
  toolLabel: string;
  /** Acción al pie de cada tarjeta de curso. */
  ctaLabel: string;
}

export function useInstructorViewCopy(): Record<CourseToolView, CourseToolCopy> {
  const { t } = useTranslation("instructor");
  return {
    courses: {
      icon: BookOpen,
      eyebrow: t("workspace.views.courses.eyebrow", "Contenido de tus cursos"),
      title: t("workspace.views.courses.title", "Mis cursos"),
      description: t("workspace.views.courses.description", "Abre un curso para editar su contenido o gestionar su taller híbrido. En Alumnos y progreso puedes consultar las inscripciones y la asistencia."),
      toolLabel: t("workspace.views.courses.tool", "Contenido"),
      ctaLabel: t("workspace.views.courses.cta", "Gestionar curso"),
    },
    statistics: {
      icon: BarChart3,
      eyebrow: t("workspace.views.statistics.eyebrow", "Desempeño del grupo"),
      title: t("workspace.views.statistics.title", "Estadísticas"),
      description: t("workspace.views.statistics.description", "Consulta el avance, las actividades y la asistencia de los alumnos de cada curso."),
      toolLabel: t("workspace.views.statistics.tool", "Estadísticas"),
      ctaLabel: t("workspace.views.statistics.cta", "Ver avance"),
    },
    messages: {
      icon: MessageSquare,
      eyebrow: t("workspace.views.messages.eyebrow", "Comunicación"),
      title: t("workspace.views.messages.title", "Mensajes"),
      description: t("workspace.views.messages.description", "Envía avisos, mensajes y retroalimentación individual a los alumnos de tus cursos."),
      toolLabel: t("workspace.views.messages.tool", "Mensajes"),
      ctaLabel: t("workspace.views.messages.cta", "Escribir mensaje"),
    },
    reviews: {
      icon: Star,
      eyebrow: t("workspace.views.reviews.eyebrow", "Opinión de tus alumnos"),
      title: t("workspace.views.reviews.title", "Reseñas"),
      description: t("workspace.views.reviews.description", "Consulta las valoraciones y comentarios publicados en tus cursos."),
      toolLabel: t("workspace.views.reviews.tool", "Reseñas"),
      ctaLabel: t("workspace.views.reviews.cta", "Ver reseñas"),
    },
  };
}
