import type { LiveSession } from "./types";

type SessionTiming = Pick<LiveSession, "status" | "starts_at" | "duration_minutes">;

/** La fecha organiza la agenda; nunca sustituye el cierre explícito de Learning. */
export function isSessionInPast(session: SessionTiming, now = Date.now()): boolean {
  return session.status === "ended" || session.status === "cancelled" || (
    session.status === "scheduled" &&
    Date.parse(session.starts_at) + session.duration_minutes * 60_000 <= now
  );
}

export function sessionStatusLabel(session: SessionTiming, now = Date.now()): string {
  if (session.status === "scheduled") {
    if (isSessionInPast(session, now)) return "Sin cierre registrado";
    return Date.parse(session.starts_at) <= now ? "Horario en curso · sin iniciar" : "Próximamente";
  }
  return { live: "En vivo", ended: "Finalizada", cancelled: "Cancelada" }[session.status];
}
