import { z } from "zod";
import type { CalendarProvider } from "./calendar-auth.server";

/**
 * Traduce la respuesta de error de Google Calendar o Microsoft Graph a una causa accionable.
 *
 * Antes, cualquier rechazo se reducía a "No se enviaron las invitaciones del calendario",
 * lo que impedía saber si faltaba habilitar la API, si la cuenta no concedió el permiso
 * o si el proveedor estaba caído. Este módulo es puro: no registra ni lanza.
 */
export type CalendarFailureCode =
  | "calendar_api_disabled"
  | "calendar_permission_missing"
  | "calendar_reconnect_required"
  | "calendar_mailbox_unavailable"
  | "calendar_unavailable"
  | "calendar_rejected";

export interface CalendarProviderFailure {
  code: CalendarFailureCode;
  /** Estado HTTP que Academy devuelve al cliente. */
  status: number;
  /** Mensaje seguro para el instructor (sin datos del proveedor). */
  message: string;
  /** Motivo técnico del proveedor para logs; nunca contiene tokens ni correos. */
  providerReason: string;
}

const googleErrorBody = z.object({
  error: z.object({
    status: z.string().optional(),
    errors: z.array(z.object({ reason: z.string().optional() })).optional(),
    details: z.array(z.object({ reason: z.string().optional() })).optional(),
  }),
});

const graphErrorBody = z.object({
  error: z.object({ code: z.string().optional() }),
});

const GOOGLE_API_DISABLED_REASONS = new Set(["accessNotConfigured", "SERVICE_DISABLED"]);
const GOOGLE_SCOPE_REASONS = new Set([
  "insufficientPermissions",
  "ACCESS_TOKEN_SCOPE_INSUFFICIENT",
  "forbidden",
]);
const GRAPH_RECONNECT_CODES = new Set(["InvalidAuthenticationToken", "CompactToken", "TokenExpired"]);
const GRAPH_MAILBOX_CODES = new Set(["MailboxNotEnabledForRESTAPI", "MailboxNotSupportedForRESTAPI", "ResourceNotFound"]);

const MESSAGES: Record<CalendarFailureCode, (provider: CalendarProvider) => string> = {
  calendar_api_disabled: () =>
    "Google Calendar no está habilitado para SofLIA. Pide a soporte que active la API de Google Calendar del proyecto OAuth.",
  calendar_permission_missing: (provider) =>
    `Tu cuenta de ${providerName(provider)} no concedió el permiso para crear eventos. Desconecta el calendario y vuelve a conectarlo aceptando todos los permisos.`,
  calendar_reconnect_required: (provider) =>
    `La conexión con ${providerName(provider)} expiró. Desconecta el calendario y vuelve a conectarlo.`,
  calendar_mailbox_unavailable: () =>
    "Tu cuenta de Microsoft no tiene un calendario de Outlook habilitado. Usa una cuenta con Outlook u otro calendario.",
  calendar_unavailable: (provider) =>
    `${providerName(provider)} no respondió. La sesión quedó programada; vuelve a enviar las invitaciones desde su detalle en unos minutos.`,
  calendar_rejected: (provider) =>
    `${providerName(provider)} rechazó el evento. La sesión quedó programada; intenta enviar las invitaciones desde su detalle.`,
};

const STATUS: Record<CalendarFailureCode, number> = {
  calendar_api_disabled: 503,
  calendar_permission_missing: 409,
  calendar_reconnect_required: 409,
  calendar_mailbox_unavailable: 409,
  calendar_unavailable: 503,
  calendar_rejected: 502,
};

export function providerName(provider: CalendarProvider): string {
  return provider === "google" ? "Google Calendar" : "Microsoft Outlook";
}

function googleReasons(body: unknown): string[] {
  const parsed = googleErrorBody.safeParse(body);
  if (!parsed.success) return [];
  const { status, errors = [], details = [] } = parsed.data.error;
  return [status, ...errors.map((entry) => entry.reason), ...details.map((entry) => entry.reason)]
    .filter((reason): reason is string => Boolean(reason));
}

function classifyGoogle(httpStatus: number, body: unknown): { code: CalendarFailureCode; reason: string } {
  const reasons = googleReasons(body);
  const reason = reasons.join(",") || `http_${httpStatus}`;
  if (reasons.some((entry) => GOOGLE_API_DISABLED_REASONS.has(entry))) return { code: "calendar_api_disabled", reason };
  if (httpStatus === 401) return { code: "calendar_reconnect_required", reason };
  if (httpStatus === 403 && reasons.some((entry) => GOOGLE_SCOPE_REASONS.has(entry))) {
    return { code: "calendar_permission_missing", reason };
  }
  if (httpStatus === 429 || httpStatus >= 500) return { code: "calendar_unavailable", reason };
  if (httpStatus === 403) return { code: "calendar_permission_missing", reason };
  return { code: "calendar_rejected", reason };
}

function classifyMicrosoft(httpStatus: number, body: unknown): { code: CalendarFailureCode; reason: string } {
  const parsed = graphErrorBody.safeParse(body);
  const graphCode = parsed.success ? parsed.data.error.code : undefined;
  const reason = graphCode ?? `http_${httpStatus}`;
  if (httpStatus === 401 || (graphCode && GRAPH_RECONNECT_CODES.has(graphCode))) {
    return { code: "calendar_reconnect_required", reason };
  }
  if (graphCode && GRAPH_MAILBOX_CODES.has(graphCode)) return { code: "calendar_mailbox_unavailable", reason };
  if (httpStatus === 403) return { code: "calendar_permission_missing", reason };
  if (httpStatus === 429 || httpStatus >= 500) return { code: "calendar_unavailable", reason };
  return { code: "calendar_rejected", reason };
}

export function classifyCalendarProviderFailure(
  provider: CalendarProvider,
  httpStatus: number,
  body: unknown,
): CalendarProviderFailure {
  const { code, reason } = provider === "google"
    ? classifyGoogle(httpStatus, body)
    : classifyMicrosoft(httpStatus, body);
  return { code, status: STATUS[code], message: MESSAGES[code](provider), providerReason: reason };
}

/** Fallo de red o timeout: el proveedor no llegó a responder. */
export function unreachableCalendarFailure(provider: CalendarProvider): CalendarProviderFailure {
  return {
    code: "calendar_unavailable",
    status: STATUS.calendar_unavailable,
    message: MESSAGES.calendar_unavailable(provider),
    providerReason: "network",
  };
}

/** El token se emitió sin el permiso de calendario (consentimiento granular de Google). */
export function missingScopeFailure(provider: CalendarProvider): CalendarProviderFailure {
  return {
    code: "calendar_permission_missing",
    status: STATUS.calendar_permission_missing,
    message: MESSAGES.calendar_permission_missing(provider),
    providerReason: "scope_not_granted",
  };
}
