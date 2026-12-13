"use client";

import { Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/shared/utils/cn";
import { AUDIENCE_PAGE_SIZE } from "../../session-audience.contract";
import type { SessionAudienceState } from "./useSessionAudience";
import styles from "../SessionManagement.module.css";

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]?.toUpperCase()).join("") || "·";
}

/** Personas que hoy pueden ingresar, según el acceso guardado (no el borrador). */
export function AudienceMembersList({ audience }: { audience: SessionAudienceState }) {
  const { t } = useTranslation("instructor");
  const { members, memberSearch: search } = audience;
  const data = members.data;
  const shown = data ? search.page * AUDIENCE_PAGE_SIZE + data.members.length : 0;

  return <section className={styles.block} aria-labelledby="session-audience-members">
    <div className={styles.membersHeader}>
      <h3 id="session-audience-members" className={styles.sectionLabel}>{t("sessionAudience.members.title")}</h3>
      {data && <span className={styles.pill}>{t("sessionAudience.people", { count: data.total })}</span>}
    </div>
    <p className={styles.hint}>{t("sessionAudience.members.hint")}</p>

    {members.error && <div role="alert" className={cn(styles.message, styles.messageError)}>
      {members.error.message}{" "}
      <button type="button" className={styles.button} onClick={() => void members.mutate()}>{t("sessionAudience.retry")}</button>
    </div>}
    {!data && !members.error && <p role="status" className={styles.hint}>{t("sessionAudience.loading")}</p>}

    {data && data.total > 0 && <form onSubmit={search.submit} className={styles.search} role="search">
      <input type="search" className={styles.input} aria-label={t("sessionAudience.members.searchLabel")} maxLength={120}
        placeholder={t("sessionAudience.searchPlaceholder")} value={search.term} onChange={event => search.setTerm(event.target.value)} />
      <button type="submit" className={styles.button}><Search aria-hidden="true" /> {t("sessionAudience.search")}</button>
    </form>}

    {data && data.total === 0 && <p className={cn(styles.message, styles.messageWarning)}>{t("sessionAudience.members.empty")}</p>}
    {data && data.total > 0 && data.matching === 0 && <p className={styles.hint}>{t("sessionAudience.members.noMatches")}</p>}

    {data && data.members.length > 0 && <ul className={styles.memberList} aria-busy={members.isValidating}>
      {data.members.map(member => <li key={member.id} className={styles.member}>
        <span className={styles.avatar} aria-hidden="true">{initials(member.name)}</span>
        <span>{member.name}</span>
      </li>)}
    </ul>}

    {data && (search.page > 0 || data.has_more) && <nav className={styles.pager} aria-label={t("sessionAudience.members.pages")}>
      <span className={styles.hint}>{t("sessionAudience.members.showing", { shown, total: data.matching })}</span>
      <div className={styles.actions}>
        <button type="button" className={styles.button} disabled={members.isValidating || search.page === 0}
          onClick={() => search.setPage(page => page - 1)}>{t("sessionAudience.previous")}</button>
        <button type="button" className={styles.button} disabled={members.isValidating || !data.has_more}
          onClick={() => search.setPage(page => page + 1)}>{t("sessionAudience.next")}</button>
      </div>
    </nav>}
  </section>;
}
