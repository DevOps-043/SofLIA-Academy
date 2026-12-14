// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { LiveDatabase } from "../database.types";
vi.mock("../zoom.server", () => ({ zoomRequest: vi.fn(), recordingDownloadToken: vi.fn() }));
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn() } }));
import { processRecordingJob } from "../recordings/worker.server";
import { loadVideoRecording } from "../recordings/video.server";
import { trashArchivedVideo } from "../recordings/zoom-trash.server";
vi.mock("../recordings/video.server", () => ({ loadVideoRecording: vi.fn() }));
vi.mock("../recordings/zoom-trash.server", () => ({ trashArchivedVideo: vi.fn() }));

describe("resultado operativo del worker", () => {
  it("termina sin reclamar un trabajo inexistente", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: [] });
    const db = { rpc } as unknown as SupabaseClient<LiveDatabase>;
    expect(await processRecordingJob(db, new AbortController().signal)).toBe(false);
    expect(rpc).toHaveBeenCalledOnce();
  });
  it("conserva la recuperación en base de datos y devuelve un fallo al scheduler", async () => {
    const rpc = vi.fn().mockResolvedValueOnce({ data: [{ run_id: "run", lease_id: "lease", attempts: 1 }] }).mockResolvedValue({ data: true });
    const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: null }) };
    const db = { rpc, from: vi.fn(() => query) } as unknown as SupabaseClient<LiveDatabase>;
    await expect(processRecordingJob(db, new AbortController().signal)).rejects.toThrow("pendiente de recuperación");
    expect(rpc).toHaveBeenLastCalledWith("live_recording_fail", expect.objectContaining({ p_run: "run", p_lease: "lease", p_retry: true, p_shutdown: false }));
  });
});

it.each([false, true])("solo inicia la retirada después de confirmar live_recording_finish (%s)", async finished => {
  vi.mocked(trashArchivedVideo).mockReset();
  const sequence: string[] = [];
  const run = { id: "run", session_id: "aula", provider_uuid: "zoom", host_id: "video:cuenta",
    starts_at: "2026-12-15T00:00:00Z", ends_at: null, coverage: "unknown" };
  vi.mocked(loadVideoRecording).mockResolvedValueOnce({
    uuid: "zoom", id: "aula", host_id: run.host_id, start_time: run.starts_at,
    recording_files: [], downloadToken: "privado",
  });
  vi.mocked(trashArchivedVideo).mockImplementationOnce(async () => { sequence.push("papelera"); });
  const db = {
    rpc: async (name: string) => {
      sequence.push(name);
      if (name === "live_recording_claim") return { data: [{ run_id: "run", lease_id: "lease", attempts: 1 }] };
      return { data: name === "live_recording_finish" ? finished : true };
    },
    from: (table: string) => ({
      select() { return this; }, eq() { return this; }, update() { return this; }, order() { return this; },
      in: async () => ({ data: null }),
      single: async () => ({ data: table === "live_sessions" ? { video_provider: "zoom-video" } : run }),
      limit: async () => ({ data: [{ status: "stored" }] }),
    }),
  };
  const result = processRecordingJob(db as never, new AbortController().signal);
  if (finished) {
    await expect(result).resolves.toBe(true);
    expect(sequence.slice(-2)).toEqual(["live_recording_finish", "papelera"]);
    expect(JSON.stringify(vi.mocked(trashArchivedVideo).mock.calls)).not.toContain("privado");
  } else {
    await expect(result).rejects.toThrow("pendiente de recuperación");
    expect(trashArchivedVideo).not.toHaveBeenCalled();
    expect(sequence.slice(-2)).toEqual(["live_recording_finish", "live_recording_fail"]);
  }
});
