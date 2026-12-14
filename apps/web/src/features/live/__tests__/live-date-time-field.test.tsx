import { useState, type FormEvent } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveDateTimeField, type LiveDateTimeFieldProps } from "../components/LiveDateTimeField";
import { liveDateTimeInput, setLiveDateTime } from "./live-date-time.fixture";

// Solo se fija la fecha del sistema (domingo 13 de diciembre de 2026, 10:00); los temporizadores siguen reales.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 13, 10, 0));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

type ControlledProps = Omit<LiveDateTimeFieldProps, "value" | "onChange" | "id"> & { initial?: string; onChange?: (value: string) => void };

/** Uso controlado con <label htmlFor>, como en los formularios del módulo. */
function Controlled({ initial = "", onChange, ...props }: ControlledProps) {
  const [value, setValue] = useState(initial);
  return <>
    <label htmlFor="fecha">Fecha de la sesión</label>
    <LiveDateTimeField id="fecha" value={value} onChange={next => { setValue(next); onChange?.(next); }} {...props} />
  </>;
}

/** Formulario no controlado que registra lo que envía FormData. */
function UncontrolledForm({ submitted, ...props }: Omit<LiveDateTimeFieldProps, "id" | "name"> & { submitted: (value: FormDataEntryValue | null) => void }) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submitted(new FormData(event.currentTarget).get("starts"));
  }
  return <form onSubmit={submit}>
    <label htmlFor="inicio">Inicio</label>
    <LiveDateTimeField id="inicio" name="starts" {...props} />
    <button type="submit">Guardar</button>
    <button type="reset">Reiniciar</button>
  </form>;
}

const trigger = (name = "Fecha de la sesión") => screen.getByRole("button", { name });
const dialog = () => screen.getByRole("dialog", { name: "Elegir fecha y hora" });
const inDialog = (name: string) => within(dialog()).getByRole("button", { name });
const press = (key: string, init: Record<string, unknown> = {}) => fireEvent.keyDown(document.activeElement!, { key, ...init });

