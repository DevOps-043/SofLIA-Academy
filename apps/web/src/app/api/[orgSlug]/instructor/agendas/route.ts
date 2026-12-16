import { z } from "zod";
import { handleLive, json, liveContext, LiveError, requiredData } from "@/features/live/server";
import { agendaFile } from "@/features/live/agenda-contract";

export function GET(request: Request, { params }: { params: Promise<{ orgSlug: string }> }) {
  return handleLive(async () => {
    const context = await liveContext((await params).orgSlug);
    if (!context.canTeach) throw new LiveError(403, "Se requiere permiso docente.");
    const query = new URL(request.url).searchParams;
    const table = context.db.from("live_agenda_proposals");
    if (query.has("artifact")) {
      const id = z.string().uuid().parse(query.get("artifact"));
      const revision = z.coerce.number().int().positive().parse(query.get("revision"));
      const row = requiredData(await table.select("agenda").eq("organization_id", context.orgId)
        .eq("instructor_id", context.userId).eq("artifact_id", id).eq("revision", revision).single());
      return json({ agenda: agendaFile.parse(row.agenda) });
    }
    const items = requiredData(await table.select("artifact_id,title,revision")
      .eq("organization_id", context.orgId).eq("instructor_id", context.userId)
      .order("updated_at", { ascending: false }).order("artifact_id").limit(30));
    return json({ items });
  });
}
