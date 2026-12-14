"use client";

import {
  useCallback, useEffect, useId, useLayoutEffect, useRef, useState,
  type FocusEvent, type FormEvent, type KeyboardEvent, type MouseEvent,
} from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import { cn } from "@/shared/utils/cn";
import { LiveDateTimeCalendar } from "./LiveDateTimeCalendar";
import { LiveDateTimeTime } from "./LiveDateTimeTime";
import {
  dayKey, defaultTimeFor, formatLiveDateTime, isBeforeMin, isWallTime, joinLiveDateTime,
  normalizeLiveDateTime, normalizeStep, splitLiveDateTime, timeSlots,
} from "./live-date-time";
import styles from "./LiveDateTimeField.module.css";

export { toLiveDateTimeValue } from "./live-date-time";

/** Selector para pruebas y autocompletado: el input que envía el valor del campo. */
export const LIVE_DATE_TIME_VALUE_SELECTOR = "input[data-live-datetime-value]";

export interface LiveDateTimeFieldProps {
  /** 'YYYY-MM-DDTHH:mm' (hora de pared) o ''. Con `value` el campo es controlado. */
  value?: string;
  /** Valor inicial en modo no controlado; también es el valor al reiniciar el formulario. */
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** Envía el mismo 'YYYY-MM-DDTHH:mm' en FormData. */
  name?: string;
  /** Se aplica al botón del campo, para asociarlo con `<label htmlFor>`. */
  id?: string;
  "aria-label"?: string;
  required?: boolean;
  disabled?: boolean;
  /** 'YYYY-MM-DDTHH:mm' opcional: deshabilita en el selector los días y horarios anteriores. */
  min?: string;
  /** Minutos entre horarios rápidos (15 por defecto). */
  minuteStep?: number;
  className?: string;
}

/** Margen con el borde visible y separación respecto al botón, en píxeles. */
const EDGE = 8;
const GAP = 8;
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Selector de fecha y hora del módulo en vivo; reemplaza a `datetime-local` con el mismo valor.
 * Un input de texto oculto (no readonly) participa en la validación nativa y en FormData; en
 * pruebas, `fireEvent.change` sobre `LIVE_DATE_TIME_VALUE_SELECTOR` fija el valor como si se
 * hubiera elegido en el selector. `min` solo restringe el selector: la validación de negocio
 * (fechas futuras, zonas) sigue en cada formulario.
 */
