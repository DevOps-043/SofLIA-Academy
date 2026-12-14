"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import useSWR from "swr";
import { BellRing, CalendarCheck2, CalendarX2, Send } from "lucide-react";
import { cn } from "@/shared/utils/cn";
import { liveFetch } from "../client";
import { GoogleCalendarLogo, OutlookLogo } from "./CalendarBrandLogos";
import styles from "./SessionDetails.module.css";

type DeliveryAction = "notify" | "invite" | "cancel-invitation";
type Provider = "google" | "microsoft";

interface SessionDeliveryPanelProps {
  orgSlug: string;
  sessionId: string;
  /** La sesión está programada y aún no inicia: se pueden enviar avisos e invitaciones. */
  canSend: boolean;
}

/** Avisos en SofLIA e invitaciones de calendario del instructor responsable. */
export function SessionDeliveryPanel({ orgSlug, sessionId, canSend }: SessionDeliveryPanelProps) {
  const { t } = useTranslation("instructor");
  const { data: calendars } = useSWR<{ connected: string[] }>(`/api/${orgSlug}/instructor/calendar`, liveFetch);
  const connected = (calendars?.connected ?? []) as Provider[];
  const [provider, setProvider] = useState<Provider | "">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function deliver(type: DeliveryAction) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await liveFetch(`/api/${orgSlug}/instructor/sessions/${sessionId}/delivery`,
        type === "invite" ? { type, provider } : { type });
      setNotice(type === "notify" ? t("inLive.details.notified", "Notificaciones entregadas en SofLIA.")
        : type === "invite" ? t("inLive.details.invited", "La sesión tiene invitaciones de calendario.")
        : t("inLive.details.invitationCancelled", "Invitación de calendario cancelada."));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t("inLive.details.deliveryFailed", "No se pudo completar el envío."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="session-delivery-title">
      <div className={styles.panelHeader}>
        <span className={styles.panelIcon} aria-hidden="true"><Send /></span>
        <h2 id="session-delivery-title" className={styles.panelTitle}>{t("inLive.details.delivery", "Avisos e invitaciones")}</h2>
      </div>
      {notice && <p role="status" className={cn(styles.message, styles.messageSuccess)}>{notice}</p>}
      {error && <p role="alert" className={cn(styles.message, styles.messageError)}>{error}</p>}

      {canSend && (
        <>
          <div className={styles.buttons}>
            <button type="button" disabled={busy} className={styles.button} onClick={() => void deliver("notify")}>
              <BellRing aria-hidden="true" /> {t("inLive.details.notify", "Notificar a los alumnos")}
            </button>
          </div>
          {connected.length > 0 ? (
            <>
              <p className={styles.panelText}>{t("inLive.details.chooseCalendar", "Elige el calendario desde el que se enviarán las invitaciones:")}</p>
              <div className={styles.providerRow} role="group" aria-label={t("inLive.details.calendar", "Calendario")}>
                {connected.map((id) => (
                  <button
                    key={id} type="button" className={styles.provider} aria-pressed={provider === id}
                    disabled={busy} onClick={() => setProvider(id)}
                  >
                    <span className={styles.providerLogo} aria-hidden="true">{id === "google" ? <GoogleCalendarLogo /> : <OutlookLogo />}</span>
                    {id === "google" ? "Google Calendar" : "Microsoft Outlook"}
                  </button>
                ))}
              </div>
              <div className={styles.buttons}>
                <button
                  type="button" disabled={busy || !provider} className={cn(styles.button, styles.buttonPrimary)}
                  onClick={() => void deliver("invite")}
                >
                  <CalendarCheck2 aria-hidden="true" /> {t("inLive.details.invite", "Añadir al calendario e invitar")}
                </button>
              </div>
            </>
          ) : (
            <p className={styles.panelText}>
              {t("inLive.details.noCalendar", "Conecta Google Calendar u Outlook desde «Nueva sesión» para enviar invitaciones de calendario.")}
            </p>
          )}
        </>
      )}

      <div className={styles.buttons}>
        <button type="button" disabled={busy} className={cn(styles.button, styles.buttonDanger)} onClick={() => void deliver("cancel-invitation")}>
          <CalendarX2 aria-hidden="true" />
          {t("sessionAdmin.cancelInvitation", "Cancelar invitación de calendario")}
        </button>
      </div>
    </section>
  );
}
