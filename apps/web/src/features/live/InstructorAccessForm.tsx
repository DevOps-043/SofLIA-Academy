"use client";

import { useState, type FormEvent } from "react";
import { liveFetch } from "./client";
import styles from "./Live.module.css";

export function InstructorAccessForm({ orgSlug }: { orgSlug: string }) {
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
      setNotice(`Acceso de instructor habilitado para ${pendingEmail}.`);
      setEmail("");
      setPendingEmail("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "No se pudo habilitar el acceso de instructor.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form aria-labelledby="live-instructor-access" className={`${styles.panel} ${styles.form}`} onSubmit={submit}>
      <h2 id="live-instructor-access" className={styles.sectionTitle}>Acceso de instructor</h2>
      <p className={styles.muted}>Habilita In Live para un miembro activo de SofLIA Academy en esta organización. Los cursos se asignan por separado.</p>
      <label>
        Correo del miembro
        <input
          className={styles.input}
          type="email"
          maxLength={254}
          required
          readOnly={Boolean(pendingEmail)}
          value={email}
          onChange={event => { setEmail(event.target.value); setNotice(""); }}
        />
      </label>
      {pendingEmail && <p role="status">Confirma el acceso de instructor para {pendingEmail}.</p>}
      {notice && <p role="status" className={styles.notice}>{notice}</p>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <div className={styles.actions}>
        <button type="submit" className={styles.button} disabled={busy}>
          {busy ? "Habilitando…" : pendingEmail ? "Confirmar acceso de instructor" : "Habilitar instructor"}
        </button>
        {pendingEmail && <button type="button" className={styles.secondary} disabled={busy}
          onClick={() => { setPendingEmail(""); setError(""); }}>Volver</button>}
      </div>
    </form>
  );
}
