import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { logger } from "@/lib/utils/logger";
import type { LiveDatabase } from "../database.types";
import { requiredData } from "../errors";
import { videoRequest, videoSessionPath } from "../video-sdk.server";
import { recordingDb, RECORDING_FILE_COLUMNS, RECORDING_RUN_COLUMNS } from "./database";
import type { zoomRecordingFileSchema } from "./events.server";
import { verifyRecording } from "./storage.server";

type Original = z.infer<typeof zoomRecordingFileSchema>;
type Source = {
  session_id: string;
  session_key: string;
  start_time: string;
  recording_files: Original[];
};

// Solo recibe instancias vinculadas por ingestVideoRecording o loadVideoRecording.
export async function trashArchivedVideo(
  db: SupabaseClient<LiveDatabase>,
  runId: string,
  source: Source,
  signal: AbortSignal,
) {
  const since = z.string().datetime().safeParse(process.env.RECORDING_ZOOM_TRASH_FROM);
  const account = process.env.ZOOM_VIDEO_ACCOUNT_ID;
  if (!since.success || !account || !(Date.parse(source.start_time) >= Date.parse(since.data))) return;
  const store = recordingDb(db);
  let phase = "validar la instancia";
  try {
    signal.throwIfAborted();
    const readRun = async () => requiredData(await store.from("live_recording_runs")
      .select(RECORDING_RUN_COLUMNS).eq("id", runId).single());
    const run = await readRun();
    if (run.status !== "ready" || run.legal_hold) return;
    if (run.provider_uuid !== source.session_id || run.session_id !== source.session_key ||
        run.account_id !== `video:${account}` || run.host_id !== run.account_id ||
        !/^[A-Za-z0-9+_=/~-]+$/.test(run.provider_uuid)) throw new Error();
    const session = requiredData(await db.from("live_sessions")
      .select("organization_id,video_provider").eq("id", run.session_id).single());
    if (session.video_provider !== "zoom-video" || !session.organization_id) return;

    const files = requiredData(await store.from("live_recording_files")
      .select(RECORDING_FILE_COLUMNS).eq("run_id", runId).limit(101));
    if (!files.length || files.length > 100 || files.some(f => f.status !== "stored")) throw new Error();
    for (const file of files) {
      phase = "comparar el archivo con Zoom";
      const matches = source.recording_files.filter(f => f.id === file.provider_file_id);
      if (!matches.length) continue; // Ya no figura en el inventario del proveedor.
      const [original] = matches;
      const prefix = `${session.organization_id}/${run.session_id}/${runId}/${file.id}/`;
      const key = file.object_key;
      if (matches.length !== 1 || original.file_type !== "MP4" || original.status !== "completed" ||
          !/^[A-Za-z0-9_+-]+$/.test(original.id) || original.recording_type !== file.layout ||
          original.file_size <= 0 || original.file_size !== file.expected_bytes ||
          file.actual_bytes !== file.expected_bytes || !(file.duration_seconds && file.duration_seconds > 0) ||
          Date.parse(original.recording_start) !== Date.parse(file.starts_at) ||
          Date.parse(original.recording_end) !== Date.parse(file.ends_at) ||
          !key?.startsWith(prefix) || !/^[a-f0-9-]{36}\.mp4$/i.test(key.slice(prefix.length)) ||
          !file.sha256 || !/^[a-f0-9]{64}$/.test(file.sha256)) throw new Error();

      phase = "verificar el contenido en Supabase";
      await verifyRecording(key, file.actual_bytes, file.sha256, signal);
      // Durante una descarga larga puede cambiar la retención o la edición.
      phase = "revalidar la copia y la retención";
      const current = requiredData(await store.from("live_recording_files")
        .select(RECORDING_FILE_COLUMNS).eq("id", file.id).eq("run_id", runId).single());
      const latest = await readRun();
      if (latest.status !== "ready" || latest.legal_hold || latest.updated_at !== run.updated_at ||
          latest.provider_uuid !== run.provider_uuid || latest.account_id !== run.account_id ||
          latest.session_id !== run.session_id || current.status !== "stored" ||
          current.object_key !== key || current.sha256 !== file.sha256 ||
          current.actual_bytes !== file.actual_bytes || current.provider_file_id !== original.id) return;
      signal.throwIfAborted();
      phase = "enviar el original a la papelera de Zoom";
      const sessionPath = videoSessionPath(run.provider_uuid, true);
      await videoRequest(`/videosdk/sessions/${sessionPath}/recordings/${encodeURIComponent(original.id)}?action=trash`, "DELETE");
      logger.info("Grabación verificada y enviada a la papelera de Zoom", { runId, fileId: file.id });
    }
  } catch {
    // La reconciliación vuelve a ofrecer solo los originales que siguen en Zoom.
    logger.warn("Retirada de Zoom pendiente. El archivo privado conserva su estado.", { runId, phase });
  }
}
