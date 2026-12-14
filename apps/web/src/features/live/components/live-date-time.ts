import { format } from "date-fns";
import { es } from "date-fns/locale";

/*
 * Utilidades puras de LiveDateTimeField. El valor es una hora de pared 'YYYY-MM-DDTHH:mm',
 * igual que el de `datetime-local`: no se convierte a instante para no depender de la zona
 * del navegador (administración puede interpretarlo en otra zona).
 */

const VALUE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/;
const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const MINUTES_PER_DAY = 24 * 60;

/** Hora propuesta al elegir un día sin hora previa. */
export const DEFAULT_TIME = "09:00";
export const DEFAULT_MINUTE_STEP = 15;

/** Día y hora de pared: 'YYYY-MM-DD' y 'HH:mm'. Se comparan como texto. */
export interface WallDateTime {
  day: string;
  time: string;
}

const pad = (value: number) => String(value).padStart(2, "0");

export const isWallTime = (value: string) => TIME_PATTERN.test(value);

/** Día civil 'YYYY-MM-DD' de una fecha local. */
export const dayKey = (date: Date) => format(date, "yyyy-MM-dd");

/** Fecha local del día 'YYYY-MM-DD'; undefined si el día no existe (p. ej. 30 de febrero). */
export function dayDate(key: string): Date | undefined {
  const match = DAY_PATTERN.exec(key);
  if (!match) return undefined;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : undefined;
}

/** Valor normalizado a 'YYYY-MM-DDTHH:mm'; '' si está vacío y undefined si no es válido. */
export function normalizeLiveDateTime(value: string | null | undefined): string | undefined {
  if (!value) return "";
  const match = VALUE_PATTERN.exec(value);
  if (!match || !dayDate(`${match[1]}-${match[2]}-${match[3]}`) || !isWallTime(`${match[4]}:${match[5]}`)) return undefined;
  return value.slice(0, 16);
}

export function splitLiveDateTime(value: string): WallDateTime | undefined {
  return value ? { day: value.slice(0, 10), time: value.slice(11, 16) } : undefined;
}

export const joinLiveDateTime = (day: string, time: string) => `${day}T${time}`;

/** Hora de pared local de una fecha, en el formato del valor (útil para `min`). */
export const toLiveDateTimeValue = (date: Date) => format(date, "yyyy-MM-dd'T'HH:mm");

/** «8:00 p. m.» */
export function formatClock(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  return `${hours % 12 || 12}:${pad(minutes)} ${hours < 12 ? "a. m." : "p. m."}`;
}

/** «dom 13 dic 2026 · 8:00 p. m.» */
export function formatLiveDateTime(value: string) {
  const parts = splitLiveDateTime(value);
  const day = parts && dayDate(parts.day);
  return parts && day ? `${format(day, "EEE d MMM yyyy", { locale: es })} · ${formatClock(parts.time)}` : "";
}

/** «diciembre 2026» */
export const formatMonth = (month: Date) => format(month, "MMMM yyyy", { locale: es });

/** «domingo, 13 de diciembre de 2026» */
export const formatDayLabel = (day: Date) => format(day, "EEEE, d 'de' MMMM 'de' yyyy", { locale: es });

/** «lu», «ma»… */
export const formatWeekday = (day: Date) => format(day, "EEEEEE", { locale: es });

/** Paso entre horarios rápidos, acotado a valores útiles. */
export function normalizeStep(step: number | undefined) {
  const minutes = Math.round(step ?? DEFAULT_MINUTE_STEP);
  return Number.isFinite(minutes) && minutes >= 1 ? Math.min(minutes, MINUTES_PER_DAY / 2) : DEFAULT_MINUTE_STEP;
}

const toTime = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

/** Horarios rápidos del día cada `step` minutos. */
export function timeSlots(step: number) {
  const slots: string[] = [];
  for (let minutes = 0; minutes < MINUTES_PER_DAY; minutes += step) slots.push(toTime(minutes));
  return slots;
}

/** Primer horario alineado al paso desde `time`; si ya no cabe en el día, la propia hora. */
export function firstSlotFrom(time: string, step: number) {
  const [hours, minutes] = time.split(":").map(Number);
  const aligned = Math.ceil((hours * 60 + minutes) / step) * step;
  return aligned < MINUTES_PER_DAY ? toTime(aligned) : time;
}

/** Indica si el día y la hora quedan antes del mínimo permitido. */
export function isBeforeMin(day: string, time: string | undefined, min: WallDateTime | undefined) {
  if (!min) return false;
  return day < min.day || (day === min.day && time !== undefined && time < min.time);
}

/** Hora al elegir un día: conserva la anterior o propone 09:00, sin quedar antes del mínimo. */
export function defaultTimeFor(day: string, previous: string | undefined, min: WallDateTime | undefined, step: number) {
  const time = previous ?? DEFAULT_TIME;
  return isBeforeMin(day, time, min) && min?.day === day ? firstSlotFrom(min.time, step) : time;
}
