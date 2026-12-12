"use client";

import { useEffect, useState } from "react";

const CLOCK_INTERVAL_MS = 30_000;

/**
 * Reloj compartido para las cuentas regresivas de las tarjetas. Un intervalo de 30 s basta para
 * etiquetas en minutos y evita re-renderizar la agenda cada segundo.
 */
export function useSessionClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), CLOCK_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}
