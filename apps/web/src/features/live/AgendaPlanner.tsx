"use client";

import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { liveFetch } from "./client";
import { clock, dayMs, horizon, isoDay, proposeDates, reviewDates, type Availability, type Choice, type Preferences, type Topic } from "./agenda-planner";
import styles from "./Live.module.css";
import type { LiveSession } from "./types";

type Props = { orgSlug: string; topics: Topic[]; completed: () => Promise<unknown> } &
  ({ hybridEndpoint: string; courseId?: never } | { hybridEndpoint?: never; courseId: string });
type Saved = { sessionId: string; startsAt: string };
const weekdays = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

export function AgendaPlanner({ orgSlug, topics, completed, courseId, hybridEndpoint }: Props) {
  const base = "/api/" + encodeURIComponent(orgSlug) + "/instructor";
  const [prefs, setPrefs] = useState<Preferences>(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const today = Date.parse(clock(zone).display(Date.now()).slice(0, 10));
    return { first: isoDay(today + dayMs), last: isoDay(today + 100 * dayMs), time: "18:00", days: [2, 4], skip: [], zone };
  });
  const [provider, setProvider] = useState("");
  const [invite, setInvite] = useState(false);
  const [exclude, setExclude] = useState("");
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [availability, setAvailability] = useState<Availability>();
  const [saved, setSaved] = useState<Record<string, Saved>>({});
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const requests = useRef(new Map<string, string>());
  const active = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const { data } = useSWR<{ connected: string[] }>(base + "/calendar", liveFetch);
  const list = topics.map(t => ({ ...t, scheduled: t.scheduled ?? saved[t.id]?.startsAt }));
  const remaining = list.filter(t => !t.scheduled).length;
  const rows = reviewDates(list, prefs, availability?.busy ?? [], choices, Date.now());
  function reset(patch: Partial<Preferences>) {
    setPrefs({ ...prefs, ...patch });
    setAvailability(undefined);
    setConfirm(false);
    setError("");
    setNotice("");
  }
  async function run(action: "preview" | "approve") {
    if (active.current || (action === "approve" && !confirm)) return;
    active.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    setConfirm(false);
    let count = 0;
    const warnings: string[] = [];
    try {
      const current = await liveFetch<Availability>(base + "/availability", { ...horizon(prefs), provider: provider || undefined });
      setAvailability(current);
      if (action === "preview") {
        const dates = proposeDates(list, prefs, current.busy, choices, Date.now());
        const original = proposeDates(list, prefs, [], choices, Date.now());
        const moved = list.filter(t => !t.scheduled && dates[t.id].local !== original[t.id].local).length;
        if (moved) setNotice("Por horarios ocupados se ajustaron " + moved + " fechas. Revisa la propuesta.");
        setChoices(dates);
        return;
      }
      const checked = reviewDates(list, prefs, current.busy, choices, Date.now());
      if (checked.some(row => row.error)) throw new Error("Cambió la disponibilidad. Revisa las fechas marcadas antes de aprobar.");
      for (const { topic, start } of checked) {
        if (!mounted.current) break;
        if (topic.scheduled) continue;
        const startsAt = new Date(start).toISOString();
        const key = topic.id + ":" + startsAt;
        const requestId = requests.current.get(key) ?? crypto.randomUUID();
        requests.current.set(key, requestId);
        setNotice("Programando " + (count + 1) + " de " + remaining + " · " + topic.title);
        const result = await liveFetch<{ session: LiveSession; deliveryError?: string }>(hybridEndpoint ?? base + "/sessions",
          hybridEndpoint ? { templateId: topic.id, startsAt, requestId } : {
            course_id: courseId, title: topic.title, description: topic.description ?? "", duration_minutes: topic.minutes,
            request_id: requestId, starts_at: startsAt, session_type: "meeting",
          });
        if (!result.session?.id) throw new Error("Revisa la sesión en In Live antes de reintentar.");
        const sessionId = result.session.id;
        setSaved(previous => ({ ...previous, [topic.id]: { sessionId, startsAt } }));
        count++;
        if (result.deliveryError) warnings.push(topic.title + " · " + result.deliveryError);
        if (invite && provider) {
          try { await liveFetch(base + "/sessions/" + sessionId + "/delivery", { type: "invite", provider }); }
          catch { warnings.push(topic.title + " · Revisa la invitación desde el detalle de la sesión."); }
        }
      }
      setNotice("Agenda programada. Consulta tus sesiones en In Live.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "No se pudo completar la operación.");
      setNotice(count ? count + " sesiones confirmadas. Reintenta solo las pendientes." : "");
    } finally {
      if (count && mounted.current) await completed().catch(() => warnings.push("Actualiza In Live para ver las sesiones."));
      if (warnings.length) setError(message => [message, ...warnings].filter(Boolean).join(" "));
      setBusy(false);
      active.current = false;
    }
  }
  return <section className={styles.panel} aria-label="Agenda inteligente" aria-busy={busy}>
    <h3 className={styles.sectionTitle}>Agenda inteligente · {topics.length} sesiones</h3>
    {remaining > 0 ? <p>Se mantiene el orden del curso. Las fechas editadas quedan protegidas al recalcular.</p>
      : <p>Las sesiones ya están programadas. Zona · {prefs.zone}</p>}
    {!remaining && <ol>{list.map(t => <li key={t.id}>{t.title} · {clock(prefs.zone).display(Date.parse(t.scheduled!)).replace("T", " ")}</li>)}</ol>}
    {remaining > 0 && <fieldset disabled={busy} className={styles.form} style={{ minWidth: 0, border: 0, padding: 0 }}>
      <div className={styles.toolbar}>
        <label>Desde<input className={styles.input} type="date" value={prefs.first} onChange={e => reset({ first: e.target.value })} /></label>
        <label>Hasta<input className={styles.input} type="date" value={prefs.last} onChange={e => reset({ last: e.target.value })} /></label>
        <label>Hora de inicio<input className={styles.input} type="time" value={prefs.time} onChange={e => reset({ time: e.target.value })} /></label>
      </div>
      <label>Zona horaria<select className={styles.input} value={prefs.zone} disabled={list.some(t => !t.scheduled && choices[t.id]?.locked)}
        onChange={e => reset({ zone: e.target.value })}>
        {[...new Set([prefs.zone, "UTC", ...(Intl.supportedValuesOf?.("timeZone") ?? [])])].map(zone => <option key={zone}>{zone}</option>)}
      </select></label>
      <div className={styles.toolbar} role="group" aria-label="Días de clase">{weekdays.map((label, day) =>
        <label key={label} className={styles.option}><input type="checkbox" checked={prefs.days.includes(day)}
          onChange={e => reset({ days: e.target.checked ? [...prefs.days, day] : prefs.days.filter(d => d !== day) })} />{label}</label>)}</div>
      <div className={styles.toolbar}>
        <label>Festivo o fecha excluida<input className={styles.input} type="date" value={exclude} onChange={e => setExclude(e.target.value)} /></label>
        <button type="button" className={styles.secondary} disabled={!exclude || prefs.skip.includes(exclude)}
          onClick={() => { reset({ skip: [...prefs.skip, exclude] }); setExclude(""); }}>Excluir fecha</button>
        {prefs.skip.map(date => <button type="button" className={styles.secondary} key={date} onClick={() => reset({ skip: prefs.skip.filter(d => d !== date) })}>Restaurar {date}</button>)}
      </div>
      <label>Disponibilidad del instructor<select className={styles.input} value={provider}
        onChange={e => { setProvider(e.target.value); setInvite(false); reset({}); }}>
        <option value="">Solo SofLIA · calendario externo sin verificar</option>
        {data?.connected?.map(item => <option key={item} value={item}>SofLIA + {item === "google" ? "Google Calendar" : "Outlook"}</option>)}
      </select></label>
      <button type="button" className={styles.secondary} onClick={() => void run("preview")}>
        {availability ? "Resolver conflictos y recalcular fechas libres" : "Proponer calendario completo"}
      </button>
      {availability && <>
        <p>{availability.verified ? "Calendario principal consultado." : "Disponibilidad externa sin verificar."} La disponibilidad de alumnos no se consulta. Zona · {prefs.zone}</p>
        {rows.map(({ topic, error }, i) => {
          const choice = choices[topic.id];
          if (topic.scheduled) return <p key={topic.id}>{i + 1}. {topic.title} · Programada · {clock(prefs.zone).display(Date.parse(topic.scheduled))}</p>;
          function update(patch: Partial<Choice>) {
            setChoices({ ...choices, [topic.id]: { ...choice, ...patch } });
            setConfirm(false);
          }
          return <div key={topic.id} className={styles.panel}>
            <label>{i + 1}. {topic.title} · {topic.minutes} min
              <input type="datetime-local" className={styles.input} value={choice?.local ?? ""} aria-invalid={!!error}
                onChange={e => update({ local: e.target.value, locked: !!e.target.value })} />
            </label>
            <label className={styles.option}><input type="checkbox" disabled={!choice?.local} checked={!!choice?.locked}
              onChange={e => update({ locked: e.target.checked })} />Proteger fecha</label>
            {error && <p className={styles.error} role="alert">{error}</p>}
            {error && choice?.locked && <button type="button" className={styles.secondary} onClick={() => {
              const alternative = proposeDates(list, prefs, availability.busy, { ...choices, [topic.id]: { ...choice, locked: false } }, Date.now());
              setChoices(alternative);
              setConfirm(false);
            }}>Buscar otra fecha y ajustar las siguientes sin proteger</button>}
          </div>;
        })}
        {provider && <label className={styles.option}><input type="checkbox" checked={invite}
          onChange={e => { setInvite(e.target.checked); setConfirm(false); }} />Enviar invitaciones de calendario a los participantes asignados</label>}
        {courseId && <p>Los participantes recibirán una notificación en SofLIA al programar.</p>}
        {confirm ? <div className={styles.toolbar}>
          <button type="button" className={styles.button} onClick={() => void run("approve")}>Confirmar programación de {remaining} sesiones{invite ? " y enviar invitaciones" : ""}</button>
          <button type="button" className={styles.secondary} onClick={() => setConfirm(false)}>Volver</button>
        </div> : <button type="button" className={styles.button} disabled={rows.some(row => row.error)}
          onClick={() => setConfirm(true)}>Aprobar calendario</button>}
      </>}
    </fieldset>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
  </section>;
}
