"use client";

import { useId, type KeyboardEvent, type RefObject } from "react";
import { Clock3 } from "lucide-react";
import { formatClock } from "./live-date-time";
import styles from "./LiveDateTimeField.module.css";

interface LiveDateTimeTimeProps {
  slots: string[];
  selectedTime?: string;
  /** Horario que recibe el foco itinerante y el desplazamiento inicial. */
  anchorTime: string;
  /** Hora mínima del día en curso; deshabilita los horarios anteriores. */
  minTime?: string;
  exactValue: string;
  exactInvalid: boolean;
  listRef: RefObject<HTMLDivElement>;
  onPick: (time: string) => void;
  onExactChange: (value: string) => void;
}

const SLOT_KEYS: Record<string, (index: number, last: number) => number> = {
  ArrowDown: (index, last) => Math.min(index + 1, last),
  ArrowRight: (index, last) => Math.min(index + 1, last),
  ArrowUp: index => Math.max(index - 1, 0),
  ArrowLeft: index => Math.max(index - 1, 0),
  Home: () => 0,
  End: (_, last) => last,
};

/** Columna de hora: horarios rápidos con desplazamiento propio y un campo para cualquier minuto. */
export function LiveDateTimeTime({
  slots, selectedTime, anchorTime, minTime, exactValue, exactInvalid, listRef, onPick, onExactChange,
}: LiveDateTimeTimeProps) {
  const labelId = useId();
  const hintId = useId();
  const blocked = (slot: string) => !!minTime && slot < minTime;
  const tabbable = (selectedTime && slots.includes(selectedTime) && !blocked(selectedTime) ? selectedTime : undefined)
    ?? slots.find(slot => slot >= anchorTime && !blocked(slot))
    ?? slots.find(slot => !blocked(slot));

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const next = SLOT_KEYS[event.key];
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
    const index = buttons.indexOf(event.target as HTMLButtonElement);
    if (!next || index < 0) return;
    event.preventDefault();
    buttons[next(index, buttons.length - 1)]?.focus();
  }

  return <div className={styles.time}>
    <p id={labelId} className={styles.sectionLabel}><Clock3 aria-hidden="true" /> Hora</p>
    <div ref={listRef} role="group" aria-labelledby={labelId} className={styles.slots} onKeyDown={handleKeyDown}>
      {slots.map(slot => <button key={slot} type="button" data-slot={slot} className={styles.slot}
        tabIndex={slot === tabbable ? 0 : -1} aria-pressed={slot === selectedTime} disabled={blocked(slot)}
        onClick={() => onPick(slot)}>
        {formatClock(slot)}
      </button>)}
    </div>
    <label className={styles.exact}>
      Hora exacta
      <input type="time" step={60} className={styles.exactInput} value={exactValue} min={minTime}
        aria-invalid={exactInvalid || undefined} aria-describedby={minTime ? hintId : undefined}
        onChange={event => onExactChange(event.target.value)} />
    </label>
    {minTime && <p id={hintId} className={styles.hint}>A partir de las {formatClock(minTime)}</p>}
  </div>;
}
