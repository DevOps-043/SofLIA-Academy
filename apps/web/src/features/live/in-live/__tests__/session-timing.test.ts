import { describe, expect, it } from "vitest";
import {
  describeSessionTiming, formatRelativeSpan, isJoinablePhase, sessionProgressPercent, STARTING_WINDOW_MINUTES,
} from "../session-timing";

const start = Date.parse("2026-12-12T21:15:00Z");
const session = { status: "scheduled" as const, starts_at: "2026-12-12T21:15:00Z", duration_minutes: 60 };
const minutes = (value: number) => value * 60_000;

describe("temporización visual de las sesiones In Live", () => {
  it("solo marca 'en vivo' cuando el servidor confirma la transmisión", () => {
    expect(describeSessionTiming({ ...session, status: "live" }, start + minutes(90)).phase).toBe("live");
    expect(describeSessionTiming(session, start + minutes(5)).phase).toBe("starting");
  });

  it("invita a entrar dentro de la ventana previa y respeta el límite exacto", () => {
    expect(describeSessionTiming(session, start - minutes(STARTING_WINDOW_MINUTES)).phase).toBe("starting");
    expect(describeSessionTiming(session, start - minutes(STARTING_WINDOW_MINUTES + 1)).phase).toBe("upcoming");
    expect(describeSessionTiming(session, start - minutes(3)).minutesFromStart).toBe(3);
  });

  it("separa sesiones vencidas, finalizadas y canceladas, que ya no ofrecen entrar", () => {
    const overdue = describeSessionTiming(session, start + minutes(61));
    expect(overdue.phase).toBe("overdue");
    expect(isJoinablePhase(overdue.phase)).toBe(false);
    expect(describeSessionTiming({ ...session, status: "ended" }, start).phase).toBe("ended");
    expect(describeSessionTiming({ ...session, status: "cancelled" }, start).phase).toBe("cancelled");
    expect(isJoinablePhase("upcoming")).toBe(true);
  });

  it("formatea intervalos compactos sin mostrar cero minutos", () => {
    expect(formatRelativeSpan(0)).toBe("1 min");
    expect(formatRelativeSpan(-45)).toBe("45 min");
    expect(formatRelativeSpan(150)).toBe("3 h");
    expect(formatRelativeSpan(60 * 24 * 2)).toBe("2 d");
  });

  it("calcula la barra como el progreso de un curso: transcurrido en vivo, vacía si es próxima", () => {
    const progress = (status: "scheduled" | "live" | "ended", at: number) => {
      const target = { ...session, status };
      return sessionProgressPercent(target, describeSessionTiming(target, at));
    };
    expect(progress("live", start + minutes(30))).toBe(50);
    expect(progress("live", start + minutes(200))).toBe(100);
    expect(progress("live", start - minutes(2))).toBe(2);
    expect(progress("scheduled", start - minutes(STARTING_WINDOW_MINUTES))).toBe(0);
    expect(progress("scheduled", start - minutes(5))).toBe(67);
    expect(progress("scheduled", start - minutes(120))).toBe(0);
    expect(progress("ended", start)).toBe(100);
  });
});
