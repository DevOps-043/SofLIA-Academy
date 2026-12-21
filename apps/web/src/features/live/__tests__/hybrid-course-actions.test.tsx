import { cleanup, render, screen } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, expect, it, vi } from "vitest";
import { InstructorCourseDetails } from "@/features/instructor/InstructorCourseDetails";
import { InstructorCourseCollection } from "@/features/instructor/workspace/InstructorCourseCollection";
import { InstructorCourseCard } from "@/features/instructor/workspace/InstructorCourseCard";
import { BookOpen } from "lucide-react";
import { attachCourseMedia } from "../services/course-media.service";
import type { LiveContext } from "../server";
import type { LiveCourse, LiveCatalog } from "../types";

vi.mock("server-only", () => ({}));
vi.mock("@/features/instructor/course-details/CourseOutline", () => ({ CourseOutline: () => null }));
const courseId = "10000000-0000-4000-8000-000000000001";
const publicationId = "10000000-0000-4000-8000-000000000002";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it.each([true, false])("gestión del curso y asignación según permisos administrativos %s", async isAdmin => {
  vi.stubGlobal("fetch", async (url: string) => Response.json(url.endsWith("/scheduling")
    ? { kind: "hybrid", courseId, publicationId, revision: 1, isAdmin, enabled: true, canSchedule: true,
        hasMoreSessions: false, templates: [], sessions: [] }
    : { course: { title: "Taller" }, modules: [] }));
  render(<SWRConfig value={{ provider: () => new Map() }}>
    <InstructorCourseDetails orgSlug="org" courseId={courseId} view="courses" />
  </SWRConfig>);
  expect(await screen.findByRole("link", { name: "Gestionar taller híbrido" }))
    .toHaveAttribute("href", `/org/instructor/hybrid?publication=${publicationId}`);
  expect(screen.getByRole("link", { name: "Alumnos y progreso" })).toHaveAttribute("href", `/org/instructor/statistics/${courseId}`);
  expect(Boolean(screen.queryByRole("link", { name: "Asignar alumnos" }))).toBe(isAdmin);
});

it("el catálogo conserva el título, la portada y la descripción del curso autorizado", async () => {
  const course: LiveCourse = { id: courseId, title: "Taller", instructor_id: null };
  const context = { db: { from: () => ({ select: () => ({ in: () => ({
    data: [{ ...course, description: "Descripción del taller", thumbnail_url: "/portada.png" }],
  }) }) }) } } as unknown as LiveContext;
  const result = await attachCourseMedia(context, { courses: [course], sessions: [] });
  expect(result.courses[0].thumbnail_url).toBe("/portada.png");
  render(<InstructorCourseCard course={result.courses[0]} href="/curso" toolLabel="Curso" toolIcon={BookOpen} ctaLabel="Abrir" caption="Academy" />);
  expect(screen.getByText("Descripción del taller")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Taller" })).toBeInTheDocument();
});

it.each([true, false])("Cursos muestra los accesos del curso según el permiso de asignación %s", isAdmin => {
  const catalog = { courses: [{ id: courseId, title: "Taller", instructor_id: null }], courseTotal: 1, isAdmin } as LiveCatalog;
  render(<InstructorCourseCollection orgSlug="org" view="courses" catalog={catalog} coursePage={0} onCoursePageChange={vi.fn()} />);
  expect(screen.getByRole("link", { name: "Alumnos y progreso" })).toHaveAttribute("href", `/org/instructor/statistics/${courseId}`);
  const assign = screen.queryByRole("link", { name: "Asignar alumnos" });
  if (isAdmin) expect(assign).toHaveAttribute("href", `/org/business-panel/courses/${courseId}`);
  else expect(assign).toBeNull();
});

it.each([true, false])("Alumnos conserva el taller y orienta según el rol administrativo %s", async isAdmin => {
  vi.stubGlobal("fetch", async (url: string) => Response.json(url.endsWith("/scheduling")
    ? { kind: "hybrid", courseId, publicationId, revision: 1, isAdmin, enabled: true, canSchedule: true,
        hasMoreSessions: false, templates: [], sessions: [] }
    : { course: { title: "Taller" }, learners: [], total: 0 }));
  render(<SWRConfig value={{ provider: () => new Map() }}>
    <InstructorCourseDetails orgSlug="org" courseId={courseId} view="statistics" />
  </SWRConfig>);
  expect(await screen.findByRole("link", { name: "Gestionar taller híbrido" }))
    .toHaveAttribute("href", `/org/instructor/hybrid?publication=${publicationId}`);
  expect(Boolean(screen.queryByRole("link", { name: "Asignar alumnos" }))).toBe(isAdmin);
  expect(Boolean(screen.queryByText(/Para agregar alumnos/))).toBe(!isAdmin);
});

it("un fallo de la guía permite reintentar sin ofrecer permisos ni un taller desconocido", async () => {
  vi.stubGlobal("fetch", async (url: string) => url.endsWith("/scheduling")
    ? Response.json({}, { status: 503 })
    : Response.json({ course: { title: "Taller" }, modules: [] }));
  render(<SWRConfig value={{ provider: () => new Map() }}>
    <InstructorCourseDetails orgSlug="org" courseId={courseId} view="courses" />
  </SWRConfig>);
  expect(await screen.findByRole("button", { name: "Reintentar" })).toBeEnabled();
  expect(screen.queryByRole("link", { name: "Asignar alumnos" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Gestionar taller híbrido" })).toBeNull();
});
