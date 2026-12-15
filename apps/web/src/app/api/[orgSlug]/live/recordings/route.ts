import type { NextRequest } from "next/server";
import { z } from "zod";
import { checked, handleLive, json, liveContext, LiveError } from "@/features/live/server";
import { recordingDb } from "@/features/live/recordings/database";

export async function GET(request: NextRequest, { params }: { params: Promise<{ orgSlug: string }> }) {
  return handleLive(async () => {
    const ctx = await liveContext((await params).orgSlug);
    if (request.headers.get("x-soflia-actor") !== ctx.userId)
      throw new LiveError(403, "La cuenta cambió durante la consulta.");
    const page = z.coerce.number().int().min(0).max(10000).parse(request.nextUrl.searchParams.get("page") ?? 0);
    const rows = checked(await recordingDb(ctx.db).rpc("live_recording_dashboard", {
      p_org: ctx.orgId, p_user: ctx.userId, p_offset: page * 6,
    })) ?? [];
    return json({ user_id: ctx.userId, items: rows.slice(0, 6), more: rows.length > 6 });
  });
}
