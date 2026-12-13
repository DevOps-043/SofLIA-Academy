"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import useSWR from "swr";
import { useTranslation } from "react-i18next";
import { liveFetch } from "../client";
import { courseSchedulingGuideSchema, type CourseSchedulingGuide } from "../scheduling-guide.contract";
import type { HybridReview, PublicationItem, ReviewDecision } from "./types";

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

/** Lista de publicaciones, revisión seleccionada, guía de programación y sus mutaciones. */
export function useHybridWorkshops(orgSlug: string) {
  const { t } = useTranslation("instructor");
  const org = encodeURIComponent(orgSlug);
  const base = `/api/${org}/business/hybrid-publications`;
  const list = useSWR<{ publications: PublicationItem[] }>(base, liveFetch, { shouldRetryOnError: false });
  const initial = useSearchParams()?.get("publication");
  const [selected, setSelected] = useState<string | undefined>(() => initial && UUID.test(initial) ? initial : undefined);
  const [decision, setDecision] = useState<ReviewDecision>();
  const [confirmActivation, setConfirmActivation] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const endpoint = selected ? `${base}/${selected}` : null;
  const detail = useSWR<HybridReview>(endpoint, liveFetch, { shouldRetryOnError: false });
  const review = detail.data;
  const guide = useSWR<CourseSchedulingGuide>(review?.courseId ? `/api/${org}/instructor/courses/${review.courseId}/scheduling` : null,
    async (url: string) => courseSchedulingGuideSchema.parse(await liveFetch(url)));
  const currentGuide = guide.data?.kind === "hybrid" && guide.data.courseId === review?.courseId ? guide.data : undefined;

  // Los enlaces de programación apuntan a #template-{id}; se desplaza al cargar la revisión.
  useEffect(() => {
    if (review) document.getElementById(window.location.hash.slice(1))?.scrollIntoView?.();
  }, [review]);

  const refreshAll = () => Promise.all([detail.mutate(), list.mutate(), guide.mutate()]);

  async function run(work: () => Promise<unknown>, fallback: string) {
    if (!endpoint || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      await work();
      await refreshAll();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : fallback);
    } finally { setSubmitting(false); }
  }

  function select(publicationId: string) {
    setSelected(publicationId);
    setDecision(undefined);
    setConfirmActivation(false);
    setError("");
  }

  const decide = () => run(async () => {
    if (!decision) return;
    await liveFetch(`${endpoint}/decision`, { decision });
    setDecision(undefined);
  }, t("hybridWorkspace.decisionFailed", "No se pudo registrar la decisión"));

  const activate = () => run(async () => {
    if (!confirmActivation) return;
    await liveFetch(`${endpoint}/activate`, { confirm: true });
    setConfirmActivation(false);
  }, t("hybridWorkspace.activationFailed", "No se pudo activar el taller"));

  return {
    list, detail, guide, review, currentGuide, selected, endpoint,
    decision, setDecision, confirmActivation, setConfirmActivation,
    submitting, error, select, decide, activate,
    refreshSchedule: () => Promise.all([detail.mutate(), guide.mutate()]),
  };
}

export type HybridWorkshopsState = ReturnType<typeof useHybridWorkshops>;
