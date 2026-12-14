"use client";

import { useEffect, useRef, type KeyboardEvent } from "react";
import { addDays, addMonths, addYears, endOfWeek, format, startOfMonth, startOfWeek } from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { dayDate, dayKey, formatDayLabel, formatMonth, formatWeekday } from "./live-date-time";
import styles from "./LiveDateTimeField.module.css";

const WEEK = { weekStartsOn: 1 } as const;
const GRID_DAYS = 42;

interface LiveDateTimeCalendarProps {
  /** Día con el foco itinerante; define el mes visible. */
  activeDay: string;
  selectedDay?: string;
  minDay?: string;
  today: string;
  labelId: string;
  onActiveDayChange: (day: string) => void;
  onSelect: (day: string) => void;
}

/** Destino de las teclas de navegación del calendario; undefined si la tecla no navega. */
function keyTarget(event: KeyboardEvent, day: Date): Date | undefined {
  switch (event.key) {
    case "ArrowLeft": return addDays(day, -1);
    case "ArrowRight": return addDays(day, 1);
    case "ArrowUp": return addDays(day, -7);
    case "ArrowDown": return addDays(day, 7);
    case "Home": return startOfWeek(day, WEEK);
    case "End": return endOfWeek(day, WEEK);
    case "PageUp": return event.shiftKey ? addYears(day, -1) : addMonths(day, -1);
    case "PageDown": return event.shiftKey ? addYears(day, 1) : addMonths(day, 1);
    default: return undefined;
  }
}

/** Mes con semanas de lunes a domingo; las flechas mueven el foco y AvPág/RePág cambian de mes. */
export function LiveDateTimeCalendar({ activeDay, selectedDay, minDay, today, labelId, onActiveDayChange, onSelect }: LiveDateTimeCalendarProps) {
  const daysRef = useRef<HTMLDivElement>(null);
  const focusPending = useRef(false);
  const active = dayDate(activeDay) ?? new Date();
  const month = startOfMonth(active);
  const first = startOfWeek(month, WEEK);
  const days = Array.from({ length: GRID_DAYS }, (_, index) => addDays(first, index));
  const previousDisabled = !!minDay && format(month, "yyyy-MM") <= minDay.slice(0, 7);

  useEffect(() => {
    if (!focusPending.current) return;
    focusPending.current = false;
    daysRef.current?.querySelector<HTMLElement>(`[data-day="${activeDay}"]`)?.focus();
  }, [activeDay]);

  function move(target: Date, focus: boolean) {
    focusPending.current = focus;
    onActiveDayChange(dayKey(target));
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const target = keyTarget(event, active);
    if (!target) return;
    event.preventDefault();
    move(target, true);
  }

  return <div className={styles.calendar}>
    <div className={styles.calendarHeader}>
      <button type="button" className={styles.navButton} aria-label="Mes anterior" disabled={previousDisabled}
        onClick={() => move(addMonths(active, -1), false)}>
        <ChevronLeft aria-hidden="true" />
      </button>
      <p id={labelId} className={styles.month} aria-live="polite">{formatMonth(month)}</p>
      <button type="button" className={styles.navButton} aria-label="Mes siguiente" onClick={() => move(addMonths(active, 1), false)}>
        <ChevronRight aria-hidden="true" />
      </button>
    </div>
    <div className={styles.weekdays} aria-hidden="true">
      {days.slice(0, 7).map(day => <span key={dayKey(day)}>{formatWeekday(day)}</span>)}
    </div>
    <div ref={daysRef} role="group" aria-labelledby={labelId} className={styles.days} onKeyDown={handleKeyDown}>
      {days.map(day => {
        const key = dayKey(day);
        const blocked = !!minDay && key < minDay;
        return <button key={key} type="button" data-day={key} className={styles.day}
          data-outside={day.getMonth() !== month.getMonth() || undefined}
          tabIndex={key === activeDay ? 0 : -1}
          aria-label={formatDayLabel(day)}
          aria-pressed={key === selectedDay}
          aria-current={key === today ? "date" : undefined}
          aria-disabled={blocked || undefined}
          onClick={() => { if (!blocked) onSelect(key); }}>
          {day.getDate()}
        </button>;
      })}
    </div>
  </div>;
}
