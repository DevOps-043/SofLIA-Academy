"use client";

import { useRef, useState, type FormEvent } from "react";
import useSWR from "swr";
import { useTranslation } from "react-i18next";
import { liveFetch } from "../../client";
import {
  RERUN_MAX_DATES,
  rerunOptionsSchema,
  rerunResultSchema,
  type RerunAudience,
  type RerunOptions,
  type RerunRequest,
  type RerunResult,
} from "../../session-rerun.contract";

export interface RerunDate { key: string; value: string }
export interface ScheduledEdition { startsAt: string; result: RerunResult }

const newDate = (): RerunDate => ({ key: crypto.randomUUID(), value: "" });

/**
 * Acceso propuesto: el de la sesión si era personalizado; si no, el del curso, salvo que nadie
 * lo tenga asignado (caso típico de Architect), en cuyo caso se propone toda la organización.
 */
export function defaultAudience(options: RerunOptions): RerunAudience {
  if (options.audience && options.audience.mode !== "course") return "copy";
  return options.totals?.course === 0 ? "organization" : "course";
}

/**
 * Programa nuevas ediciones de una sesión, una solicitud por fecha y en orden. Cada fecha
 * conserva su request_id entre reintentos y las ya programadas no se vuelven a enviar.
 */
export function useSessionRerun(endpoint: string) {
  const { t } = useTranslation("instructor");
  const url = `${endpoint}/rerun`;
  const options = useSWR<RerunOptions>(url, async (key: string) => {
    const parsed = rerunOptionsSchema.safeParse(await liveFetch<unknown>(key));
    if (!parsed.success) throw new Error(t("sessionRerun.incompatible", "Academy devolvió opciones de programación incompatibles."));
    return parsed.data;
  });
  const [title, setTitle] = useState<string>();
  const [dates, setDates] = useState<RerunDate[]>(() => [newDate()]);
  const [audienceChoice, setAudience] = useState<RerunAudience>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [scheduled, setScheduled] = useState<ScheduledEdition[]>([]);
  const requests = useRef(new Map<string, string>());
  const done = useRef(new Set<string>());

  const source = options.data?.canRerun ? options.data.source : undefined;
  const effectiveTitle = title ?? source?.title ?? "";
  const audience = audienceChoice ?? (options.data ? defaultAudience(options.data) : "copy");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !source) return;
    const calendar = String(new FormData(event.currentTarget).get("calendar") || "") || undefined;
    const instants = [...new Set(dates.map(date => date.value).filter(Boolean))].map(value => new Date(value));
    if (!instants.length || instants.some(date => !Number.isFinite(date.getTime()) || date.getTime() <= Date.now())) {
      setFailure(t("sessionRerun.futureDates", "Elige fechas y horas futuras para las nuevas ediciones."));
      return;
    }
    setBusy(true); setFailure("");
    let completed = 0;
    try {
      for (const instant of instants) {
        const body: Omit<RerunRequest, "request_id"> = {
          starts_at: instant.toISOString(), audience,
          ...(options.data?.titleEditable && effectiveTitle.trim() !== source.title ? { title: effectiveTitle.trim() } : {}),
        };
        const key = JSON.stringify({ ...body, calendar });
        if (!done.current.has(key)) {
          const requestId = requests.current.get(key) ?? crypto.randomUUID();
          requests.current.set(key, requestId);
          const result = rerunResultSchema.parse(await liveFetch<unknown>(url, { ...body, request_id: requestId, calendar }));
          done.current.add(key);
          setScheduled(previous => [...previous, { startsAt: body.starts_at, result }]);
        }
        completed++;
      }
      requests.current.clear();
      done.current.clear();
      setDates([newDate()]);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : t("sessionRerun.failed", "No se pudo programar la nueva edición.");
      setFailure(completed
        ? `${t("sessionRerun.partial", { count: completed, defaultValue: `${completed} fechas ya quedaron programadas.` })} ${message}`
        : message);
    } finally {
      if (completed) void options.mutate();
      setBusy(false);
    }
  }

  return {
    options, source, busy, failure, scheduled, dates, audience, setAudience,
    title: effectiveTitle, setTitle,
    canAddDate: dates.length < RERUN_MAX_DATES,
    addDate: () => setDates(previous => previous.length < RERUN_MAX_DATES ? [...previous, newDate()] : previous),
    removeDate: (key: string) => setDates(previous => previous.length > 1 ? previous.filter(date => date.key !== key) : previous),
    changeDate: (key: string, value: string) => setDates(previous => previous.map(date => date.key === key ? { ...date, value } : date)),
    submit,
  };
}

export type SessionRerunState = ReturnType<typeof useSessionRerun>;
