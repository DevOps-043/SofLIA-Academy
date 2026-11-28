import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SWRConfig } from "swr";
import { LiveCatalogPage } from "../LiveCatalog";
import { isSessionInPast, sessionStatusLabel } from "../session-presentation";
import type { LiveSession } from "../types";

const session: LiveSession = {
  id: "11111111-1111-4111-8111-111111111111", organization_id: "org", course_id: "curso", instructor_id: "docente",
  title: "Preparación de prueba", description: "Materiales de sesión",
  starts_at: "2026-11-10T19:05:00Z", duration_minutes: 15, status: "scheduled",
  zoom_meeting_id: null, created_at: "2026-11-01T00:00:00Z",
};
const end = Date.parse("2026-11-10T19:20:00Z");

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("Estado temporal de sesiones", () => {
  it("distingue fecha futura, horario en curso y vencimiento exacto sin cerrar la sesión", () => {
    expect(sessionStatusLabel(session, Date.parse(session.starts_at) - 1)).toBe("Próximamente");
    expect(sessionStatusLabel(session, Date.parse(session.starts_at))).toBe("Horario en curso · sin iniciar");
    expect(isSessionInPast(session, end - 1)).toBe(false);
    expect(isSessionInPast(session, end)).toBe(true);
    expect(sessionStatusLabel(session, end)).toBe("Sin cierre registrado");
    expect(session.status).toBe("scheduled");
  });

  it("compara instantes con zona horaria y respeta sesiones en vivo que exceden su duración", () => {
    expect(isSessionInPast({ ...session, starts_at: "2026-11-10T13:05:00-06:00" }, end)).toBe(true);
    expect(isSessionInPast({ ...session, status: "live" }, end + 86400000)).toBe(false);
    expect(sessionStatusLabel({ ...session, status: "live" }, end)).toBe("En vivo");
    expect(sessionStatusLabel({ ...session, status: "ended" }, end)).toBe("Finalizada");
    expect(isSessionInPast({ ...session, status: "cancelled" }, end - 86400000)).toBe(true);
  });

  it("conserva en el historial la sesión vencida devuelta por el servidor", async () => {
    vi.spyOn(Date, "now").mockReturnValue(end + 86_400_000);
    const fetch = vi.fn(async (_url: RequestInfo | URL) => ({ ok: true, json: async () => ({
      sessions: [session], canTeach: false, total: 1,
    }) }));
    vi.stubGlobal("fetch", fetch);
    render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <LiveCatalogPage orgSlug="demo" />
    </SWRConfig>);
    fireEvent.click(screen.getByRole("button", { name: "Historial" }));
    expect(await screen.findByRole("heading", { name: session.title })).toBeInTheDocument();
    expect(screen.getByText("Sin cierre registrado")).toBeInTheDocument();
    expect(fetch.mock.calls.some(([url]) => String(url).includes("period=past"))).toBe(true);
  });
});
