"use client";

import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, ArrowLeft, CheckCircle2, Mail, ShieldCheck, UserPlus } from "lucide-react";
import { cn } from "@/shared/utils/cn";
import { liveFetch } from "./client";
import styles from "./in-live/InLive.module.css";

/** Habilita In Live a un miembro de la organización. Requiere confirmar el correo antes de enviar. */
export function InstructorAccessForm({ orgSlug }: { orgSlug: string }) {
  const { t } = useTranslation("instructor");
  const [email, setEmail] = useState("");
  const [pendingEmail, setPendingEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setNotice("");
    if (!pendingEmail) {
      setPendingEmail(email.trim());
      return;
    }

    setBusy(true);
    try {
      await liveFetch(`/api/${encodeURIComponent(orgSlug)}/live/instructors`, { email: pendingEmail });
      setNotice(t("inLive.access.enabled", { email: pendingEmail, defaultValue: "Acceso de instructor habilitado para {{email}}." }));
      setEmail("");
      setPendingEmail("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t("inLive.access.failed", "No se pudo habilitar el acceso de instructor."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.accessLayout}>
      <form aria-labelledby="live-instructor-access" className={styles.accessCard} onSubmit={submit}>
        <div className={styles.accessHeader}>
          <span className={styles.sectionNavIcon} aria-hidden="true"><UserPlus /></span>
          <div>
            <h2 id="live-instructor-access" className={styles.accessTitle}>{t("inLive.access.title", "Acceso de instructor")}</h2>
            <p className={styles.accessText}>
              {t("inLive.access.description", "Habilita In Live para un miembro activo de SofLIA Academy en esta organización. Los cursos se asignan por separado.")}
            </p>
          </div>
        </div>

        <label className={styles.field}>
          {t("inLive.access.email", "Correo del miembro")}
          <span className={styles.inputWrap}>
            <Mail aria-hidden="true" />
            <input
              type="email" maxLength={254} required readOnly={Boolean(pendingEmail)} value={email}
              placeholder={t("inLive.access.placeholder", "nombre@empresa.com")}
              onChange={(event) => { setEmail(event.target.value); setNotice(""); }}
            />
          </span>
        </label>

        {pendingEmail && (
          <p role="status" className={styles.message}>
            <ShieldCheck aria-hidden="true" />
            {t("inLive.access.confirm", { email: pendingEmail, defaultValue: "Confirma el acceso de instructor para {{email}}." })}
          </p>
        )}
        {notice && <p role="status" className={cn(styles.message, styles.messageSuccess)}><CheckCircle2 aria-hidden="true" /> {notice}</p>}
        {error && <p role="alert" className={cn(styles.message, styles.messageError)}><AlertCircle aria-hidden="true" /> {error}</p>}

        <div className={styles.formActions}>
          <button type="submit" className={styles.primaryAction} disabled={busy}>
            <UserPlus aria-hidden="true" />
            {busy
              ? t("inLive.access.enabling", "Habilitando…")
              : pendingEmail ? t("inLive.access.confirmAction", "Confirmar acceso de instructor") : t("inLive.access.enable", "Habilitar instructor")}
          </button>
          {pendingEmail && (
            <button type="button" className={styles.ghostAction} disabled={busy} onClick={() => { setPendingEmail(""); setError(""); }}>
              <ArrowLeft aria-hidden="true" /> {t("inLive.access.back", "Volver")}
            </button>
          )}
        </div>
      </form>

      <aside className={styles.accessCard} aria-labelledby="live-instructor-steps">
        <h3 id="live-instructor-steps" className={styles.accessTitle}>{t("inLive.access.howTitle", "Cómo funciona")}</h3>
        <ol className={styles.steps}>
          <li><span><strong>{t("inLive.access.step1Title", "Habilita el acceso")}</strong>{t("inLive.access.step1", "La persona debe ser miembro activo de la organización con su correo confirmado.")}</span></li>
          <li><span><strong>{t("inLive.access.step2Title", "Asigna sus cursos")}</strong>{t("inLive.access.step2", "Solo podrá programar sesiones de los cursos de su autoría.")}</span></li>
          <li><span><strong>{t("inLive.access.step3Title", "Programa y transmite")}</strong>{t("inLive.access.step3", "Desde In Live crea reuniones o webinars que se abren en Soflia Hub.")}</span></li>
        </ol>
      </aside>
    </div>
  );
}
