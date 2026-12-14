import { fireEvent } from "@testing-library/react";
import { LIVE_DATE_TIME_VALUE_SELECTOR } from "../components/LiveDateTimeField";

/** Input que envía el valor de un LiveDateTimeField a partir de su botón (o de un contenedor). */
export function liveDateTimeInput(control: Element): HTMLInputElement {
  const field = control.closest("[data-live-datetime-field]") ?? control;
  const input = field.querySelector<HTMLInputElement>(LIVE_DATE_TIME_VALUE_SELECTOR);
  if (!input) throw new Error("No se encontró el valor del selector de fecha y hora.");
  return input;
}

/** Fija 'YYYY-MM-DDTHH:mm' como si se hubiera elegido en el selector (camino documentado del componente). */
export function setLiveDateTime(control: Element, value: string) {
  fireEvent.change(liveDateTimeInput(control), { target: { value } });
}
