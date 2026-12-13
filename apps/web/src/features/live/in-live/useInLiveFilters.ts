"use client";

import { useMemo, useState } from "react";
import type { LiveSession } from "../types";

export type SessionTypeFilter = "all" | "meeting" | "webinar";
export type SessionViewMode = "grid" | "list";

const ALL_COURSES = "all";

function normalize(value: string | null | undefined): string {
  return (value ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

/**
 * Filtros locales sobre la página de sesiones ya cargada (máx. 20). El periodo y el alcance
 * (propias / organización) se resuelven en el servidor porque cambian la paginación.
 */
export function useInLiveFilters(sessions: LiveSession[]) {
  const [searchTerm, setSearchTerm] = useState("");
  const [courseId, setCourseId] = useState(ALL_COURSES);
  const [sessionType, setSessionType] = useState<SessionTypeFilter>("all");
  const [viewMode, setViewMode] = useState<SessionViewMode>("grid");

  const courseOptions = useMemo(() => {
    const titles = new Map<string, string>();
    for (const session of sessions) {
      if (session.course_title && !titles.has(session.course_id)) titles.set(session.course_id, session.course_title);
    }
    return [...titles].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [sessions]);

  const filteredSessions = useMemo(() => {
    const query = normalize(searchTerm.trim());
    return sessions.filter((session) => {
      const matchesCourse = courseId === ALL_COURSES || session.course_id === courseId;
      const matchesType = sessionType === "all" || (session.session_type ?? "meeting") === sessionType;
      const matchesSearch = !query || [session.title, session.description, session.course_title]
        .some((value) => normalize(value).includes(query));
      return matchesCourse && matchesType && matchesSearch;
    });
  }, [sessions, searchTerm, courseId, sessionType]);

  const hasActiveFilters = Boolean(searchTerm.trim()) || courseId !== ALL_COURSES || sessionType !== "all";

  function clearFilters() {
    setSearchTerm("");
    setCourseId(ALL_COURSES);
    setSessionType("all");
  }

  return {
    searchTerm, setSearchTerm,
    courseId, setCourseId,
    sessionType, setSessionType,
    viewMode, setViewMode,
    courseOptions, filteredSessions, hasActiveFilters, clearFilters,
    allCoursesValue: ALL_COURSES,
  };
}
