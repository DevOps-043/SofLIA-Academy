import "server-only";
import { z } from "zod";
import { calendarAccessToken, type CalendarProvider } from "@/features/instructor/calendar-auth.server";
import { clock, dayMs, type Slot } from "./agenda-planner";
import { requiredData, LiveError } from "./errors";
import type { LiveContext } from "./server";

const googleTime = z.object({ dateTime: z.string().optional(), date: z.string().optional() });
const graphTime = z.object({ dateTime: z.string(), timeZone: z.literal("UTC") });
const googleResult = z.object({ timeZone: z.string(), nextPageToken: z.never().optional(),
  items: z.array(z.object({ status: z.string(), transparency: z.string().optional(), start: googleTime, end: googleTime })) });
const graphResult = z.object({ "@odata.nextLink": z.never().optional(),
  value: z.array(z.object({ isCancelled: z.boolean(), showAs: z.string(), start: graphTime, end: graphTime })) });

export function calendarSlots(provider: CalendarProvider, data: unknown): Slot[] {
  if (provider === "google") {
    const page = googleResult.parse(data);
    const { instant } = clock(page.timeZone);
    const parse = (t: z.infer<typeof googleTime>) => t.dateTime ? Date.parse(t.dateTime) : instant(t.date + "T00:00");
    return page.items.filter(e => e.status !== "cancelled" && e.transparency !== "transparent")
      .map(e => ({ start: parse(e.start), end: parse(e.end) }));
  }
  return graphResult.parse(data).value.filter(e => !e.isCancelled && e.showAs !== "free")
    .map(e => ({ start: Date.parse(e.start.dateTime + "Z"), end: Date.parse(e.end.dateTime + "Z") }));
}

async function external(context: LiveContext, provider: CalendarProvider, from: string, until: string) {
  const token = await calendarAccessToken(context, provider);
  const url = provider === "google"
    ? new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events")
    : new URL("https://graph.microsoft.com/v1.0/me/calendarView");
  url.search = new URLSearchParams(provider === "google" ? {
    timeMin: from, timeMax: until, singleEvents: "true", maxResults: "1000",
    fields: "timeZone,nextPageToken,items(status,transparency,start,end)",
  } : { startDateTime: from, endDateTime: until, $top: "1000", $select: "start,end,showAs,isCancelled" }).toString();
  const response = await fetch(url, { headers: { Authorization: "Bearer " + token },
    redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new LiveError(503, "No se pudo consultar el calendario.");
  const slots = calendarSlots(provider, await response.json());
  if (slots.some(s => !Number.isFinite(s.start + s.end) || s.end <= s.start)) throw new Error("Intervalo inválido");
  return slots;
}

export async function availability(context: LiveContext, range: Slot, provider?: CalendarProvider) {
  if (!context.canTeach) throw new LiveError(403, "Se requiere acceso docente.");
  if (range.end <= range.start || range.end - range.start > 183 * dayMs)
    throw new LiveError(400, "Intervalo no válido.");
  const from = new Date(range.start).toISOString();
  const until = new Date(range.end).toISOString();
  const rows = requiredData(await context.db.from("live_sessions").select("starts_at,duration_minutes")
    .eq("organization_id", context.orgId).eq("instructor_id", context.userId).in("status", ["scheduled", "live"])
    .gte("starts_at", new Date(range.start - 480 * 60000).toISOString()).lt("starts_at", until)
    .order("starts_at").limit(501));
  if (rows.length > 500) throw new LiveError(409, "Reduce el periodo para verificar todas las sesiones.");
  const busy = rows.map(row => ({ start: Date.parse(row.starts_at), end: Date.parse(row.starts_at) + row.duration_minutes * 60000 }));
  if (provider) {
    try { return { busy: busy.concat(await external(context, provider, from, until)), verified: true }; }
    catch { throw new LiveError(503, "Disponibilidad sin verificar. Reconecta el calendario, reduce el periodo o selecciona solo SofLIA."); }
  }
  return { busy, verified: false };
}
