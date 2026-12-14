import 'server-only';
import { checked, type LiveContext } from './server';

export type LiveCourseOutline = {
  id: string;
  title: string;
  description: string;
  lessons: { id: string; title: string; published: boolean }[];
};

type ModuleRow = {
  module_order_index: number | null;
  course_lessons: { lesson_id: string; lesson_title: string; lesson_order_index: number | null; is_published: boolean | null }[] | null;
};

/**
 * Curso vinculado a la sesión con sus lecciones en orden de módulo y lección.
 * El curso siempre proviene de `live_sessions.course_id`, nunca del cliente.
 */
export async function readLiveCourseOutline(db: LiveContext['db'], courseId: string): Promise<LiveCourseOutline | null> {
  const [course, modules] = await Promise.all([
    db.from('courses').select('id,title,description').eq('id', courseId).maybeSingle(),
    db.from('course_modules')
      .select('module_order_index,course_lessons(lesson_id,lesson_title,lesson_order_index,is_published)')
      .eq('course_id', courseId),
  ]);
  const row = checked(course) as { id: string; title: string; description: string | null } | null;
  if (!row) return null;
  const lessons = ((checked(modules) ?? []) as unknown as ModuleRow[])
    .flatMap(module => (module.course_lessons ?? []).map(lesson => ({
      id: lesson.lesson_id,
      title: lesson.lesson_title,
      published: lesson.is_published ?? true,
      moduleOrder: module.module_order_index ?? 0,
      order: lesson.lesson_order_index ?? 0,
    })))
    .sort((left, right) => left.moduleOrder - right.moduleOrder || left.order - right.order)
    .map(({ id, title, published }) => ({ id, title, published }));
  return { id: row.id, title: row.title, description: row.description ?? '', lessons };
}
