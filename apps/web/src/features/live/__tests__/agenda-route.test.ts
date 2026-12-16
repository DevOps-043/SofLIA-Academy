// @vitest-environment node
import { createHmac } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/internal/jobs/live-engine-preparation/route";
import { hubActorContext } from "../hub-auth.server";

vi.mock("../hub-auth.server", () => ({ hubActorContext: vi.fn(), readWorkspaceBody: (request: Request) => request.json() }));
vi.mock("../studio.service", () => ({ executeStudio: vi.fn() }));
vi.mock("@/lib/rate-limit/advanced-rate-limit", () => ({ rateLimitMiddleware: () => null, RateLimitTier: { API_MUTATION:"write" } }));
const actor = "00000000-0000-4000-8000-000000000001";
const artifact = "00000000-0000-4000-8000-000000000002";
const agenda = { version:1, sessions:[{ id:artifact, title:"Sesión", description:"Objetivo", minutes:90 }] };
function request(unsigned = false) {
  const key = "solo-prueba";
  vi.stubEnv("COURSEFORGE_API_KEY", key);
  const timestamp = String(Date.now());
  const body = JSON.stringify({ type:"agenda", actor_id:actor, artifact_id:artifact, title:"Curso", organization_slug:"demo", revision:3, agenda });
  const signature = "v1=" + createHmac("sha256", key).update("live-preparation:v1:" + timestamp + ":" + body).digest("hex");
  return new NextRequest("https://academy.example/api/internal/jobs/live-engine-preparation", {
    method:"POST", body, headers:{ "X-Soflia-Timestamp":timestamp, "X-Soflia-Signature": unsigned ? "" : signature },
  });
}
afterEach(() => { vi.resetAllMocks(); vi.unstubAllEnvs(); });
it("rechaza entregas sin firma y actores sin permiso docente", async () => {
  expect((await POST(request(true))).status).toBe(401);
  expect(hubActorContext).not.toHaveBeenCalled();
  vi.mocked(hubActorContext).mockResolvedValue({ canTeach:false, userId:actor } as never);
  expect((await POST(request())).status).toBe(403);
});
it("vincula una propuesta firmada al docente y organización resueltos, sin crear sesiones", async () => {
  const upsert = vi.fn().mockResolvedValue({error:null});
  const from = vi.fn(() => ({ upsert }));
  vi.mocked(hubActorContext).mockResolvedValue({ canTeach:true, userId:actor, orgId:"org", db:{from} } as never);
  expect(await (await POST(request())).json()).toEqual({ artifact_id:artifact, revision:3 });
  expect(hubActorContext).toHaveBeenCalledWith(actor, "demo");
  expect(from).toHaveBeenCalledExactlyOnceWith("live_agenda_proposals");
  expect(upsert).toHaveBeenCalledWith({ organization_id:"org", instructor_id:actor, artifact_id:artifact, title:"Curso", revision:3, agenda }, expect.anything());
});
