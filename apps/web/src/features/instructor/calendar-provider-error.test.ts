// @vitest-environment node
import { describe, expect, it } from "vitest";
import { classifyCalendarProviderFailure, missingScopeFailure, unreachableCalendarFailure } from "./calendar-provider-error";
import { grantsCalendarScope } from "./calendar-auth.server";

const googleError = (status: number, reason: string, details: string[] = []) => ({
  error: { code: status, status: "PERMISSION_DENIED", errors: [{ reason }], details: details.map((entry) => ({ reason: entry })) },
});

describe("clasificación de rechazos de Google Calendar", () => {
  it("detecta la API de Calendar deshabilitada en el proyecto OAuth", () => {
    const failure = classifyCalendarProviderFailure("google", 403, googleError(403, "accessNotConfigured", ["SERVICE_DISABLED"]));
    expect(failure).toMatchObject({ code: "calendar_api_disabled", status: 503 });
    expect(failure.message).toContain("API de Google Calendar");
    expect(failure.providerReason).toContain("accessNotConfigured");
  });

  it("pide reconectar cuando el token no tiene el permiso de calendario", () => {
    const failure = classifyCalendarProviderFailure("google", 403, googleError(403, "insufficientPermissions", ["ACCESS_TOKEN_SCOPE_INSUFFICIENT"]));
    expect(failure).toMatchObject({ code: "calendar_permission_missing", status: 409 });
    expect(failure.message).toContain("Google Calendar");
  });

  it("distingue token vencido, saturación y eventos inválidos", () => {
    expect(classifyCalendarProviderFailure("google", 401, {}).code).toBe("calendar_reconnect_required");
    expect(classifyCalendarProviderFailure("google", 429, googleError(429, "rateLimitExceeded")).code).toBe("calendar_unavailable");
    expect(classifyCalendarProviderFailure("google", 500, null).code).toBe("calendar_unavailable");
    expect(classifyCalendarProviderFailure("google", 400, googleError(400, "invalid")).code).toBe("calendar_rejected");
  });

  it("no expone datos del proveedor en el mensaje y tolera cuerpos no JSON", () => {
    const failure = classifyCalendarProviderFailure("google", 400, "<html>bad gateway</html>");
    expect(failure.providerReason).toBe("http_400");
    expect(failure.message).not.toContain("html");
  });
});

describe("clasificación de rechazos de Microsoft Graph", () => {
  it("reconoce cuentas sin buzón de Outlook y tokens inválidos", () => {
    expect(classifyCalendarProviderFailure("microsoft", 404, { error: { code: "MailboxNotEnabledForRESTAPI" } }).code)
      .toBe("calendar_mailbox_unavailable");
    expect(classifyCalendarProviderFailure("microsoft", 401, { error: { code: "InvalidAuthenticationToken" } }).code)
      .toBe("calendar_reconnect_required");
    expect(classifyCalendarProviderFailure("microsoft", 403, { error: { code: "ErrorAccessDenied" } }).code)
      .toBe("calendar_permission_missing");
    expect(classifyCalendarProviderFailure("microsoft", 503, {}).code).toBe("calendar_unavailable");
  });

  it("ofrece fallos sintéticos para red caída y permisos no concedidos", () => {
    expect(unreachableCalendarFailure("microsoft")).toMatchObject({ code: "calendar_unavailable", providerReason: "network" });
    expect(missingScopeFailure("google")).toMatchObject({ code: "calendar_permission_missing", providerReason: "scope_not_granted" });
  });
});

describe("validación de permisos concedidos al conectar", () => {
  it("rechaza un consentimiento granular de Google sin el permiso de eventos", () => {
    expect(grantsCalendarScope("google", "openid https://www.googleapis.com/auth/userinfo.email")).toBe(false);
    expect(grantsCalendarScope("google", "https://www.googleapis.com/auth/calendar.events.owned")).toBe(true);
    expect(grantsCalendarScope("google", "https://www.googleapis.com/auth/calendar")).toBe(true);
  });

  it("acepta el scope de Microsoft con o sin prefijo de recurso y confía si no se informa", () => {
    expect(grantsCalendarScope("microsoft", "https://graph.microsoft.com/Calendars.ReadWrite offline_access")).toBe(true);
    expect(grantsCalendarScope("microsoft", "Calendars.ReadWrite")).toBe(true);
    expect(grantsCalendarScope("microsoft", "User.Read offline_access")).toBe(false);
    expect(grantsCalendarScope("google", undefined)).toBe(true);
  });
});
