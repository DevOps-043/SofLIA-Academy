import "server-only";
import type { LiveContext } from "../server";
import type { LiveCourse, LiveSession } from "../types";
import { logger } from "@/lib/utils/logger";

interface CourseMedia {
  title: string;
  description: string | null;
  thumbnail_url: string | null;
}

/**
 * Lee título e imagen de los cursos referenciados en un solo query (máx. 20 sesiones + 50 cursos
 * por página del catálogo). La imagen es decorativa: si la lectura falla, la agenda se sirve sin ella.
 */
async function readCourseMedia(context: LiveContext, courseIds: string[]): Promise<Map<string, CourseMedia>> {
  const media = new Map<string, CourseMedia>();
  const uniqueIds = [...new Set(courseIds.filter(Boolean))];
  if (!uniqueIds.length) return media;
  const result = await context.db.from("courses").select("id,title,thumbnail_url,description").in("id", uniqueIds);
  if (result.error) {
    logger.warn("No se pudo leer la imagen de los cursos de In Live", { dbError: result.error.message });
    return media;
  }
  for (const course of result.data ?? []) {
    media.set(course.id, { title: course.title, description: course.description?.slice(0, 400) ?? null, thumbnail_url: course.thumbnail_url ?? null });
  }
  return media;
}

export async function attachCourseMedia<T extends { sessions: LiveSession[]; courses?: LiveCourse[] }>(
  context: LiveContext,
  catalog: T,
): Promise<T> {
  const sessions = catalog.sessions ?? [];
  const courses = catalog.courses ?? [];
  const media = await readCourseMedia(context, [
    ...sessions.map((session) => session.course_id),
    ...courses.map((course) => course.id),
  ]);
  return {
    ...catalog,
    sessions: sessions.map((session) => withSessionMedia(session, media.get(session.course_id))),
    ...(catalog.courses ? { courses: courses.map((course) => ({ ...course, description: media.get(course.id)?.description ?? course.description ?? null, thumbnail_url: media.get(course.id)?.thumbnail_url ?? course.thumbnail_url ?? null })) } : {}),
  };
}

export async function attachSessionCourseMedia(context: LiveContext, session: LiveSession): Promise<LiveSession> {
  const media = await readCourseMedia(context, [session.course_id]);
  return withSessionMedia(session, media.get(session.course_id));
}

function withSessionMedia(session: LiveSession, media: CourseMedia | undefined): LiveSession {
  return { ...session, course_title: media?.title ?? null, course_thumbnail_url: media?.thumbnail_url ?? null };
}
