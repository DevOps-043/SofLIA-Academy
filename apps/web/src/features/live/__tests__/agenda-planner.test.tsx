import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AgendaPlanner } from "../AgendaPlanner";
import { agendaFile } from "../agenda-contract";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it("no programa hasta confirmar y reintenta solo la pendiente con su misma reserva", async () => {
  const attempts: Array<{ templateId: string; requestId: string }> = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith("/calendar")) return Response.json({ connected: [] });
    if (url.endsWith("/availability")) return Response.json({ busy: [], verified: false });
    attempts.push(JSON.parse(String(init.body)));
    return attempts.length === 2 ? Response.json({ error: "Interrupción" }, { status:503 }) :
      Response.json({ session:{ id: String(attempts.length) } });
  }));
  render(<AgendaPlanner orgSlug="demo" hybridEndpoint="/schedule" topics={["a","b"].map(id => ({ id,title:id,minutes:60 }))}
    completed={async () => undefined} />);
  const click = async (name: RegExp) => fireEvent.click(await screen.findByRole("button", { name }));
  await click(/Proponer calendario/);
  await click(/Aprobar calendario/);
  expect(attempts).toHaveLength(0);
  await click(/Confirmar programación de 2/);
  expect(await screen.findByRole("alert")).toHaveTextContent("Interrupción");
  await click(/Aprobar calendario/);
  await click(/Confirmar programación de 1/);
  expect(await screen.findByText(/Agenda programada/)).toBeInTheDocument();
  expect(attempts.map(row => row.templateId)).toEqual(["a","b","b"]);
  expect(attempts[1]).toEqual(attempts[2]);
});
it("revalida antes de reservar y bloquea un horario ocupado después de la vista previa", async () => {
  let checks = 0;
  const fetcher = vi.fn(async (url: string) => {
    if (url.endsWith("/calendar")) return Response.json({ connected: [] });
    if (url.endsWith("/availability")) return Response.json({
      busy: ++checks === 1 ? [] : [{ start: 0, end: 8640000000000000 }], verified: false,
    });
    throw new Error("No debe programar");
  });
  vi.stubGlobal("fetch", fetcher);
  render(<AgendaPlanner orgSlug="demo2" courseId="curso" topics={[{ id:"a", title:"Inicio", minutes:60 }]}
    completed={async () => undefined} />);
  const click = async (name: RegExp) => fireEvent.click(await screen.findByRole("button", { name }));
  await click(/Proponer calendario/);
  await click(/Aprobar calendario/);
  await click(/Confirmar programación de 1/);
  expect(await screen.findByText("Horario ocupado.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name:/Aprobar calendario/ })).toBeDisabled();
  expect(fetcher.mock.calls.every(([url]) => !url.endsWith("/sessions"))).toBe(true);
});

it("la importación rechaza campos de autoridad y sesiones duplicadas", () => {
  const row = { id: crypto.randomUUID(), title:"Sesión", minutes:60, description:"Tema" };
  expect(agendaFile.safeParse({ version:1, sessions:[row] }).success).toBe(true);
  expect(agendaFile.safeParse({ version:1, sessions:[row,row] }).success).toBe(false);
  expect(agendaFile.safeParse({ version:1, sessions:[{ ...row, instructor_id:row.id }] }).success).toBe(false);
});

it("programa las 24 sesiones de un curso en orden con sus duraciones individuales", async () => {
  const topics = Array.from({ length: 24 }, (_, index) => ({
    id: crypto.randomUUID(), title: "Sesión " + (index + 1), minutes: 45 + index,
  }));
  const attempts: Array<{ title: string; duration_minutes: number; starts_at: string; request_id: string }> = [];
  const completed = vi.fn(async () => undefined);
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith("/calendar")) return Response.json({ connected: [] });
    if (url.endsWith("/availability")) return Response.json({ busy: [], verified: false });
    expect(url).toBe("/api/curso-completo/instructor/sessions");
    const input = JSON.parse(String(init.body));
    expect(input.course_id).toBe("curso");
    attempts.push(input);
    return Response.json({ session: { id: input.request_id } }, { status: 201 });
  }));
  render(<AgendaPlanner orgSlug="curso-completo" courseId="curso" topics={topics} completed={completed} />);
  const click = async (name: RegExp) => fireEvent.click(await screen.findByRole("button", { name }));
  await click(/Proponer calendario/);
  await click(/Aprobar calendario/);
  expect(attempts).toHaveLength(0);
  await click(/Confirmar programación de 24/);
  expect(await screen.findByText(/Agenda programada/)).toBeInTheDocument();
  expect(attempts.map(({ title, duration_minutes }) => ({ title, minutes: duration_minutes })))
    .toEqual(topics.map(({ title, minutes }) => ({ title, minutes })));
  expect(new Set(attempts.map(row => row.request_id)).size).toBe(24);
  for (let index = 1; index < attempts.length; index++) {
    const previous = attempts[index - 1];
    expect(Date.parse(attempts[index].starts_at)).toBeGreaterThanOrEqual(
      Date.parse(previous.starts_at) + previous.duration_minutes * 60000,
    );
  }
  expect(completed).toHaveBeenCalledOnce();
});
