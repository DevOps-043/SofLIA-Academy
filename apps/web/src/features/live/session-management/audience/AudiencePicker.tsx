"use client";

import { Search, UserRound, UsersRound, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/shared/utils/cn";
import { AUDIENCE_TEAM_LIMIT, AUDIENCE_USER_LIMIT, type AudienceOption, type SessionAudienceState } from "./useSessionAudience";
import styles from "../SessionManagement.module.css";

interface OptionListProps {
  title: string;
  choices: AudienceOption[];
  selected: AudienceOption[];
  limit: number;
  disabled: boolean;
  onChange: (value: AudienceOption[]) => void;
}

function OptionList({ title, choices, selected, limit, disabled, onChange }: OptionListProps) {
  const { t } = useTranslation("instructor");
  const checked = new Set(selected.map(item => item.id));
  return <fieldset className={styles.options} disabled={disabled}>
    <legend>{title}</legend>
    {!choices.length && <p className={styles.hint}>{t("sessionAudience.noResults")}</p>}
    {choices.map(item => <label key={item.id} className={styles.option}>
      <input type="checkbox" checked={checked.has(item.id)} disabled={!checked.has(item.id) && selected.length >= limit}
        onChange={event => onChange(event.target.checked ? [...selected, item] : selected.filter(value => value.id !== item.id))} />
      <span>{item.name}</span>
    </label>)}
  </fieldset>;
}

/** Directorio paginado de la organización para elegir usuarios y equipos con acceso. */
export function AudiencePicker({ audience }: { audience: SessionAudienceState }) {
  const { t } = useTranslation("instructor");
  const { current, canEdit, directory, directorySearch: search, setUsers, setTeams } = audience;
  if (!current) return null;
  const busy = !canEdit || directory.isValidating;
  const chips = [
    ...current.users.map(item => ({ ...item, kind: "user" as const })),
    ...current.teams.map(item => ({ ...item, kind: "team" as const })),
  ];
  const remove = (chip: (typeof chips)[number]) => chip.kind === "user"
    ? setUsers(current.users.filter(item => item.id !== chip.id))
    : setTeams(current.teams.filter(item => item.id !== chip.id));

  return <div className={styles.block}>
    <p className={styles.sectionLabel}>{t("sessionAudience.pickerTitle")}</p>

    <div className={styles.block}>
      <p className={styles.hint}>{t("sessionAudience.selectedTitle")}</p>
      {chips.length ? <ul className={styles.chips}>
        {chips.map(chip => <li key={`${chip.kind}:${chip.id}`} className={styles.chip}>
          {chip.kind === "user" ? <UserRound aria-hidden="true" /> : <UsersRound aria-hidden="true" />}
          <span>{chip.name}</span>
          <button type="button" disabled={!canEdit} onClick={() => remove(chip)}
            aria-label={t("sessionAudience.remove", { name: chip.name })}><X aria-hidden="true" /></button>
        </li>)}
      </ul> : <p className={cn(styles.message, styles.messageInfo)}>{t("sessionAudience.noneSelected")}</p>}
    </div>

    <form onSubmit={search.submit} className={styles.search} role="search">
      <input type="search" className={styles.input} aria-label={t("sessionAudience.searchLabel")} maxLength={120}
        placeholder={t("sessionAudience.searchPlaceholder")} value={search.term} onChange={event => search.setTerm(event.target.value)} />
      <button type="submit" className={styles.button}><Search aria-hidden="true" /> {t("sessionAudience.search")}</button>
    </form>

    <div className={styles.columns} aria-busy={directory.isValidating}>
      <OptionList title={t("sessionAudience.users")} choices={directory.data?.users ?? []} selected={current.users}
        limit={AUDIENCE_USER_LIMIT} disabled={busy} onChange={setUsers} />
      <OptionList title={t("sessionAudience.teams")} choices={directory.data?.teams ?? []} selected={current.teams}
        limit={AUDIENCE_TEAM_LIMIT} disabled={busy} onChange={setTeams} />
    </div>

    {(search.page > 0 || directory.data?.has_more) && <nav className={styles.actions} aria-label={t("sessionAudience.pages")}>
      <button type="button" className={styles.button} disabled={directory.isValidating || search.page === 0}
        onClick={() => search.setPage(page => page - 1)}>{t("sessionAudience.previous")}</button>
      <button type="button" className={styles.button} disabled={directory.isValidating || !directory.data?.has_more}
        onClick={() => search.setPage(page => page + 1)}>{t("sessionAudience.next")}</button>
    </nav>}
  </div>;
}