describe("LiveDateTimeField", () => {
  it("muestra el valor en español o el marcador y anuncia el selector", () => {
    render(<Controlled />);
    expect(trigger()).toHaveTextContent("Elige fecha y hora");
    expect(trigger()).toHaveAttribute("aria-haspopup", "dialog");
    expect(trigger()).toHaveAttribute("aria-expanded", "false");
    cleanup();
    render(<Controlled initial="2026-12-13T20:00" />);
    expect(trigger()).toHaveTextContent("dom 13 dic 2026 · 8:00 p. m.");
  });

  it("abre el calendario del mes y se cierra con Listo o con un clic fuera", () => {
    render(<Controlled />);
    fireEvent.click(trigger());
    expect(trigger()).toHaveAttribute("aria-expanded", "true");
    expect(trigger()).toHaveAttribute("aria-controls", dialog().id);
    expect(within(dialog()).getByText("diciembre 2026")).toBeInTheDocument();
    expect(dialog()).toHaveTextContent(/lu\s*ma\s*mi\s*ju\s*vi\s*sá\s*do/);
    const today = inDialog("domingo, 13 de diciembre de 2026");
    expect(today).toHaveAttribute("aria-current", "date");
    expect(today).toHaveFocus();
    expect(inDialog("lunes, 30 de noviembre de 2026")).toHaveAttribute("data-outside");

    fireEvent.click(inDialog("Listo"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();

    fireEvent.click(trigger());
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("emite YYYY-MM-DDTHH:mm al elegir día y horario, y conserva la hora al cambiar de día", () => {
    const changed = vi.fn();
    render(<Controlled onChange={changed} />);
    fireEvent.click(trigger());
    fireEvent.click(inDialog("martes, 15 de diciembre de 2026"));
    expect(changed).toHaveBeenLastCalledWith("2026-12-15T09:00");
    expect(inDialog("martes, 15 de diciembre de 2026")).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(inDialog("8:00 p. m."));
    expect(changed).toHaveBeenLastCalledWith("2026-12-15T20:00");
    expect(inDialog("8:00 p. m.")).toHaveAttribute("aria-pressed", "true");
    expect(trigger()).toHaveTextContent("mar 15 dic 2026 · 8:00 p. m.");

    fireEvent.click(inDialog("jueves, 17 de diciembre de 2026"));
    expect(changed).toHaveBeenLastCalledWith("2026-12-17T20:00");
  });

  it("acepta cualquier minuto en Hora exacta, también antes de elegir el día", () => {
    const changed = vi.fn();
    render(<Controlled onChange={changed} />);
    fireEvent.click(trigger());
    fireEvent.change(within(dialog()).getByLabelText("Hora exacta"), { target: { value: "07:05" } });
    expect(changed).toHaveBeenLastCalledWith("2026-12-13T07:05");
    fireEvent.click(inDialog("martes, 15 de diciembre de 2026"));
    fireEvent.change(within(dialog()).getByLabelText("Hora exacta"), { target: { value: "08:43" } });
    expect(changed).toHaveBeenLastCalledWith("2026-12-15T08:43");
    expect(within(dialog()).getByLabelText("Hora exacta")).toHaveValue("08:43");
  });

  it("con min deshabilita días y horarios anteriores y propone el primer horario válido", () => {
    const changed = vi.fn();
    render(<Controlled min="2026-12-13T14:10" onChange={changed} />);
    fireEvent.click(trigger());
    const yesterday = inDialog("sábado, 12 de diciembre de 2026");
    expect(yesterday).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(yesterday);
    expect(changed).not.toHaveBeenCalled();
    expect(inDialog("Mes anterior")).toBeDisabled();
    expect(inDialog("2:00 p. m.")).toBeDisabled();
    expect(inDialog("2:15 p. m.")).toBeEnabled();
    expect(dialog()).toHaveTextContent("A partir de las 2:10 p. m.");

    fireEvent.click(inDialog("domingo, 13 de diciembre de 2026"));
    expect(changed).toHaveBeenLastCalledWith("2026-12-13T14:15");
    fireEvent.change(within(dialog()).getByLabelText("Hora exacta"), { target: { value: "13:00" } });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(within(dialog()).getByLabelText("Hora exacta")).toHaveAttribute("aria-invalid", "true");

    fireEvent.click(inDialog("lunes, 14 de diciembre de 2026"));
    expect(changed).toHaveBeenLastCalledWith("2026-12-14T14:15");
    expect(inDialog("2:00 p. m.")).toBeEnabled();
  });

  it("navega con el teclado y Escape cierra solo el selector", () => {
    render(<Controlled initial="2026-12-13T20:00" />);
    trigger().focus();
    press("ArrowDown");
    expect(inDialog("domingo, 13 de diciembre de 2026")).toHaveFocus();
    press("ArrowRight");
    expect(inDialog("lunes, 14 de diciembre de 2026")).toHaveFocus();
    press("ArrowDown");
    expect(inDialog("lunes, 21 de diciembre de 2026")).toHaveFocus();
    press("ArrowUp");
    press("ArrowLeft");
    expect(inDialog("domingo, 13 de diciembre de 2026")).toHaveFocus();
    press("Home");
    expect(inDialog("lunes, 7 de diciembre de 2026")).toHaveFocus();
    press("End");
    press("PageDown");
    expect(within(dialog()).getByText("enero 2027")).toBeInTheDocument();
    expect(inDialog("miércoles, 13 de enero de 2027")).toHaveFocus();
    press("PageUp");
    expect(within(dialog()).getByText("diciembre 2026")).toBeInTheDocument();

    inDialog("8:00 p. m.").focus();
    press("ArrowDown");
    expect(inDialog("8:15 p. m.")).toHaveFocus();

    // Un diálogo contenedor (p. ej. la hoja «Nueva sesión») escucha Escape en document: no debe recibirlo.
    const container = vi.fn();
    document.addEventListener("keydown", container, true);
    press("Escape");
    document.removeEventListener("keydown", container, true);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
    expect(container).not.toHaveBeenCalled();
  });

  it("Hoy conserva la hora y Borrar deja el valor vacío", () => {
    const changed = vi.fn();
    render(<Controlled initial="2026-12-20T18:30" onChange={changed} />);
    fireEvent.click(trigger());
    fireEvent.click(inDialog("Hoy"));
    expect(changed).toHaveBeenLastCalledWith("2026-12-13T18:30");
    fireEvent.click(inDialog("Borrar"));
    expect(changed).toHaveBeenLastCalledWith("");
    expect(inDialog("Borrar")).toBeDisabled();
    expect(trigger()).toHaveTextContent("Elige fecha y hora");
  });

  it("required bloquea el envío hasta elegir una fecha y avisa en el campo", () => {
    const submitted = vi.fn();
    render(<UncontrolledForm required submitted={submitted} />);
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(submitted).not.toHaveBeenCalled();
    expect(screen.getByText("Elige una fecha y hora.")).toBeInTheDocument();
    expect(trigger("Inicio")).toHaveAttribute("aria-invalid", "true");
    expect(trigger("Inicio")).toHaveFocus();

    fireEvent.click(trigger("Inicio"));
    fireEvent.click(inDialog("martes, 15 de diciembre de 2026"));
    fireEvent.click(inDialog("Listo"));
    expect(screen.queryByText("Elige una fecha y hora.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(submitted).toHaveBeenCalledWith("2026-12-15T09:00");
  });

  it("en modo no controlado envía el valor con name y vuelve al inicial al reiniciar el formulario", () => {
    const submitted = vi.fn();
    render(<UncontrolledForm defaultValue="2026-12-13T20:00" submitted={submitted} />);
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(submitted).toHaveBeenLastCalledWith("2026-12-13T20:00");

    fireEvent.click(trigger("Inicio"));
    fireEvent.click(inDialog("9:30 p. m."));
    fireEvent.click(inDialog("Listo"));
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(submitted).toHaveBeenLastCalledWith("2026-12-13T21:30");

    fireEvent.click(screen.getByRole("button", { name: "Reiniciar" }));
    expect(trigger("Inicio")).toHaveTextContent("dom 13 dic 2026 · 8:00 p. m.");

    // Camino documentado para pruebas: cambiar el input del valor; los textos no válidos se ignoran.
    setLiveDateTime(trigger("Inicio"), "2026-12-20T07:00");
    expect(trigger("Inicio")).toHaveTextContent("dom 20 dic 2026 · 7:00 a. m.");
    setLiveDateTime(trigger("Inicio"), "2026-02-30T07:00");
    expect(liveDateTimeInput(trigger("Inicio"))).toHaveValue("2026-12-20T07:00");
  });

  it("disabled desactiva el campo, no abre el selector y no envía el valor", () => {
    const submitted = vi.fn();
    const view = render(<UncontrolledForm defaultValue="2026-12-13T20:00" submitted={submitted} />);
    fireEvent.click(trigger("Inicio"));
    expect(dialog()).toBeInTheDocument();
    view.rerender(<UncontrolledForm defaultValue="2026-12-13T20:00" disabled submitted={submitted} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger("Inicio")).toBeDisabled();
    expect(liveDateTimeInput(trigger("Inicio"))).toBeDisabled();
    fireEvent.click(trigger("Inicio"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(submitted).toHaveBeenLastCalledWith(null);
  });

  it("usa aria-label como nombre cuando no hay etiqueta visible", () => {
    render(<LiveDateTimeField aria-label="Fecha y hora 1" defaultValue="2026-12-13T08:00" />);
    expect(screen.getByRole("button", { name: "Fecha y hora 1" })).toHaveAccessibleDescription("dom 13 dic 2026 · 8:00 a. m.");
  });
});
