"use client";

import { useState } from "react";
import useSWR from "swr";
import { useTranslation } from "react-i18next";
import { liveFetch } from "../../client";
import { sessionLocalInstant, type SessionAdministration } from "../../session-administration.contract";

export const DEFAULT_TIME_ZONE = "America/Mexico_City";

export type PendingChange =
  | { action: "reassign"; expected_revision: number; instructor_id: string; before: string; after: string }
  | { action: "reschedule"; expected_revision: number; starts_at: string; time_zone: string; before: string; after: string };

export function formatSessionDate(value: string, timeZone: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone }).format(new Date(value));
}

/** Estado y acciones de la edición administrativa; toda escritura exige confirmación explícita. */
export function useSessionAdministration(endpoint: string, onSaved: () => Promise<unknown>) {
  const { t } = useTranslation("instructor");
  const [page, setPage] = useState(0);
  const { data, error, mutate, isValidating } = useSWR<SessionAdministration>(`${endpoint}/administration?page=${page}`, liveFetch);
  const [target, setTarget] = useState("");
  const [local, setLocal] = useState("");
  const [zone, setZone] = useState(DEFAULT_TIME_ZONE);
  const [pending, setPending] = useState<PendingChange | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [notice, setNotice] = useState("");

  function clearFeedback() { setFailure(""); setNotice(""); }

  async function reload() {
    setPending(null); clearFeedback();
    try { await Promise.all([mutate(), onSaved()]); }
    catch (cause) { setFailure(cause instanceof Error ? cause.message : t("sessionAdmin.failed")); }
  }

  function prepareReassign() {
    if (!data) return;
    const instructor = data.instructors.find(item => item.user_id === target);
    if (!instructor) return;
    clearFeedback();
    setPending({ action: "reassign", expected_revision: data.revision, instructor_id: target,
      before: data.session_instructor_name, after: instructor.name });
  }

  function prepareReschedule() {
    if (!data) return;
    clearFeedback();
    try {
      const instant = sessionLocalInstant(local, zone);
      if (Date.parse(instant) <= Date.now()) throw new Error("past");
      setPending({ action: "reschedule", expected_revision: data.revision, starts_at: instant, time_zone: zone,
        before: formatSessionDate(data.starts_at, zone), after: formatSessionDate(instant, zone) });
    } catch { setFailure(t("sessionAdmin.invalidDate")); }
  }

  async function confirm() {
    if (!pending || busy) return;
    setBusy(true); clearFeedback();
    const body = pending.action === "reassign"
      ? { action: pending.action, expected_revision: pending.expected_revision, instructor_id: pending.instructor_id }
      : { action: pending.action, expected_revision: pending.expected_revision, starts_at: pending.starts_at, time_zone: pending.time_zone };
    try {
      await liveFetch(`${endpoint}/administration`, body, "PATCH");
      setPending(null); setTarget(""); setLocal(""); setNotice(t("sessionAdmin.saved"));
      await Promise.all([mutate(), onSaved()]);
    } catch (cause) { setFailure(cause instanceof Error ? cause.message : t("sessionAdmin.failed")); }
    finally { setBusy(false); }
  }

  return {
    data, error, isValidating, page, busy, failure, notice, pending,
    target, local, zone, setTarget, setLocal, setZone,
    changePage(value: number) { setTarget(""); setPage(value); },
    cancelPending: () => setPending(null),
    reload, prepareReassign, prepareReschedule, confirm,
  };
}

export type SessionAdministrationState = ReturnType<typeof useSessionAdministration>;
