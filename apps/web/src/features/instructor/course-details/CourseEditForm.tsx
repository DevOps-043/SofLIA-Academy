"use client";

import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, CheckCircle2, Save } from "lucide-react";
import { cn } from "@/shared/utils/cn";
import { liveFetch } from "@/features/live/client";
import styles from "../workspace/Workspace.module.css";

export type EditableKind = "course" | "module" | "lesson" | "material" | "activity";

interface CourseEditFormProps {
  endpoint: string;
  kind: EditableKind;
  id?: string;
  lessonId?: string;
  title: string;
  description: string | null;
  summary?: string | null;
  onSaved: () => void;
}

/** Edita título, descripción y (en lecciones) el resumen de un elemento del curso. */
export function CourseEditForm({ endpoint, kind, id, lessonId, title, description, summary, onSaved }: CourseEditFormProps) {
  const { t } = useTranslation("instructor");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      await liveFetch(endpoint, {
        kind, id, lessonId, title: values.get("title"), description: values.get("description"),
        ...(kind === "lesson" ? { summary: values.get("summary") } : {}),
      }, "PATCH");
      setSaved(true);
      onSaved();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t("workspace.detail.saveFailed", "No se pudo guardar el contenido."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <label className={styles.field}>
        {t("workspace.detail.titleLabel", "Título")}
        <input name="title" defaultValue={title} className={styles.input} maxLength={200} required />
      </label>
      <label className={styles.field}>
        {t("workspace.detail.description", "Descripción")}
        <textarea name="description" defaultValue={description ?? ""} className={styles.input} maxLength={8000} rows={3} />
      </label>
      {kind === "lesson" && (
        <label className={styles.field}>
          {t("workspace.detail.summary", "Resumen")}
          <textarea name="summary" defaultValue={summary ?? ""} className={styles.input} maxLength={100000} rows={6} />
        </label>
      )}
      <div className={styles.actions}>
        <button type="submit" className={styles.primary} disabled={busy}>
          <Save aria-hidden="true" /> {busy ? t("workspace.detail.saving", "Guardando…") : t("workspace.detail.save", "Guardar cambios")}
        </button>
      </div>
      {saved && <p role="status" className={cn(styles.message, styles.messageSuccess)}><CheckCircle2 aria-hidden="true" /> {t("workspace.detail.saved", "Cambios guardados.")}</p>}
      {error && <p role="alert" className={cn(styles.message, styles.messageError)}><AlertCircle aria-hidden="true" /> {error}</p>}
    </form>
  );
}
