const LOCALES: Record<string, string> = { es: "es-MX", en: "en-US", pt: "pt-BR" };

export function sessionLocale(language: string | undefined): string {
  return LOCALES[(language ?? "es").slice(0, 2)] ?? LOCALES.es;
}

export interface SessionDateParts {
  day: string;
  month: string;
  weekday: string;
  time: string;
  full: string;
}

export function sessionDateParts(startsAt: string, language: string | undefined): SessionDateParts {
  const date = new Date(startsAt);
  const locale = sessionLocale(language);
  const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, options).format(date);
  return {
    day: part({ day: "2-digit" }),
    month: part({ month: "short" }).replace(".", ""),
    weekday: part({ weekday: "short" }).replace(".", ""),
    time: part({ hour: "numeric", minute: "2-digit" }),
    full: part({ dateStyle: "medium", timeStyle: "short" }),
  };
}
