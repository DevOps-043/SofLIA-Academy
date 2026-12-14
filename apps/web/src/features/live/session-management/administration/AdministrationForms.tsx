"use client";

import { CalendarClock, UserRoundCog } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Pagination } from "../../Pagination";
import { LiveDateTimeField } from "../../components/LiveDateTimeField";
import { DEFAULT_TIME_ZONE, type SessionAdministrationState } from "./useSessionAdministration";
import styles from "../SessionManagement.module.css";

const INSTRUCTOR_PAGE_SIZE = 50;

function timeZones() {
  return [...new Set([DEFAULT_TIME_ZONE, "UTC", Intl.DateTimeFormat().resolvedOptions().timeZone])];
}

/** Tarjetas para reasignar instructor y reprogramar; solo preparan el cambio, no lo guardan. */
export function AdministrationForms({ admin }: { admin: SessionAdministrationState }) {
  const { t } = useTranslation("instructor");
  const { data, busy, pending } = admin;
  if (!data) return null;
  const locked = busy || !!pending;

  return <div className={styles.cards}>
    <form className={styles.card} onSubmit={event => { event.preventDefault(); admin.prepareReassign(); }}>
      <h3 className={styles.cardTitle}><UserRoundCog aria-hidden="true" /> {t("sessionAdmin.reassignTitle")}</h3>
      <p className={styles.hint}>{t("sessionAdmin.reassignHint")}</p>
      <label className={styles.field} htmlFor="session-new-instructor">{t("sessionAdmin.chooseInstructor")}
        <select id="session-new-instructor" className={styles.input} required disabled={locked} value={admin.target}
          onChange={event => admin.setTarget(event.target.value)}>
          <option value="">{t("sessionAdmin.chooseInstructor")}</option>
          {data.instructors.map(item => <option key={item.user_id} value={item.user_id} disabled={item.user_id === data.instructor_id}>{item.name}</option>)}
        </select>
      </label>
      <Pagination page={admin.page} total={data.instructor_total} pageSize={INSTRUCTOR_PAGE_SIZE}
        onChange={admin.changePage} label={t("sessionAdmin.instructorPages")} />
      <div className={styles.actions}>
        <button className={styles.button} disabled={locked || !admin.target}>{t("sessionAdmin.reassign")}</button>
      </div>
    </form>

    <form className={styles.card} onSubmit={event => { event.preventDefault(); admin.prepareReschedule(); }}>
      <h3 className={styles.cardTitle}><CalendarClock aria-hidden="true" /> {t("sessionAdmin.rescheduleTitle")}</h3>
      <p className={styles.hint}>{t("sessionAdmin.rescheduleHint")}</p>
      {/* Hora de pared en la zona elegida abajo: sin `min`, que se calcularía en la zona del navegador. */}
      <div className={styles.field}>
        <label htmlFor="session-new-date">{t("sessionAdmin.newDate")}</label>
        <LiveDateTimeField id="session-new-date" required value={admin.local} disabled={locked} onChange={admin.setLocal} />
      </div>
      <label className={styles.field} htmlFor="session-time-zone">{t("sessionAdmin.zone")}
        <select id="session-time-zone" value={admin.zone} disabled={locked} className={styles.input}
          onChange={event => admin.setZone(event.target.value)}>
          {timeZones().map(value => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
      <div className={styles.actions}>
        <button className={styles.button} disabled={locked || !admin.local}>{t("sessionAdmin.reschedule")}</button>
      </div>
    </form>
  </div>;
}
