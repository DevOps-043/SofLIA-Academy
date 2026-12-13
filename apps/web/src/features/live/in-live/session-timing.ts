import { isSessionInPast } from "../session-presentation";
import type { LiveSession } from "../types";

/**
 * Fase visual de una sesión. Solo `live` refleja una transmisión confirmada por el servidor;
 * `starting` es una ventana previa para invitar a entrar, nunca afirma que ya se transmite.
 */
export type SessionPhase = "live" | "starting" | "upcoming" | "overdue" | "ended" | "cancelled";

/** Minutos antes del inicio en los que la tarjeta empieza a invitar a entrar. */
export const STARTING_WINDOW_MINUTES = 15;

type SessionTiming = Pick<LiveSession, "status" | "starts_at" | "duration_minutes">;

export interface SessionTimingState {
  phase: SessionPhase;
  /** Minutos hasta el inicio (positivo) o desde el inicio (negativo), redondeados. */
  minutesFromStart: number;
}

export function describeSessionTiming(session: SessionTiming, now = Date.now()): SessionTimingState {
  const minutesFromStart = Math.round((Date.parse(session.starts_at) - now) / 60_000);
  if (session.status === "live") return { phase: "live", minutesFromStart };
  if (session.status === "ended") return { phase: "ended", minutesFromStart };
  if (session.status === "cancelled") return { phase: "cancelled", minutesFromStart };
  if (isSessionInPast(session, now)) return { phase: "overdue", minutesFromStart };
  if (minutesFromStart <= STARTING_WINDOW_MINUTES) return { phase: "starting", minutesFromStart };
  return { phase: "upcoming", minutesFromStart };
}

/** Duración legible y compacta: "45 min", "3 h", "2 d". */
export function formatRelativeSpan(minutes: number): string {
  const span = Math.abs(minutes);
  if (span < 60) return `${Math.max(span, 1)} min`;
  if (span < 60 * 24) return `${Math.round(span / 60)} h`;
  return `${Math.round(span / (60 * 24))} d`;
}

/**
 * Avance de la barra de la tarjeta (0–100), equivalente al progreso de un curso:
 * en vivo, minutos transcurridos sobre la duración; al iniciar, cercanía dentro de la ventana previa;
 * cerrada, completa; próxima, vacía.
 */
export function sessionProgressPercent(session: SessionTiming, timing: SessionTimingState): number {
  if (timing.phase === "live") {
    const elapsed = -timing.minutesFromStart;
    return Math.min(100, Math.max(2, Math.round((elapsed / Math.max(session.duration_minutes, 1)) * 100)));
  }
  if (timing.phase === "starting") {
    const remaining = Math.max(timing.minutesFromStart, 0);
    return Math.round(((STARTING_WINDOW_MINUTES - remaining) / STARTING_WINDOW_MINUTES) * 100);
  }
  return timing.phase === "upcoming" ? 0 : 100;
}

export function isJoinablePhase(phase: SessionPhase): boolean {
  return phase === "live" || phase === "starting" || phase === "upcoming";
}
