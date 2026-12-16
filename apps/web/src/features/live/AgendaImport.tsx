"use client";
import { useState } from "react";
import { z } from "zod";
import type { LiveCourse } from "./types";
import { AgendaPlanner } from "./AgendaPlanner";
import styles from "./Live.module.css";

import { agendaFile } from "./agenda-contract";
import { liveFetch } from "./client";
import useSWR from "swr";

export function AgendaImport({ courses, orgSlug, completed }: {
  courses: LiveCourse[]; orgSlug: string; completed: () => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const inbox = "/api/" + encodeURIComponent(orgSlug) + "/instructor/agendas";
  const { data, error: loadError, mutate } = useSWR<{ items: { artifact_id: string; revision: number; title: string }[] }>(open ? inbox : null, liveFetch);
  async function select(artifact: string, revision: number) {
    setReading(true);
    setError("");
    try {
      const result = await liveFetch<{ agenda: unknown }>(inbox + "?artifact=" + encodeURIComponent(artifact) + "&revision=" + revision);
      setAgenda(agendaFile.parse(result.agenda));
    } catch {
      setError("No se pudo abrir esa revisión. Actualiza las agendas e inténtalo de nuevo.");
    } finally { setReading(false); }
  }
  const [courseId, setCourseId] = useState("");
  const [agenda, setAgenda] = useState<z.infer<typeof agendaFile>>();
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  async function read(file: File) {
    setReading(true);
    setError("");
    try {
      if (file.size > 512000) throw new Error();
      setAgenda(agendaFile.parse(JSON.parse(await file.text())));
    } catch { setError("Selecciona una agenda JSON de Architect con hasta 24 sesiones y 500 KB."); }
    finally { setReading(false); }
  }
  return <details className={styles.panel} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Programar un curso síncrono desde Architect</summary>
    <p>Selecciona el curso y una agenda recibida o carga el archivo JSON de Entrega. Para un curso híbrido usa Talleres híbridos.</p>
    <label>Curso de destino<select className={styles.input} value={courseId} disabled={!!agenda || reading} onChange={e => setCourseId(e.target.value)}>
      <option value="">Elige un curso</option>
      {courses.map(course => <option key={course.id} value={course.id}>{course.title}</option>)}
    </select></label>
    {!agenda && <div className={styles.toolbar}>
      <button type="button" className={styles.secondary} onClick={() => void mutate()}>Actualizar agendas</button>
      {loadError && <p role="alert">No se pudieron consultar las agendas recibidas.</p>}
      {data?.items.map(item => <button type="button" key={item.artifact_id} disabled={!courseId || reading} className={styles.secondary}
        onClick={() => void select(item.artifact_id, item.revision)}>{item.title} · Revisión {item.revision}</button>)}
    </div>}
    {!agenda && <label>Agenda de Architect<input className={styles.input} type="file" accept=".json" disabled={!courseId || reading}
      onChange={e => { const file = e.target.files?.[0]; if (file) void read(file); e.target.value = ""; }} /></label>}
    {error && <p role="alert">{error}</p>}
    {agenda && <>
      <AgendaPlanner orgSlug={orgSlug} topics={agenda.sessions} completed={completed} courseId={courseId} />
      <button type="button" className={styles.secondary} onClick={() => {
        if (window.confirm("¿Cerrar esta propuesta? Las sesiones ya programadas permanecerán en In Live.")) setAgenda(undefined);
      }}>Cerrar propuesta</button>
    </>}
  </details>;
}
