"use client";
import { useState } from "react";
import useSWR from "swr";
import { fetchRecording } from "./client";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { cn } from "@/shared/utils/cn";
import { recordingResponseSchema, type RecordingResponse } from "./contract";
import styles from "../Live.module.css";
import { RecordingPlayer } from "./RecordingPlayer";
const labels: Record<string, string> = {
  recording: "Grabando",
  interrupted: "Grabación interrumpida",
  processing: "Procesando",
  importing: "Guardando en Soflia",
  ready: "Lista",
  failed: "Requiere reintento",
  missing: "Sin vídeo disponible",
  purging: "Retirando archivo",
  purged: "Archivo retirado",
};
export function RecordingPanel({
  orgSlug,
  sessionId,
  ended,
}: {
  orgSlug: string;
  sessionId: string;
  ended: boolean;
}) {
  const endpoint = `/api/${orgSlug}/live/${sessionId}/recordings`;
  const {user}=useAuth();
  const { data, error, mutate } = useSWR<RecordingResponse>(
    user?.id?[endpoint,user.id]:null,
    async ([url,id]:[string,string]) => recordingResponseSchema.parse(await fetchRecording(url,id)),
    { revalidateOnFocus: true },
  );
  const [busy, setBusy] = useState(false),
    [failure, setFailure] = useState(""),
    [playing, setPlaying] = useState<string | null>(null);
  const snapshot = !error&&data?.recording_snapshot?.user_id===user?.id?data?.recording_snapshot:undefined;
  async function act(operation: import("./contract").RecordingOperation) {
    if(!user)return;
    setBusy(true);
    setFailure("");
    try {
      await fetchRecording(endpoint,user.id, operation);
      await mutate();
    } catch (error) {
      setFailure(
        error instanceof Error
          ? error.message
          : "No se pudo actualizar la grabación.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className={cn(styles.panel, styles.recordings)}
      aria-label="Grabaciones de la sesión"
    >
      <h2 className={styles.sectionTitle}>Grabaciones</h2>
      <p className={styles.muted}>
        Las grabaciones se guardan de forma privada hasta que se publican.
      </p>
      {(error || failure) && (
        <p role="alert" className={styles.error}>
          {failure || error.message}
        </p>
      )}
      {!data && !error && <p role="status">Consultando grabaciones…</p>}
      {snapshot?.can_manage && !snapshot.replay_enabled && (
        <p role="status">La publicación está deshabilitada en tu organización. Puedes revisar los vídeos disponibles.</p>
      )}
      {snapshot?.can_manage && !ended && snapshot.runs.some(run => run.status === "ready") && (
        <p role="status">Para publicar el vídeo, primero finaliza la sesión en Academy.</p>
      )}
      {snapshot?.can_manage && (snapshot.requested || (!ended && snapshot.replay_enabled)) && (
        <div className={styles.recordingPublish}>
          <label className={styles.recordingOption}>
            <input
              type="checkbox"
              disabled={busy}
              checked={snapshot.requested}
              onChange={(event) =>
                void act({
                  type: "intent",
                  revision: snapshot.revision,
                  requested: event.target.checked,
                })
              }
            />
            Publicar automáticamente para los participantes de la sesión
          </label>
          <p className={cn(styles.muted, styles.recordingNote)}>
            La edición completa se publicará cuando esté validada. Si hay
            interrupciones o cobertura incierta, revisa el vídeo antes de
            publicarlo. Al desmarcar esta opción se retiran todas las ediciones publicadas.
          </p>
        </div>
      )}
      {snapshot && !snapshot.runs.length && (
        <p>
          {snapshot.can_manage
            ? snapshot.availability === "missing"
              ? "Zoom aún no ha confirmado el vídeo de esta sesión finalizada. El importador lo buscará de nuevo. Solicita revisión si sigue sin aparecer."
              : "El vídeo aparecerá aquí cuando Zoom confirme la grabación."
            : "El instructor aún no ha habilitado una repetición."}
        </p>
      )}
      {snapshot?.runs.map((run, index) => (
        <article key={run.id} className={styles.recordingRun}>
          <strong>
            Edición {snapshot.runs.length - index} · {labels[run.status]}
          </strong>
          <p className={styles.muted}>
            {Math.round(run.duration_seconds / 60)} min · {run.segments}{" "}
            segmentos · {run.dashboard ? "Compartida con la organización" : run.published ? "Publicada para participantes" : "Privada"}
            {run.coverage !== "complete" ? " · Cobertura por revisar" : ""}
          </p>
          <div className={styles.actions}>
            {run.status === "ready" && (
              <button
                className={styles.secondary}
                aria-expanded={playing === run.id}
                onClick={() => setPlaying(playing === run.id ? null : run.id)}
              >
                {playing === run.id ? "Cerrar reproductor" : "Ver grabación"}
              </button>
            )}
            {snapshot.can_manage && run.status === "ready" && (
              <PublicationActions run={run} busy={busy} enabled={ended && !!snapshot.replay_enabled} act={act} />
            )}
            {snapshot.can_manage &&
              ["failed", "missing"].includes(run.status) && (
                <button
                  disabled={busy}
                  className={styles.secondary}
                  onClick={() => void act({ type: "retry", run_id: run.id })}
                >
                  Reintentar archivo
                </button>
              )}
          </div>
          {playing === run.id && run.status === "ready" && (
            <RecordingPlayer key={snapshot.user_id+":"+run.id} endpoint={endpoint} runId={run.id} userId={snapshot.user_id} />
          )}
        </article>
      ))}
    </section>
  );
}

function PublicationActions({ run, busy, enabled, act }: {
  run: import("./contract").RecordingSnapshot["runs"][number];
  busy: boolean;
  enabled: boolean;
  act: (operation: import("./contract").RecordingOperation) => Promise<void>;
}) {
  function update(scope: "private" | "participants" | "dashboard") {
    const warning = run.coverage !== "complete" ? "La cobertura puede estar incompleta. Confirma que revisaste el vídeo. " : "";
    if (scope === "dashboard" && !window.confirm(warning +
      "¿Publicar esta edición en el dashboard de todos los miembros activos de la organización, incluso quienes no tienen el curso asignado?")) return;
    if (scope === "participants" && warning && !window.confirm(warning + "¿Publicar para participantes?")) return;
    void act({
      type: "publish", run_id: run.id, revision: run.publication_revision,
      publish: scope !== "private", reviewed: true,
      ...(scope === "dashboard" ? { dashboard: true as const } : {}),
    });
  }
  return <>
    {enabled && !run.dashboard && (
      <button disabled={busy} className={styles.button} onClick={() => update("dashboard")}>
        Publicar en el dashboard de la organización
      </button>
    )}
    {enabled && (!run.published || run.dashboard) && (
      <button disabled={busy} className={styles.secondary} onClick={() => update("participants")}>
        {run.dashboard ? "Limitar a participantes" : "Publicar solo para participantes"}
      </button>
    )}
    {run.published && (
      <button disabled={busy} className={styles.secondary} onClick={() => update("private")}>
        Retirar publicación
      </button>
    )}
  </>;
}
