import { z } from "zod";
import { handleLive, json, liveContext, LiveError } from "@/features/live/server";
import { availability } from "@/features/live/agenda-availability.server";
import { calendarProvider } from "@/features/instructor/calendar-auth.server";

const epoch = z.number().int().min(0).max(8640000000000000);
const query = z.object({ start: epoch, end: epoch, provider: calendarProvider.optional() }).strict();

export function POST(request: Request, { params }: { params: Promise<{ orgSlug: string }> }) {
  return handleLive(async () => {
    const context = await liveContext((await params).orgSlug);
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
      throw new LiveError(415, "Se requiere JSON.");
    const input = query.parse(await request.json());
    return json(await availability(context, input, input.provider));
  });
}
