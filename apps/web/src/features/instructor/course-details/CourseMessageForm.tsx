"use client";

import { useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, Bell, CheckCircle2, MessageCircle, MessageSquareText, Send, UserRound } from "lucide-react";
import { cn } from "@/shared/utils/cn";
import { PremiumSelect } from "@/shared/components/premium-form-controls";
import { liveFetch } from "@/features/live/client";
import { useInLiveControlPalette } from "@/features/live/in-live/InLiveSurface";
import { learnerName, type CourseLearner } from "./types";
import styles from "../workspace/Workspace.module.css";

type MessageKind = "notification" | "message" | "feedback";
const ALL_LEARNERS = "";

/** Envía avisos, mensajes o retroalimentación individual. Reintenta con el mismo requestId (idempotente). */
export function CourseMessageForm({ endpoint, learners }: { endpoint: string; learners: CourseLearner[] }) {
  const { t } = useTranslation("instructor");
  const palette = useInLiveControlPalette();
  const request = useRef<{ key: string; id: string }>();
  const [kind, setKind] = useState<MessageKind>("notification");
  const [learnerId, setLearnerId] = useState(ALL_LEARNERS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const kinds = [
    { id: "notification" as const, icon: Bell, label: t("workspace.messages.notification", "Notificación") },
    { id: "message" as const, icon: MessageCircle, label: t("workspace.messages.message", "Mensaje") },
    { id: "feedback" as const, icon: UserRound, label: t("workspace.messages.feedback", "Retroalimentación individual") },
  ];
  const recipients = [
    ...(kind === "feedback" ? [] : [{ value: ALL_LEARNERS, label: t("workspace.messages.everyone", "Todos los alumnos activos") }]),
    ...learners.map((learner) => ({ value: learner.user_id, label: learnerName(learner) })),
  ];

  function changeKind(next: MessageKind) {
    setKind(next);
    if (next === "feedback" && learnerId === ALL_LEARNERS) setLearnerId(learners[0]?.user_id ?? ALL_LEARNERS);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    if (kind === "feedback" && !learnerId) {
      setError(t("workspace.messages.pickLearner", "Selecciona un alumno para enviar retroalimentación."));
      return;
    }
    const body = { kind, title: values.get("title"), message: values.get("message"), learnerId: learnerId || undefined };
    const key = JSON.stringify(body);
    if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const result = await liveFetch<{ recipients: number }>(`${endpoint}/messages`, { requestId: request.current.id, ...body });
      setNotice(t("workspace.messages.sent", { count: result.recipients, defaultValue: "Enviado a {{count}} alumnos." }));
      request.current = undefined;
      form.reset();
      setKind("notification");
      setLearnerId(ALL_LEARNERS);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t("workspace.messages.failed", "No se pudo enviar el mensaje."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={styles.card} onSubmit={submit} aria-labelledby="course-message-title">
      <div className={styles.cardHeader}>
        <span className={styles.cardIcon} aria-hidden="true"><MessageSquareText /></span>
        <div>
          <h2 id="course-message-title" className={styles.cardTitle}>{t("workspace.messages.title", "Nuevo envío")}</h2>
          <p className={styles.cardText}>{t("workspace.messages.hint", "Tus alumnos lo reciben como notificación dentro de SofLIA.")}</p>
        </div>
      </div>

      <div className={styles.field}>
        {t("workspace.messages.kind", "Tipo de envío")}
        <div className={styles.segmented} role="group" aria-label={t("workspace.messages.kind", "Tipo de envío")}>
          {kinds.map(({ id, icon: Icon, label }) => (
            <button key={id} type="button" className={styles.segment} aria-pressed={kind === id} disabled={busy} onClick={() => changeKind(id)}>
              <Icon aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.field}>
        {t("workspace.messages.recipient", "Destinatario")}
        <PremiumSelect
          ariaLabel={t("workspace.messages.recipient", "Destinatario")} value={learnerId} onChange={setLearnerId}
          options={recipients} palette={palette} icon={UserRound} disabled={busy}
          placeholder={t("workspace.messages.pickLearnerShort", "Selecciona un alumno")}
        />
      </div>

      <label className={styles.field}>
        {t("workspace.messages.subject", "Asunto")}
        <input name="title" className={styles.input} maxLength={160} required />
      </label>
      <label className={styles.field}>
        {t("workspace.messages.body", "Mensaje")}
        <textarea name="message" className={styles.input} maxLength={4000} rows={5} required />
      </label>

      <div className={styles.actions}>
        <button type="submit" className={styles.primary} disabled={busy}>
          <Send aria-hidden="true" /> {busy ? t("workspace.messages.sending", "Enviando…") : t("workspace.messages.send", "Enviar en SofLIA")}
        </button>
      </div>
      {notice && <p role="status" className={cn(styles.message, styles.messageSuccess)}><CheckCircle2 aria-hidden="true" /> {notice}</p>}
      {error && <p role="alert" className={cn(styles.message, styles.messageError)}><AlertCircle aria-hidden="true" /> {error}</p>}
    </form>
  );
}
