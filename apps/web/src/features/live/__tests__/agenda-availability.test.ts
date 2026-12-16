// @vitest-environment node
import { expect, it, vi } from "vitest";
import { availability, calendarSlots } from "../agenda-availability.server";
vi.mock("@/features/instructor/calendar-auth.server", () => ({ calendarAccessToken: vi.fn() }));
it("deniega acceso sin docencia y rechaza rangos excesivos antes de consultar", async () => {
  await expect(availability({ canTeach: false } as never, { start: 1, end: 2 })).rejects.toMatchObject({status:403});
  await expect(availability({ canTeach: true } as never, { start: 1, end: 1e12 })).rejects.toMatchObject({status:400});
});
it("consulta únicamente la organización y al instructor autenticado y falla si no hay datos", async () => {
  const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(), lt: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValueOnce({ data: [], error: null }).mockResolvedValueOnce({data:null,error:null}) };
  const context = { canTeach:true, orgId:"org", userId:"docente", db:{from:()=>query} } as never;
  expect(await availability(context, { start: 1, end: 2 })).toEqual({ busy:[], verified:false });
  expect(query.eq).toHaveBeenCalledWith("organization_id", "org");
  expect(query.eq).toHaveBeenCalledWith("instructor_id", "docente");
  await expect(availability(context, { start: 1, end: 2 })).rejects.toMatchObject({ status:503 });
});

it("solo devuelve intervalos ocupados de Google, incluyendo días completos", () => {
  const item = { status: "confirmed", summary: "Privado", start: { date:"2030-01-01" }, end: { date:"2030-01-02" } };
  expect(calendarSlots("google", { timeZone: "UTC", items: [item, { ...item, transparency:"transparent" }] }))
    .toEqual([{ start: Date.parse("2030-01-01"), end: Date.parse("2030-01-02") }]);
  expect(() => calendarSlots("google", { timeZone:"UTC", items:[], nextPageToken:"otra" })).toThrow();
});
it("interpreta Outlook en UTC y rechaza resultados truncados", () => {
  const item = { isCancelled:false, showAs:"busy", start:{dateTime:"2030-01-01T10:00:00.0000000",timeZone:"UTC"},
    end:{dateTime:"2030-01-01T11:00:00.0000000",timeZone:"UTC"} };
  expect(calendarSlots("microsoft", { value:[item, { ...item, showAs:"free" }] })).toEqual([
    { start: Date.parse("2030-01-01T10:00Z"), end: Date.parse("2030-01-01T11:00Z") }]);
  expect(() => calendarSlots("microsoft", { value:[], "@odata.nextLink":"otra" })).toThrow();
});
