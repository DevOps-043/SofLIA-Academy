import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InstructorCourseDetails } from "./InstructorCourseDetails";
import { HybridPublicationWorkspace } from "@/features/live/HybridPublicationWorkspace";
import fixture from "@/lib/course-import/contracts/fixtures/hybrid-package-v2.json";

vi.mock("./course-details/CourseOutline", () => ({ CourseOutline: () => null }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));

const orgSlug = "soflia";
const courseId = "33ed1af1-cb0f-4ceb-8339-bdbda31c95e6";
const publicationId = fixture.source.publication_id;
const title = "IA en la educación: diseña una actividad de aula";
const endpoint = `/api/${orgSlug}/instructor/courses/${courseId}`;
const inbox = `/api/${orgSlug}/business/hybrid-publications`;
const guide = {
  kind: "hybrid", courseId, publicationId, revision: 1, enabled: true,
  isAdmin: false, canSchedule: false, hasMoreSessions: false, templates: [], sessions: [],
};
const publication = { ...fixture, course: { ...fixture.course, title } };

function renderView(element: React.JSX.Element) {
  return render(<SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
    {element}
  </SWRConfig>);
}

function mockRequests(scheduling: unknown, status = 200) {
  const fetcher = vi.fn(async (url: string) => {
    if (url === endpoint + "/scheduling") return Response.json(scheduling, { status });
    if (url === inbox) return Response.json({
      publications: [{ publication_id: publicationId, title, revision: 1, status: "APPROVED" }],
    });
    if (url === `${inbox}/${publicationId}`) return Response.json({
      publication: publication, status: "APPROVED", sessions: [], courseId, canReview: false,
      canSchedule: false, canActivate: false,
    });
    return Response.json(url.includes("view=statistics")
      ? { course: { title }, total: 0, learners: [] }
      : { course: { title }, modules: [] });
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("gestión del taller desde Mis cursos", () => {
  it("abre la revisión vinculada al curso del instructor sin ofrecer asignación", async () => {
    const fetcher = mockRequests(guide);
    const view = renderView(<InstructorCourseDetails orgSlug={orgSlug} courseId={courseId} view="courses" />);
    const manage = await screen.findByRole("link", { name: "Gestionar taller híbrido" });
    expect(manage).toHaveAttribute("href", `/${orgSlug}/instructor/hybrid?publication=${publicationId}`);
    expect(screen.getByRole("link", { name: "Alumnos y progreso" }))
      .toHaveAttribute("href", `/${orgSlug}/instructor/statistics/${courseId}`);
    expect(screen.queryByRole("link", { name: "Asignar alumnos" })).not.toBeInTheDocument();

    window.history.replaceState(null, "", manage.getAttribute("href"));
    view.unmount();
    renderView(<HybridPublicationWorkspace orgSlug={orgSlug} />);
    expect(await screen.findByRole("heading", { name: title })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /IA en la educación/, pressed: true })).toHaveAttribute("aria-pressed", "true");
    expect(fetcher).toHaveBeenCalledWith(`${inbox}/${publicationId}`, { cache: "no-store" });
  });

  it.each(["courses", "statistics"] as const)("ofrece a administración la asignación desde %s", async view => {
    mockRequests({ ...guide, isAdmin: true });
    renderView(<InstructorCourseDetails orgSlug={orgSlug} courseId={courseId} view={view} />);
    expect(await screen.findByRole("link", { name: "Asignar alumnos" }))
      .toHaveAttribute("href", `/${orgSlug}/business-panel/courses/${courseId}`);
    expect(screen.getByRole("link", { name: "Gestionar taller híbrido" })).toBeInTheDocument();
    expect(screen.queryByText(/Para agregar alumnos, solicita/)).not.toBeInTheDocument();
  });

  it("en estadísticas, orienta al instructor a administración para que asigne los alumnos", async () => {
    mockRequests(guide);
    renderView(<InstructorCourseDetails orgSlug={orgSlug} courseId={courseId} view="statistics" />);
    await screen.findByRole("link", { name: "Gestionar taller híbrido" });
    expect(screen.queryByRole("link", { name: "Asignar alumnos" })).not.toBeInTheDocument();
    expect(screen.getByText(/Para agregar alumnos, solicita/)).toBeInTheDocument();
  });

  it.each([
    ["un curso estándar", { kind: "standard", courseId }, 200],
    ["un taller inhabilitado", { ...guide, enabled: false, isAdmin: true }, 200],
    ["un taller sin publicación aprobada", { ...guide, publicationId: null, isAdmin: true }, 200],
    ["una respuesta para otro curso", { ...guide, courseId: "20000000-0000-4000-8000-000000000001", isAdmin: true }, 200],
    ["una respuesta sin autorización", { error: "Sin acceso" }, 403],
  ])("mantiene el acceso a alumnos sin mostrar acciones híbridas para %s", async (_label, scheduling, status) => {
    const fetcher = mockRequests(scheduling, status);
    renderView(<InstructorCourseDetails orgSlug={orgSlug} courseId={courseId} view="courses" />);
    await screen.findByRole("heading", { name: title });
    await waitFor(() => expect(fetcher).toHaveBeenCalledWith(endpoint + "/scheduling", { cache: "no-store" }));
    expect(screen.getByRole("link", { name: "Alumnos y progreso" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Gestionar taller híbrido" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Asignar alumnos" })).not.toBeInTheDocument();
  });
});
