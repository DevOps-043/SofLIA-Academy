// @vitest-environment node
import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { trashArchivedVideo } from "../recordings/zoom-trash.server";
import { verifyRecording } from "../recordings/storage.server";
import { logger } from "@/lib/utils/logger";

vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn() } }));
const date = "2026-12-15T12:00:00Z";
const hash = createHash("sha256").update("abc").digest("hex");
const key = "org/aula/run/file/00000000-0000-4000-8000-000000000001.mp4";
const segment = {
  id: "mp4-1", file_type: "MP4", status: "completed", file_size: 3,
  recording_type: "active_speaker", recording_start: date, recording_end: "2026-12-15T12:01:00Z",
};
const source = {
  session_id: "video/1==", session_key: "aula", start_time: date,
  recording_files: [segment, { ...segment, id: "sin-archivar" }],
};
const archived = {
  id: "file", run_id: "run", provider_file_id: segment.id, status: "stored", expected_bytes: 3,
  actual_bytes: 3, duration_seconds: 60, sha256: hash, object_key: key,
  layout: segment.recording_type, starts_at: date, ends_at: segment.recording_end,
};
const ready = {
  id: "run", session_id: "aula", provider_uuid: source.session_id, account_id: "video:cuenta",
  host_id: "video:cuenta", status: "ready", legal_hold: false, updated_at: date,
};
function database(run = ready, file = archived, latest = run, current = file) {
  const rows = {
    live_recording_runs: [run, latest], live_recording_files: [current],
    live_sessions: [{ organization_id: "org", video_provider: "zoom-video" }],
  };
  return { from: (table: keyof typeof rows) => ({
    select() { return this; }, eq() { return this; },
    single: async () => ({ data: rows[table].shift() }),
    limit: async () => ({ data: [file] }),
  }) } as never;
}
const signal = new AbortController().signal;
function body(content = "abc", size = 3) {
  return { ContentLength: size, Body: Readable.from([Buffer.from(content)]) };
}
beforeEach(() => {
  vi.stubEnv("RECORDING_ZOOM_TRASH_FROM", "2026-12-14T16:22:00Z");
  vi.stubEnv("ZOOM_VIDEO_ACCOUNT_ID", "cuenta");
  vi.stubEnv("ZOOM_VIDEO_API_KEY", "prueba");
  vi.stubEnv("ZOOM_VIDEO_API_JWT_ISSUER", "");
  vi.stubEnv("ZOOM_VIDEO_API_JWT_SECRET", "");
  vi.stubEnv("RECORDING_S3_ENDPOINT", "https://prueba.invalid");
  vi.stubEnv("RECORDING_S3_ACCESS_KEY", "prueba");
  vi.stubEnv("RECORDING_S3_SECRET_KEY", "prueba");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
  vi.spyOn(S3Client.prototype, "send").mockImplementation(async () => body() as never);
});
afterEach(() => {
  vi.restoreAllMocks(); vi.clearAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals();
});
it("relee el MP4 privado y retira solo el archivo verificado con doble codificación", async () => {
  await trashArchivedVideo(database(), "run", source, signal);
  expect(S3Client.prototype.send).toHaveBeenCalledWith(expect.objectContaining({
    input: { Bucket: "live-recordings", Key: key },
  }), { abortSignal: signal });
  expect(vi.mocked(S3Client.prototype.send).mock.calls[0][0]).toBeInstanceOf(GetObjectCommand);
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    "https://api.zoom.us/v2/videosdk/sessions/video%252F1%253D%253D/recordings/mp4-1?action=trash",
    expect.objectContaining({ method: "DELETE" }),
  );
});
it.each([["abc", 4], ["ab", 3], ["abd", 3], ["abcd", 3]] as const)(
  "conserva el original si recibe %s con longitud anunciada %i", async (content, size) => {
    vi.mocked(S3Client.prototype.send).mockImplementation(async () => body(content, size) as never);
    await expect(verifyRecording(key, 3, hash, signal)).rejects.toThrow();
    await trashArchivedVideo(database(), "run", source, signal);
    expect(fetch).not.toHaveBeenCalled();
  },
);
it.each([
  { legal_hold: true }, { status: "importing" }, { account_id: "video:otra" },
  { provider_uuid: "otra" }, { session_id: "otra" },
])("respeta el estado de la instancia %j", async change => {
  await trashArchivedVideo(database({ ...ready, ...change }), "run", source, signal);
  expect(fetch).not.toHaveBeenCalled();
});
it.each([
  { status: "failed" }, { actual_bytes: 9 }, { object_key: "otro/" + key },
  { provider_file_id: "../" }, { sha256: "" }, { layout: "gallery_view" },
])("descarta archivos inconsistentes %j", async change => {
  await trashArchivedVideo(database(ready, { ...archived, ...change }), "run", source, signal);
  expect(fetch).not.toHaveBeenCalled();
});
it("respeta retenciones y cambios de copia durante la descarga", async () => {
  await trashArchivedVideo(database(ready, archived, { ...ready, legal_hold: true }), "run", source, signal);
  await trashArchivedVideo(database(ready, archived, ready, { ...archived, object_key: "otro" }), "run", source, signal);
  expect(fetch).not.toHaveBeenCalled();
});
it("omite el histórico, cancelaciones y archivos ya retirados", async () => {
  await trashArchivedVideo(database(), "run", { ...source, start_time: "2026-12-01T00:00:00Z" }, signal);
  await trashArchivedVideo(database(), "run", source, AbortSignal.abort());
  await trashArchivedVideo(database(), "run", { ...source, recording_files: [] }, signal);
  vi.stubEnv("RECORDING_ZOOM_TRASH_FROM", "");
  await trashArchivedVideo(database(), "run", source, signal);
  expect(S3Client.prototype.send).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});
it("separa el fallo de Zoom de la importación y verifica de nuevo al reintentar", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 403 }));
  await trashArchivedVideo(database(), "run", source, signal);
  expect(logger.warn).toHaveBeenCalled();
  expect(logger.info).not.toHaveBeenCalled();
  await trashArchivedVideo(database(), "run", source, signal);
  expect(S3Client.prototype.send).toHaveBeenCalledTimes(2);
  expect(logger.info).toHaveBeenCalledOnce();
});
