import { scheduleSchema } from "@/features/live/schemas";
import { NextRequest } from "next/server";
import { handleLive, json, liveContext } from "@/features/live/server";
import { listLiveCatalog } from "@/features/live/services/catalog.service";
import { scheduleSession } from "@/features/live/services/schedule.service";
type Context = { params: Promise<{ orgSlug: string }> };
export async function GET(request: NextRequest, { params }: Context) {
  return handleLive(async () =>
    json(
      await listLiveCatalog(
        await liveContext((await params).orgSlug),
        request.nextUrl.searchParams,
      ),
    ),
  );
}
export async function POST(request: NextRequest, { params }: Context) {
  return handleLive(async () => {
    const context = await liveContext((await params).orgSlug);
    const parsed = scheduleSchema.safeParse(await request.json());
    if (!parsed.success) throw parsed.error;
    return json(await scheduleSession(context, parsed.data), 201);
  });
}
