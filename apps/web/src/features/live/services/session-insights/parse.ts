import { z } from 'zod';
import { clipText } from '../../session-metrics.text';

const item = (max: number) => z.string().transform(value => clipText(value, max)).pipe(z.string().min(1));
const list = (max: number) => z.array(z.unknown()).transform(values => values
  .flatMap(value => {
    const parsed = item(400).safeParse(value);
    return parsed.success ? [parsed.data] : [];
  }).slice(0, max));

const outputSchema = z.object({
  summary: item(800),
  chat_summary: z.string().default('').transform(value => clipText(value, 1200)),
  strengths: list(5).default([]),
  difficulties: list(5).default([]),
  recommendations: list(6),
});
export type SessionInsightsOutput = z.infer<typeof outputSchema>;

/** Tolera vallas de código y recorta cada campo; devuelve null si falta lo esencial. */
export function parseSessionInsightsOutput(text: string): SessionInsightsOutput | null {
  const unfenced = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const start = unfenced.indexOf('{');
  const end = unfenced.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = outputSchema.safeParse(JSON.parse(unfenced.slice(start, end + 1)));
    return parsed.success && parsed.data.recommendations.length ? parsed.data : null;
  } catch {
    return null;
  }
}
