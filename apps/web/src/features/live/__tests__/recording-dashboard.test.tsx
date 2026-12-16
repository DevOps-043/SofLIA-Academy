import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SWRConfig } from "swr";
import { DashboardRecordings } from "../recordings/DashboardRecordings";
import { RecordingPanel } from "../recordings/RecordingPanel";

const user = "00000000-0000-4000-8000-000000000011";
const session = "00000000-0000-4000-8000-000000000031";
const run = "00000000-0000-4000-8000-000000000041";
vi.mock("@/features/auth/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: user } }) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("solo solicita la reproducción cuando el usuario abre el vídeo", async () => {
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  const request = vi.fn().mockResolvedValueOnce(Response.json({
    user_id: user, more: false, items: [{ session_id: session, run_id: run, title: "Clase híbrida",
      starts_at: "2026-12-14T12:00:00Z", duration_seconds: 240 }],
  })).mockResolvedValueOnce(Response.json({ playback: {
    session_id: session, user_id: user, run_id: run, expires_at: new Date(Date.now() + 120000).toISOString(),
    segments: [{ id: run, url: "https://example.test/privado.mp4", duration_seconds: 240 }],
  } }));
  vi.stubGlobal("fetch", request);
  render(<SWRConfig value={{ provider: () => new Map() }}><DashboardRecordings orgSlug="qa" /></SWRConfig>);
  expect(await screen.findByText("Clase híbrida")).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Ver grabación"));
  expect(JSON.parse(request.mock.calls[1][1].body)).toEqual({ type: "play", run_id: run, dashboard: true });
  const video = await screen.findByLabelText("Grabación de la sesión");
  expect(video.getAttribute("src")).toBe("https://example.test/privado.mp4");
  fireEvent.click(screen.getByText("Cerrar reproductor"));
  expect(video.hasAttribute("src")).toBe(false);
  expect(screen.getByText("Ver grabación")).toBeTruthy();
});

it("requiere confirmación para ampliar la audiencia desde el historial", async () => {
  const request = vi.fn().mockImplementation(async () => Response.json({ recording_snapshot: {
    user_id: user, session_id: session, required: true, requested: false, revision: 0,
    can_manage: true, replay_enabled: true, runs: [{ id: run, status: "ready", coverage: "complete",
      published: false, publication_revision: 2, created_at: "2026-12-14T12:00:00Z", segments: 1, duration_seconds: 120 }],
  } }));
  vi.stubGlobal("fetch", request);
  vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  render(<SWRConfig value={{ provider: () => new Map() }}><RecordingPanel orgSlug="qa" sessionId={session} ended /></SWRConfig>);
  const publish = await screen.findByText(/Publicar en el dashboard/);
  fireEvent.click(publish);
  expect(request).toHaveBeenCalledTimes(1);
  fireEvent.click(publish);
  expect(JSON.parse(request.mock.calls[1][1].body)).toMatchObject({ dashboard: true, revision: 2, publish: true });
});