export function LiveDateTimeField({
  value, defaultValue, onChange, name, id, "aria-label": ariaLabel, required, disabled, min, minuteStep, className,
}: LiveDateTimeFieldProps) {
  const baseId = useId();
  const ids = { trigger: id ?? `${baseId}trigger`, value: `${baseId}value`, error: `${baseId}error`, popover: `${baseId}popover`, month: `${baseId}month` };
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const slotsRef = useRef<HTMLDivElement>(null);
  const valueInputRef = useRef<HTMLInputElement>(null);

  const controlled = value !== undefined;
  const [uncontrolledValue, setUncontrolledValue] = useState(() => normalizeLiveDateTime(defaultValue) ?? "");
  const current = controlled ? normalizeLiveDateTime(value) ?? "" : uncontrolledValue;
  const currentRef = useRef(current);
  currentRef.current = current;
  const selected = splitLiveDateTime(current);
  const minimum = splitLiveDateTime(normalizeLiveDateTime(min) ?? "");
  const step = normalizeStep(minuteStep);

  const [open, setOpen] = useState(false);
  const [activeDay, setActiveDay] = useState("");
  const [exactDraft, setExactDraft] = useState<string>();
  const [invalid, setInvalid] = useState(false);

  const today = dayKey(new Date());
  // Día al que se aplica una hora elegida antes que el día: hoy, o el día mínimo si es posterior.
  const fallbackDay = minimum && today < minimum.day ? minimum.day : today;
  const timeDay = selected?.day ?? fallbackDay;

  function commit(next: string) {
    if (!controlled) setUncontrolledValue(next);
    if (next) setInvalid(false);
    if (next !== currentRef.current) onChange?.(next);
  }

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    setExactDraft(undefined);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  function show() {
    if (disabled) return;
    setActiveDay(selected?.day ?? fallbackDay);
    setOpen(true);
  }

  function selectDay(day: string) {
    if (isBeforeMin(day, undefined, minimum)) return;
    setActiveDay(day);
    setExactDraft(undefined);
    commit(joinLiveDateTime(day, defaultTimeFor(day, selected?.time, minimum, step)));
  }

  function pickTime(time: string) {
    if (isBeforeMin(timeDay, time, minimum)) return;
    setExactDraft(undefined);
    commit(joinLiveDateTime(timeDay, time));
  }

  function changeExact(time: string) {
    if (!isWallTime(time) || isBeforeMin(timeDay, time, minimum)) {
      setExactDraft(time);
      return;
    }
    pickTime(time);
  }

  function pickToday() {
    if (isBeforeMin(today, undefined, minimum)) return;
    setActiveDay(today);
    setExactDraft(undefined);
    commit(joinLiveDateTime(today, defaultTimeFor(today, selected?.time, minimum, step)));
  }

  // Un campo deshabilitado no conserva el selector abierto.
  useEffect(() => { if (disabled) close(false); }, [disabled, close]);

  // En modo no controlado, reiniciar el formulario vuelve al valor inicial.
  useEffect(() => {
    const form = valueInputRef.current?.form;
    if (controlled || !form) return;
    const reset = () => {
      setUncontrolledValue(normalizeLiveDateTime(defaultValue) ?? "");
      setInvalid(false);
      close(false);
    };
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, [controlled, defaultValue, close]);

  // Posición: debajo del botón o encima si no cabe, dentro del área visible del contenedor.
  useIsomorphicLayoutEffect(() => {
    const root = rootRef.current;
    if (!open || !root) return;
    const place = () => placePopover(root, triggerRef.current, popoverRef.current);
    place();
    const restore = raiseStackingAncestors(root);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("resize", place);
      restore();
    };
  }, [open]);

  // Al abrir: foco en el día activo y la lista de horas desplazada hasta la hora elegida.
  useEffect(() => {
    if (!open) return;
    popoverRef.current?.querySelector<HTMLElement>("[data-day][tabindex='0']")?.focus();
    const list = slotsRef.current;
    const slot = list?.querySelector<HTMLElement>("[data-slot][tabindex='0']");
    if (list && slot) list.scrollTop = Math.max(0, slot.offsetTop - list.clientHeight / 2 + slot.offsetHeight / 2);
  }, [open]);

  // Escape cierra solo el selector (antes que un diálogo contenedor) y un clic fuera lo cierra.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close(true);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [open, close]);

  function handleBlur(event: FocusEvent<HTMLDivElement>) {
    // Tab fuera del campo cierra el selector; un clic en zona vacía (sin destino) no.
    const next = event.relatedTarget;
    if (open && next instanceof Node && !rootRef.current?.contains(next)) close(false);
  }

  function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ArrowDown" || open) return;
    event.preventDefault();
    show();
  }

  function handleInvalid(event: FormEvent<HTMLInputElement>) {
    // Sin burbuja nativa sobre un input oculto: se marca el botón y se muestra el aviso propio.
    event.preventDefault();
    setInvalid(true);
    const input = event.currentTarget;
    const firstInvalid = input.form ? Array.from(input.form.elements).find(isInvalidControl) : input;
    if (firstInvalid === input) triggerRef.current?.focus();
  }

  function keepLabelInactive(event: MouseEvent<HTMLDivElement>) {
    // Si un <label> envuelve el campo, un clic en zona vacía del selector no debe activar el botón.
    const control = (event.target as Element).closest("button, input, label, a, select, textarea");
    if (!control || !event.currentTarget.contains(control)) event.preventDefault();
  }

  const showError = invalid && !current;
  const describedBy = [ids.value, showError ? ids.error : ""].filter(Boolean).join(" ");
  const slots = timeSlots(step);
  const minTime = minimum && timeDay === minimum.day ? minimum.time : undefined;
  const anchorTime = selected?.time ?? defaultTimeFor(timeDay, undefined, minimum, step);

  return <div ref={rootRef} className={cn(styles.root, className)} data-live-datetime-field="" data-open={open || undefined}
    onBlur={handleBlur}>
    <button ref={triggerRef} id={ids.trigger} type="button" className={styles.trigger} disabled={disabled}
      aria-label={ariaLabel} aria-describedby={describedBy} aria-haspopup="dialog" aria-expanded={open}
      aria-controls={open ? ids.popover : undefined} aria-invalid={showError || undefined}
      onClick={() => (open ? close(false) : show())} onKeyDown={handleTriggerKeyDown}>
      <span className={styles.triggerIcon} aria-hidden="true"><CalendarDays /></span>
      <span id={ids.value} className={cn(styles.triggerText, !current && styles.placeholder)}>
        {formatLiveDateTime(current) || "Elige fecha y hora"}
      </span>
      <ChevronDown className={styles.chevron} aria-hidden="true" />
    </button>
    <input ref={valueInputRef} className={styles.valueInput} type="text" name={name} value={current}
      required={required} disabled={disabled} tabIndex={-1} aria-hidden="true" autoComplete="off" data-live-datetime-value=""
      onChange={event => {
        const next = normalizeLiveDateTime(event.target.value);
        if (next !== undefined) commit(next);
      }}
      onInvalid={handleInvalid} />
    {showError && <p id={ids.error} className={styles.error}>Elige una fecha y hora.</p>}

    {open && <div ref={popoverRef} id={ids.popover} role="dialog" aria-label="Elegir fecha y hora"
      className={styles.popover} data-placement="bottom" onClick={keepLabelInactive}>
      <div className={styles.body}>
        <LiveDateTimeCalendar activeDay={activeDay} selectedDay={selected?.day} minDay={minimum?.day} today={today}
          labelId={ids.month} onActiveDayChange={setActiveDay} onSelect={selectDay} />
        <LiveDateTimeTime slots={slots} selectedTime={selected?.time} anchorTime={anchorTime} minTime={minTime}
          exactValue={exactDraft ?? selected?.time ?? ""} exactInvalid={exactDraft !== undefined && exactDraft !== ""}
          listRef={slotsRef} onPick={pickTime} onExactChange={changeExact} />
      </div>
      <div className={styles.footer}>
        <div className={styles.footerStart}>
          <button type="button" className={styles.action} disabled={isBeforeMin(today, undefined, minimum)} onClick={pickToday}>Hoy</button>
          <button type="button" className={styles.action} disabled={!current} onClick={() => commit("")}>Borrar</button>
        </div>
        <button type="button" className={cn(styles.action, styles.primary)} onClick={() => close(true)}>Listo</button>
      </div>
    </div>}
  </div>;
}

