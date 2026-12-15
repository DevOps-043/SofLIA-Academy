"use client";

import { useState } from "react";
import { CirclePlay, X } from "lucide-react";
import useSWR from "swr";
import { z } from "zod";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { RecordingPlayer } from "./RecordingPlayer";
import styles from "../Live.module.css";
import widget from "../in-live/LiveWidget.module.css";

const catalog = z.object({
  user_id: z.string().uuid(),
  more: z.boolean(),
  items: z.array(z.object({
    run_id: z.string().uuid(),
    session_id: z.string().uuid(),
    title: z.string(),
    starts_at: z.string().datetime({ offset: true }),
    duration_seconds: z.number().positive(),
  })).max(6),
});

export function DashboardRecordings({ orgSlug }: { orgSlug: string }) {
  const { user } = useAuth();
  return user?.id ? <Catalog key={orgSlug + user.id} orgSlug={orgSlug} userId={user.id} /> : null;
}

function Catalog({ orgSlug, userId }: { orgSlug: string; userId: string }) {
  const [page, setPage] = useState(0);
  const [playing, setPlaying] = useState("");
  const endpoint = `/api/${orgSlug}/live/recordings?page=${page}`;
  const { data, error, mutate } = useSWR([endpoint, userId], async () => {
    const response = await fetch(endpoint, {
      cache: "no-store", redirect: "error", headers: { "x-soflia-actor": userId },
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error();
    const result = catalog.parse(await response.json());
    if (result.user_id !== userId) throw new Error();
    return result;
  }, { refreshInterval: 60000, errorRetryCount: 2 });
  if (!error && (!data || (!page && !data.items.length))) return null;

  function navigate(next: number) {
    setPlaying("");
    setPage(next);
  }

  return (
    <section className={`${styles.widget} ${widget.widget}`} aria-labelledby="recorded-sessions">
      <header>
        <p className={widget.eyebrow}><CirclePlay aria-hidden /> In Live</p>
        <h2 id="recorded-sessions" className={widget.title}>Grabaciones de sesiones</h2>
        <p className={widget.meta}>Sesiones compartidas con tu organización</p>
      </header>
      {error ? <p role="alert">No pudimos consultar las grabaciones.{" "}
        <button className={styles.secondary} onClick={() => void mutate()}>Reintentar</button>
      </p> : <div className={styles.grid}>
        {data?.items.map(item => {
          const active = playing === item.run_id;
          return (
            <article key={item.run_id} className={`${styles.panel} ${styles.recordings}`} style={active ? { gridColumn: "1 / -1" } : undefined}>
              <h3 className={styles.sectionTitle}>{item.title}</h3>
              <p className={styles.muted}>
                {new Date(item.starts_at).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" })}
                {" · "}{Math.ceil(item.duration_seconds / 60)} min
              </p>
              <button className={widget.action} aria-expanded={active}
                onClick={() => setPlaying(active ? "" : item.run_id)}>
                {active ? <X size={18} aria-hidden /> : <CirclePlay size={18} aria-hidden />}
                {active ? "Cerrar reproductor" : "Ver grabación"}
              </button>
              {active && <RecordingPlayer dashboard userId={userId} runId={item.run_id}
                endpoint={`/api/${orgSlug}/live/${item.session_id}/recordings`} />}
            </article>
          );
        })}
      </div>}
      {(page > 0 || data?.more) && <div className={styles.actions}>
        <button className={styles.secondary} disabled={!page} onClick={() => navigate(page - 1)}>Anteriores</button>
        <button className={styles.secondary} disabled={!data?.more} onClick={() => navigate(page + 1)}>Siguientes</button>
      </div>}
    </section>
  );
}
