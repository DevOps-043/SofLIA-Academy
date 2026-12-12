"use client";

import { useState, type FormEvent } from "react";
import useSWR from "swr";
import { liveFetch } from "./client";
import { audienceDirectorySchema, type AudienceDirectory, type AudienceUpdate } from "./session-audience.contract";
import styles from "./Live.module.css";

type Option = AudienceDirectory["users"][number];
type Draft = { mode: AudienceUpdate["mode"]; revision: number; users: Option[]; teams: Option[] };
const options = [
  ["course", "Usuarios con el curso asignado"],
  ["organization", "Todos los miembros activos de la organización"],
  ["selected", "Usuarios y equipos seleccionados"],
] as const;

function savedOptions(ids: string[], names: Option[], unavailable: string): Option[] {
  const labels = new Map(names.map(({ id, name }) => [id, name]));
  return ids.map(id => ({ id, name: labels.get(id) ?? unavailable }));
}

function readDraft(saved: AudienceDirectory): Draft {
  return {
    mode: saved.mode,
    revision: saved.revision,
    users: savedOptions(saved.user_ids, saved.selected_users, "Usuario no disponible"),
    teams: savedOptions(saved.team_ids, saved.selected_teams, "Equipo no disponible"),
  };
}

function Selection({ title, choices, selected, onChange, disabled, limit }: {
  title: string; choices: Option[]; selected: Option[]; disabled: boolean; limit: number;
  onChange: (value: Option[]) => void;
}) {
  const visible = Array.from(new Map([...selected, ...choices].map(item => [item.id, item])).values());
  const checked = new Set(selected.map(item => item.id));
  return <fieldset className={styles.audienceChoices} disabled={disabled}>
    <legend>{title} ({selected.length})</legend>
    {!visible.length && <p className={styles.muted}>Sin resultados.</p>}
    {visible.map(item => <label key={item.id}>
      <input type="checkbox" checked={checked.has(item.id)} disabled={!checked.has(item.id) && selected.length >= limit}
        onChange={event => onChange(event.target.checked ? [...selected, item] : selected.filter(value => value.id !== item.id))} />
      {item.name}
    </label>)}
  </fieldset>;
}

async function fetchDirectory(url: string): Promise<AudienceDirectory> {
  const result = audienceDirectorySchema.safeParse(await liveFetch<unknown>(url));
  if (!result.success) throw new Error("Academy devolvió una lista de participantes incompatible.");
  return result.data;
}

export function SessionAudiencePanel({ endpoint }: { endpoint: string }) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [draft, setDraft] = useState<Draft>();
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState("");
  const url = endpoint + "/audience";
  const params = new URLSearchParams({ q: query, page: String(page) });
  const { data, error, isValidating, mutate } = useSWR<AudienceDirectory>(url + "?" + params, fetchDirectory, { keepPreviousData: true });
  const current = draft ?? (data ? readDraft(data) : undefined);
  const canEdit = !!data && !data.closed && !error && !saving;

  function searchDirectory(event: FormEvent) {
    event.preventDefault();
    setQuery(search.trim());
    setPage(0);
  }

  async function save() {
    if (!current || !canEdit || !draft) return;
    setSaving(true);
    setFailure("");
    setNotice("");
    try {
      const selected = current.mode === "selected";
      const payload: AudienceUpdate = {
        mode: current.mode, revision: current.revision,
        user_ids: selected ? current.users.map(item => item.id) : [],
        team_ids: selected ? current.teams.map(item => item.id) : [],
      };
      const result = await liveFetch<{ revision: number }>(url, payload, "PUT");
      setDraft(undefined);
      await mutate(previous => previous && {
        ...previous, ...payload, revision: result.revision,
        selected_users: selected ? current.users : [], selected_teams: selected ? current.teams : [],
      }, { revalidate: true });
      setNotice("Acceso a la sesión actualizado.");
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "No se pudo guardar el acceso.");
    } finally {
      setSaving(false);
    }
  }

  return <section className={styles.panel} aria-labelledby="session-audience-title">
    <h2 id="session-audience-title">Quién puede ingresar</h2>
    <p className={styles.muted}>El acceso se aplica a esta sesión. Los miembros activos de los equipos seleccionados pueden entrar con su propia cuenta.</p>
    {!current && !error && <p role="status">Cargando participantes…</p>}
    {error && <div role="alert">{error.message} <button type="button" className={styles.secondary} onClick={() => void mutate()}>Reintentar</button></div>}
    {current && <>
      <label className={styles.audienceMode}>Acceso a la sesión
        <select className={styles.input} value={current.mode} disabled={!canEdit}
          onChange={event => setDraft({ ...current, mode: event.target.value as Draft["mode"] })}>
          {options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {current.mode === "selected" && <>
        <form onSubmit={searchDirectory} className={styles.actions}>
          <input type="search" className={styles.input} aria-label="Buscar usuarios o equipos" maxLength={120}
            value={search} onChange={event => setSearch(event.target.value)} />
          <button type="submit" className={styles.secondary}>Buscar</button>
        </form>
        <div className={styles.audienceGrid} aria-busy={isValidating}>
          <Selection title="Usuarios" choices={data?.users ?? []} selected={current.users}
            disabled={!canEdit || isValidating} limit={500} onChange={users => setDraft({ ...current, users })} />
          <Selection title="Equipos" choices={data?.teams ?? []} selected={current.teams}
            disabled={!canEdit || isValidating} limit={100} onChange={teams => setDraft({ ...current, teams })} />
        </div>
        {(page > 0 || data?.has_more) && <div className={styles.actions}>
          <button type="button" className={styles.secondary} disabled={isValidating || page === 0}
            onClick={() => setPage(value => value - 1)}>Anterior</button>
          <button type="button" className={styles.secondary} disabled={isValidating || !data?.has_more || page >= 10000}
            onClick={() => setPage(value => value + 1)}>Siguiente</button>
        </div>}
      </>}
      {data?.closed && <p className={styles.muted}>La sesión está cerrada.</p>}
      {failure && <p role="alert" className={styles.error}>{failure}</p>}
      {notice && <p role="status" className={styles.notice}>{notice}</p>}
      {!data?.closed && <div className={styles.actions}>
        <button type="button" className={styles.button} disabled={!canEdit || !draft} onClick={() => void save()}>
          {saving ? "Guardando…" : "Guardar acceso"}
        </button>
        {draft && <button type="button" className={styles.secondary} disabled={saving}
          onClick={() => { setDraft(undefined); setFailure(""); setNotice(""); void mutate(); }}>Descartar cambios y actualizar</button>}
      </div>}
    </>}
  </section>;
}
