import type { ownCourseContent, ownCourseLearners, ownCourseReviews } from "../course.service";

export type CourseContent = Awaited<ReturnType<typeof ownCourseContent>>;
export type CourseLearners = Awaited<ReturnType<typeof ownCourseLearners>>;
export type CourseReviews = Awaited<ReturnType<typeof ownCourseReviews>>;
export type CourseLearner = CourseLearners["learners"][number];
export type CourseDetailsView = "courses" | "statistics" | "reviews" | "messages";

/** Tamaño de página de alumnos y reseñas en el servidor. */
export const COURSE_DETAIL_PAGE_SIZE = 25;

export function learnerName(learner: CourseLearner): string {
  return learner.users?.display_name
    || [learner.users?.first_name, learner.users?.last_name].filter(Boolean).join(" ")
    || "Alumno";
}

export function learnerInitials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "A";
}
