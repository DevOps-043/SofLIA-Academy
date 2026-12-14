"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import useSWR from "swr";
import { AlertCircle, BellRing, Check, CheckCircle2, Link2, Unlink } from "lucide-react";
import { liveFetch } from "../../client";
import { cn } from "@/shared/utils/cn";
import { GoogleCalendarLogo, OutlookLogo } from "../CalendarBrandLogos";
import styles from "./NewSession.module.css";

export type CalendarChoice = "" | "google" | "microsoft";
type Provider = Exclude<CalendarChoice, "">;

const PROVIDERS: Array<{ id: Provider; name: string; Logo: typeof GoogleCalendarLogo }> = [
  { id: "google", name: "Google Calendar", Logo: GoogleCalendarLogo },
  { id: "microsoft", name: "Microsoft Outlook", Logo: OutlookLogo },
];

/** Motivos que el callback OAuth puede devolver en `calendar_reason`, con su texto ES por defecto. */
const CONNECTION_REASONS: Record<string, string> = {
  calendar_permission_missing: "La cuenta no concedió el permiso para crear eventos. Vuelve a conectar y acepta todos los permisos del calendario.",
  calendar_reconnect_required: "El proveedor rechazó la autorización. Vuelve a conectar el calendario.",
};

interface CalendarDeliveryPickerProps {
  orgSlug: string;
  busy: boolean;
  /** `undefined` = usar el primer calendario conectado como valor por defecto. */
  value: CalendarChoice | undefined;
  onChange: (choice: CalendarChoice | undefined) => void;
}

export function CalendarDeliveryPicker({ orgSlug, busy, value, onChange }: CalendarDeliveryPickerProps) {
  const { t } = useTranslation("instructor");
  const calendarUrl = `/api/${orgSlug}/instructor/calendar`;
  const { data, mutate } = useSWR<{ connected: string[] }>(calendarUrl, liveFetch);
  const connected = data?.connected ?? [];
  const searchParams = useSearchParams();
  const calendarStatus = searchParams?.get("calendar");
  const reason = searchParams?.get("calendar_reason") ?? "";
  const [actionError, setActionError] = useState("");
  const [disconnecting, setDisconnecting] = useState<Provider | null>(null);
  const selected: CalendarChoice = value ?? ((connected[0] as Provider | undefined) ?? "");

  async function disconnect(provider: Provider) {
    setActionError("");
    setDisconnecting(provider);
    try {
      await liveFetch(`${calendarUrl}/${provider}`, {}, "DELETE");
      onChange(undefined);
      await mutate();
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : t("inLive.form.disconnectError", "No se pudo desconectar el calendario."));
    } finally {
      setDisconnecting(null);
    }
  }

  const connectionError = Object.hasOwn(CONNECTION_REASONS, reason)
    ? t(`inLive.form.calendarReasons.${reason}`, CONNECTION_REASONS[reason])
    : t("inLive.form.calendarError", "No se pudo conectar el calendario. Inténtalo de nuevo.");

  return (
    <>
      {calendarStatus === "connected" && (
        <p role="status" className={cn(styles.message, styles.messageSuccess)}>
          <CheckCircle2 aria-hidden="true" /> {t("inLive.form.calendarConnected", "Calendario conectado.")}
        </p>
      )}
      {calendarStatus === "error" && (
        <p role="alert" className={cn(styles.message, styles.messageError)}>
          <AlertCircle aria-hidden="true" /> {connectionError}
        </p>
      )}

      <fieldset className={styles.providers}>
        <legend className="sr-only">{t("inLive.form.calendarLegend", "Calendario para enviar invitaciones")}</legend>
        <div className={styles.provider}>
          <label className={cn(styles.choice, styles.providerChoice)}>
            <input type="radio" name="calendar" value="" checked={selected === ""} disabled={busy} onChange={() => onChange("")} />
            <span className={cn(styles.providerLogo, styles.sofliaLogo)} aria-hidden="true"><BellRing /></span>
            <span className={styles.providerName}>
              {t("inLive.form.sofliaOnly", "Solo notificación en SofLIA")}
              <span className={styles.providerStatus}>{t("inLive.form.sofliaOnlyHint", "Siempre incluida")}</span>
            </span>
            <span className={styles.check} aria-hidden="true"><Check /></span>
          </label>
        </div>

        {PROVIDERS.map(({ id, name, Logo }) => {
          const isConnected = connected.includes(id);
          return (
            <div key={id} className={styles.provider}>
              <label className={cn(styles.choice, styles.providerChoice)}>
                <input
                  type="radio" name="calendar" value={id} checked={selected === id}
                  disabled={busy || !isConnected} onChange={() => onChange(id)}
                />
                <span className={styles.providerLogo} aria-hidden="true"><Logo /></span>
                <span className={styles.providerName}>
                  {name}
                  <span className={styles.providerStatus} data-connected={isConnected}>
                    {isConnected ? t("inLive.form.connected", "Conectado") : t("inLive.form.notConnected", "Sin conectar")}
                  </span>
                </span>
                <span className={styles.check} aria-hidden="true"><Check /></span>
              </label>
              {isConnected ? (
                <button
                  type="button" className={styles.providerAction} disabled={busy || disconnecting !== null}
                  onClick={() => void disconnect(id)}
                >
                  <Unlink aria-hidden="true" />
                  {t("inLive.form.disconnect", { name: id === "google" ? "Google" : "Outlook", defaultValue: "Desconectar {{name}}" })}
                </button>
              ) : (
                <a className={cn(styles.providerAction, styles.connect)} href={`${calendarUrl}/${id}`}>
                  <Link2 aria-hidden="true" />
                  {t("inLive.form.connect", { name: id === "google" ? "Google" : "Outlook", defaultValue: "Conectar {{name}}" })}
                </a>
              )}
            </div>
          );
        })}
      </fieldset>

      {actionError && (
        <p role="alert" className={cn(styles.message, styles.messageError)}>
          <AlertCircle aria-hidden="true" /> {actionError}
        </p>
      )}
    </>
  );
}
