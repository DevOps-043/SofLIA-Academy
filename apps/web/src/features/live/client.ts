"use client";
export async function liveFetch<T>(
  url: string,
  body?: unknown,
  method = "POST",
): Promise<T> {
  const options: RequestInit = body === undefined
      ? { cache: "no-store" }
      : {
          method,
          credentials: "same-origin",
          ...(body instanceof FormData
            ? { body }
            : {
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
              }),
        };
  let response: Response;
  try { response = await fetch(url, options); }
  catch { throw new Error('No se pudo conectar con Academy. Revisa tu conexión y vuelve a intentarlo.'); }
  let data: unknown;
  try { data = await response.json(); }
  catch { throw new Error('Academy no pudo devolver una respuesta válida. Vuelve a intentarlo.'); }
  if (!response.ok) {
    const message = data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
      ? data.error : 'No se pudo completar la solicitud';
    const code = data && typeof data === 'object' && 'code' in data && typeof data.code === 'string' ? data.code : undefined;
    throw new Error(message, { cause: code });
  }
  return data as T;
}
export const liveDate = (value: string) =>
  new Intl.DateTimeFormat("es-MX", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
