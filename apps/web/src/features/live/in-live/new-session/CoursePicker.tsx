"use client";

import Image from "next/image";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { BookOpen, Check, Search } from "lucide-react";
import type { LiveCourse } from "../../types";
import styles from "./NewSession.module.css";

/** A partir de este número de cursos se ofrece búsqueda dentro del selector. */
const SEARCH_THRESHOLD = 6;

interface CoursePickerProps {
  courses: LiveCourse[];
  value: string;
  disabled: boolean;
  onChange: (courseId: string) => void;
}

export function CoursePicker({ courses, value, disabled, onChange }: CoursePickerProps) {
  const { t } = useTranslation("instructor");
  const [query, setQuery] = useState("");
  const visibleCourses = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return courses;
    return courses.filter((course) => course.id === value || course.title.toLowerCase().includes(term));
  }, [courses, query, value]);

  return (
    <>
      {courses.length > SEARCH_THRESHOLD && (
        <label className={styles.courseSearch}>
          <span className="sr-only">{t("inLive.form.courseSearch", "Buscar curso")}</span>
          <Search aria-hidden="true" />
          <input
            type="search" className={styles.input} value={query} disabled={disabled}
            placeholder={t("inLive.form.courseSearch", "Buscar curso")}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      )}
      <div className={styles.courseGrid} role="radiogroup" aria-label={t("inLive.form.course", "Curso")}>
        {visibleCourses.map((course, index) => (
          <label key={course.id} className={styles.choice}>
            <input
              type="radio" name="course" value={course.id} required disabled={disabled}
              checked={value === course.id} onChange={() => onChange(course.id)}
            />
            <span className={styles.courseThumb} aria-hidden="true">
              {course.thumbnail_url
                ? <Image src={course.thumbnail_url} alt="" fill sizes="80px" priority={index < 4} />
                : <BookOpen />}
            </span>
            <span className={styles.choiceText}>{course.title}</span>
            <span className={styles.check} aria-hidden="true"><Check /></span>
          </label>
        ))}
      </div>
    </>
  );
}
