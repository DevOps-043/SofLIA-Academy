// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LiveContext } from "@/features/live/server";
import type { LiveSession } from "@/features/live/types";

vi.mock("./calendar-auth.server", async (original) => ({
  ...(await original<typeof import("./calendar-auth.server")>()),
  calendarAccessToken: vi.fn(async () => "token-sintetico"),
}));
vi.mock("./communication.service", () => ({ notifyCourse: vi.fn() }));
vi.mock("@/lib/env", () => ({ getBaseUrl: () => "https://academy.example.test" }));

const { inviteToSession } = await import("./session-delivery.server");

const session: LiveSession = {
  id: "11111111-1111-4111-8111-111111111111", organization_id: "org", course_id: "curso", instructor_id: "docente",
  title: "Sesión QA", description: "", starts_at: "2099-01-01T10:00:00.000Z", duration_minutes: 60,
  status: "scheduled", zoom_meeting_id: null, created_at: "2098-12-01T00:00:00.000Z", session_type: "meeting",
};
const googleId = session.id.replaceAll("-", "");

/** Cliente mínimo: la primera lectura de la reserva no existe; tras reservar, queda pendiente. */
function fakeContext(provider: "google" | "microsoft" = "google") {
  let reserved = false;
  const updates: unknown[] = [];
  const builder = (table: string) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      update: (patch: unknown) => { updates.push(patch); return chain; },
      maybeSingle: async () => {
        if (table === "live_sessions") return { data: { status: "scheduled" }, error: null };
        return { data: reserved ? { provider, remote_id: null } : null, error: null };
      },
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(resolve),
    };
    return chain;
  };
  const db = {
    from: builder,
    rpc: async (name: string) => {
      if (name === "live_reserve_session_invitation") reserved = true;
      return { data: name === "instructor_session_attendee_emails" ? ["alumno@example.test"] : null, error: null };
    },
  };
  const context = { db, userId: "docente", orgId: "org" } as unknown as LiveContext;
  return { context, updates };
}

const fetchMock = vi.fn();
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => vi.unstubAllGlobals());

describe("invitaciones de calendario de una sesión", () => {
  it("restaura con PUT el evento de Google cuyo id quedó reservado tras una cancelación", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ error: { code: 409 } }, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ id: googleId }));
    const { context, updates } = fakeContext();

    await inviteToSession(context, session, "google", "/org/live/x");

    const [, restore] = fetchMock.mock.calls;
    expect(restore[0]).toBe(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${googleId}?sendUpdates=all`);
    expect(restore[1].method).toBe("PUT");
    expect(JSON.parse(restore[1].body)).toMatchObject({ id: googleId, status: "confirmed", attendees: [{ email: "alumno@example.test" }] });
    expect(updates).toContainEqual({ remote_id: googleId });
  });

  it("propaga una causa accionable cuando la API de Calendar está deshabilitada", async () => {
    fetchMock.mockResolvedValueOnce(Response.json(
      { error: { status: "PERMISSION_DENIED", errors: [{ reason: "accessNotConfigured" }] } }, { status: 403 },
    ));
    const { context, updates } = fakeContext();

    await expect(inviteToSession(context, session, "google", "/org/live/x"))
      .rejects.toMatchObject({ status: 503, code: "calendar_api_disabled" });
    expect(updates).toHaveLength(0);
  });

  it("trata un fallo de red como proveedor no disponible", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    const { context } = fakeContext("microsoft");

    await expect(inviteToSession(context, session, "microsoft", "/org/live/x"))
      .rejects.toMatchObject({ code: "calendar_unavailable" });
  });
});
