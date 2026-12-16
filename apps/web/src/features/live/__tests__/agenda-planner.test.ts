import { expect, it } from "vitest";
import { clock, horizon, proposeDates, reviewDates, type Preferences } from "../agenda-planner";
const prefs: Preferences = { first: "2030-01-01", last: "2030-01-31", days: [2,4], time: "18:00", zone: "UTC", skip: ["2030-01-03"] };
const topics = ["a","b","c"].map(id => ({ id, title: id, minutes: 60 }));
const first = Date.parse("2030-01-01T18:00Z");
it("salta ocupación y festivos, conserva ajustes y admite sesiones contiguas", () => {
  const choices = proposeDates(topics, prefs, [{ start: first, end: first + 60000 }],
    { b: { local: "2030-01-10T17:00", locked: true } }, first - 1);
  expect(choices.a.local).toBe("2030-01-08T18:00");
  expect(choices.b.local).toBe("2030-01-10T17:00");
  expect(choices.c.local).toBe("2030-01-10T18:00");
  expect(reviewDates(topics, prefs, [], choices, first - 1).every(r => !r.error)).toBe(true);
});
it("bloquea cruces y falta de espacio antes de un aula existente", () => {
  const list = [topics[0], { ...topics[1], scheduled: "2030-01-01T18:30Z" }];
  const choices = proposeDates(list, prefs, [], {}, first - 1);
  expect(choices.a.local).toBe("");
  choices.a.local = "2030-01-01T18:00";
  expect(reviewDates(list, prefs, [], choices, first - 1)[0].error).toMatch(/Invade/);
  expect(reviewDates(topics, prefs, [{ start: first, end: first + 1 }], choices, first - 1)[0].error).toMatch(/ocupado/);
  expect(() => horizon({ ...prefs, last: "2031-01-01" })).toThrow();
});
it("conserva la hora local y rechaza horas ambiguas o inexistentes", () => {
  const ny = clock("America/New_York");
  expect(ny.instant("2030-03-10T02:30")).toBeNaN();
  expect(ny.instant("2030-11-03T01:30")).toBeNaN();
  expect(ny.instant("2030-03-11T18:00")).toBe(Date.parse("2030-03-11T22:00Z"));
  expect(ny.instant("2030-03-09T18:00")).toBe(Date.parse("2030-03-09T23:00Z"));
});
