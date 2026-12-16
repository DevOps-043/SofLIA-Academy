export type Slot = { start: number; end: number };
export type Topic = { id: string; title: string; minutes: number; description?: string; scheduled?: string };
export type Choice = { local: string; locked: boolean };
export type Preferences = { first: string; last: string; time: string; zone: string; days: number[]; skip: string[] };
export type Availability = { busy: Slot[]; verified: boolean };
export const dayMs = 86400000;
export const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const overlaps = (a: Slot, b: Slot) => a.start < b.end && b.start < a.end;

export function clock(zone: string) {
  const formatter = new Intl.DateTimeFormat("sv-SE", { timeZone: zone, year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const display = (ms: number) => formatter.format(ms).replace(" ", "T");
  function instant(local: string) {
    const wall = Date.parse(local + ":00Z");
    if (!Number.isFinite(wall)) return NaN;
    // Rechazar horas inexistentes o repetidas en transiciones de horario estacional.
    const candidates = new Set<number>();
    for (const sample of [wall - dayMs, wall + dayMs]) {
      const ms = wall + sample - Date.parse(display(sample) + ":00Z");
      if (display(ms) === local) candidates.add(ms);
    }
    return candidates.size === 1 ? [...candidates][0] : NaN;
  }
  return { display, instant };
}

export function horizon(p: Preferences) {
  const start = Date.parse(p.first);
  const end = Date.parse(p.last);
  if (!Number.isFinite(start + end) || end < start || end - start > 180 * dayMs || !p.time || !p.days.length)
    throw new Error("Selecciona días, hora y un intervalo de hasta 180 días.");
  return { start: start - dayMs, end: end + 2 * dayMs };
}

export function proposeDates(topics: Topic[], preferences: Preferences, busy: Slot[], choices: Record<string, Choice>, now: number) {
  horizon(preferences);
  const { instant, display } = clock(preferences.zone);
  const slots: number[] = [];
  for (let day = Date.parse(preferences.first); day <= Date.parse(preferences.last); day += dayMs) {
    if (!preferences.days.includes(new Date(day).getUTCDay()) || preferences.skip.includes(isoDay(day))) continue;
    const start = instant(isoDay(day) + "T" + preferences.time);
    if (start > now) slots.push(start);
  }
  const result: Record<string, Choice> = {};
  let cursor = now;
  const fixed = (topic: Topic) => topic.scheduled ? Date.parse(topic.scheduled) :
    choices[topic.id]?.locked ? instant(choices[topic.id].local) : undefined;
  topics.forEach((topic, index) => {
    const bound = topics.slice(index + 1).map(fixed).find(ms => ms !== undefined) ?? Infinity;
    const reserved = fixed(topic);
    const duration = topic.minutes * 60000;
    const start = reserved ?? slots.find(start => start >= cursor && start + duration <= bound &&
      !busy.some(item => overlaps(item, { start, end: start + duration })));
    result[topic.id] = reserved !== undefined && !topic.scheduled ? choices[topic.id] :
      { local: start === undefined ? "" : display(start), locked: !!topic.scheduled };
    if (start !== undefined && Number.isFinite(start)) cursor = Math.max(cursor, start + duration);
  });
  return result;
}

export function reviewDates(topics: Topic[], p: Preferences, busy: Slot[], choices: Record<string, Choice>, now: number) {
  const { instant } = clock(p.zone);
  let cursor = now;
  return topics.map((topic, index) => {
    const local = choices[topic.id]?.local ?? "";
    const start = topic.scheduled ? Date.parse(topic.scheduled) : instant(local);
    const end = start + topic.minutes * 60000;
    const date = local.slice(0, 10);
    const error = topic.scheduled ? "" : !local ? "Sin espacio. Amplía el intervalo o ajusta la fecha." :
      !Number.isFinite(start) ? "Hora inexistente o ambigua." :
      start <= now || date < p.first || date > p.last || p.skip.includes(date) ? "Fecha fuera del periodo permitido." :
      topics.slice(index + 1).some(next => next.scheduled && Date.parse(next.scheduled) < end) ? "Invade una sesión programada." :
      start < cursor ? "Cruce o secuencia incorrecta." :
      busy.some(item => overlaps(item, { start, end })) ? "Horario ocupado." : "";
    if (Number.isFinite(end)) cursor = Math.max(cursor, end);
    return { topic, start, end, error };
  });
}