function isInvalidControl(element: Element) {
  const control = element as HTMLInputElement;
  return control.willValidate === true && control.validity?.valid === false;
}

/** Rectángulo visible: la ventana recortada por los contenedores con overflow. */
function visibleBounds(node: HTMLElement) {
  const bounds = { top: 0, left: 0, right: window.innerWidth, bottom: window.innerHeight };
  for (let element = node.parentElement; element && element !== document.body; element = element.parentElement) {
    const style = getComputedStyle(element);
    if (!/(auto|scroll|hidden|clip)/.test(`${style.overflowX} ${style.overflowY}`)) continue;
    const rect = element.getBoundingClientRect();
    bounds.top = Math.max(bounds.top, rect.top);
    bounds.left = Math.max(bounds.left, rect.left);
    bounds.right = Math.min(bounds.right, rect.right);
    bounds.bottom = Math.min(bounds.bottom, rect.bottom);
  }
  return bounds;
}

function placePopover(root: HTMLElement, trigger: HTMLElement | null, popover: HTMLElement | null) {
  if (!trigger || !popover) return;
  const bounds = visibleBounds(root);
  const rect = trigger.getBoundingClientRect();
  popover.style.setProperty("--dtf-available-width", `${Math.max(0, bounds.right - bounds.left - EDGE * 2)}px`);
  const overflow = rect.left + popover.offsetWidth - (bounds.right - EDGE);
  const shift = overflow > 0 ? Math.max(0, Math.min(overflow, rect.left - bounds.left - EDGE)) : 0;
  popover.style.setProperty("--dtf-shift", `${-shift}px`);
  const below = bounds.bottom - rect.bottom - GAP - EDGE;
  const above = rect.top - bounds.top - GAP - EDGE;
  popover.dataset.placement = popover.offsetHeight > below && above > below ? "top" : "bottom";
}

/**
 * Las tarjetas del módulo animan su entrada con transform, lo que crea contextos de apilamiento:
 * sin elevarlas, la tarjeta siguiente taparía el selector. Mientras está abierto se eleva cada
 * ancestro con transform o filtro y sin z-index propio; al cerrar se restauran sus estilos.
 */
function raiseStackingAncestors(node: HTMLElement) {
  const changed: { element: HTMLElement; zIndex: string; position: string }[] = [];
  for (let element = node.parentElement; element && element !== document.body; element = element.parentElement) {
    const style = getComputedStyle(element);
    const stacks = [style.transform, style.filter].some(value => value && value !== "none");
    if (!stacks || style.zIndex !== "auto") continue;
    changed.push({ element, zIndex: element.style.zIndex, position: element.style.position });
    element.style.zIndex = "20";
    if (style.position === "static") element.style.position = "relative";
  }
  return () => changed.forEach(({ element, zIndex, position }) => {
    element.style.zIndex = zIndex;
    element.style.position = position;
  });
}
