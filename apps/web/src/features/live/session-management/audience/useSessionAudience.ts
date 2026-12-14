"use client";

import { useState, type FormEvent } from "react";
import useSWR from "swr";
import type { z } from "zod";
import { useTranslation } from "react-i18next";
import { liveFetch } from "../../client";
import {
  audienceDirectorySchema,
  audienceMembersSchema,
  type AudienceDirectory,
  type AudienceMembers,
  type AudienceMode,
  type AudienceUpdate,
} from "../../session-audience.contract";

export type AudienceOption = AudienceDirectory["users"][number];
export interface AudienceDraft { mode: AudienceMode; revision: number; users: AudienceOption[]; teams: AudienceOption[] }

/** Límites del contrato de guardado (session-audience.contract). */
export const AUDIENCE_USER_LIMIT = 500;
export const AUDIENCE_TEAM_LIMIT = 100;

function parsedFetcher<T>(schema: z.ZodType<T>, incompatible: string) {
  return async (url: string): Promise<T> => {
    const result = schema.safeParse(await liveFetch<unknown>(url));
    if (!result.success) throw new Error(incompatible);
    return result.data;
  };
}

function withNames(ids: string[], named: AudienceOption[], unavailable: string): AudienceOption[] {
  const labels = new Map(named.map(({ id, name }) => [id, name]));
  return ids.map(id => ({ id, name: labels.get(id) ?? unavailable }));
}

/** Paginación con búsqueda aplicada al enviar el formulario, no en cada tecla. */
function useSearchPage() {
  const [term, setTerm] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  return {
    term, setTerm, query, page, setPage,
    submit(event: FormEvent) { event.preventDefault(); setQuery(term.trim()); setPage(0); },
    params: new URLSearchParams({ q: query, page: String(page) }).toString(),
  };
}

export function useSessionAudience(endpoint: string) {
  const { t } = useTranslation("instructor");
  const url = `${endpoint}/audience`;
  const incompatible = t("sessionAudience.incompatible");

  const directorySearch = useSearchPage();
  const directory = useSWR<AudienceDirectory>(`${url}?${directorySearch.params}`,
    parsedFetcher(audienceDirectorySchema, incompatible), { keepPreviousData: true });

  const memberSearch = useSearchPage();
  const members = useSWR<AudienceMembers>(`${url}/members?${memberSearch.params}`,
    parsedFetcher(audienceMembersSchema, incompatible), { keepPreviousData: true });

  const [draft, setDraft] = useState<AudienceDraft>();
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState("");

  const saved = directory.data;
  const current: AudienceDraft | undefined = draft ?? (saved && {
    mode: saved.mode,
    revision: saved.revision,
    users: withNames(saved.user_ids, saved.selected_users, t("sessionAudience.unavailableUser")),
    teams: withNames(saved.team_ids, saved.selected_teams, t("sessionAudience.unavailableTeam")),
  });
  const canEdit = !!saved && !saved.closed && !directory.error && !saving;

  function edit(change: Partial<Omit<AudienceDraft, "revision">>) {
    if (!current || !canEdit) return;
    setNotice("");
    setDraft({ ...current, ...change });
  }

  async function save() {
    if (!current || !draft || !canEdit) return;
    setSaving(true); setFailure(""); setNotice("");
    const selected = current.mode === "selected";
    const payload: AudienceUpdate = {
      mode: current.mode, revision: current.revision,
      user_ids: selected ? current.users.map(item => item.id) : [],
      team_ids: selected ? current.teams.map(item => item.id) : [],
    };
    try {
      const result = await liveFetch<{ revision: number }>(url, payload, "PUT");
      setDraft(undefined);
      await Promise.all([
        directory.mutate(previous => previous && {
          ...previous, ...payload, revision: result.revision,
          selected_users: selected ? current.users : [], selected_teams: selected ? current.teams : [],
        }, { revalidate: true }),
        members.mutate(),
      ]);
      setNotice(t("sessionAudience.saved"));
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : t("sessionAudience.saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  function discard() {
    setDraft(undefined); setFailure(""); setNotice("");
    void Promise.all([directory.mutate(), members.mutate()]);
  }

  return {
    current, saved, canEdit, dirty: !!draft, saving, notice, failure,
    directory, directorySearch, members, memberSearch,
    setMode: (mode: AudienceMode) => edit({ mode }),
    setUsers: (users: AudienceOption[]) => edit({ users }),
    setTeams: (teams: AudienceOption[]) => edit({ teams }),
    save, discard,
  };
}

export type SessionAudienceState = ReturnType<typeof useSessionAudience>;
