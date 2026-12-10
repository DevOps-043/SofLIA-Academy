import { z } from 'zod';

const revision = z.number().int().min(0).max(2147483647);
export const sessionAdministrationSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('reassign'), expected_revision: revision, instructor_id: z.string().uuid() }).strict(),
  z.object({ action: z.literal('reschedule'), expected_revision: revision,
    starts_at: z.string().datetime({ offset: true }).refine(value => Date.parse(value) > Date.now(), 'La fecha debe ser futura'),
    time_zone: z.string().min(1).max(100).refine(value => { try { new Intl.DateTimeFormat('es', { timeZone: value }); return true; } catch { return false; } }, 'Zona horaria inválida'),
  }).strict(),
]);
export interface SessionAdministration {
  revision: number;
  instructor_id: string;
  starts_at: string;
  duration_minutes: number;
  blocked_reason: 'state' | 'provider' | 'activity' | 'calendar' | null;
  course_instructor_name: string;
  session_instructor_name: string;
  instructors: { user_id: string; name: string }[];
  instructor_total: number;
  history: { id: string; action: 'reassign' | 'reschedule'; previous_instructor_name: string; instructor_name: string;
    previous_starts_at: string; starts_at: string; time_zone: string; revision: number; created_at: string; actor_name: string }[];
}

/** Resolver explícitamente la zona evita reinterpretar una hora en el equipo de otro administrador. */
export function sessionLocalInstant(local: string, zone: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) throw new Error('invalid');
  const [year, month, day, hour, minute] = local.split(/[-T:]/).map(Number);
  const center = Date.UTC(year, month - 1, day, hour, minute);
  const format = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const target = local.replace('T', ' ');
  // Los offsets vigentes se expresan en múltiplos de 15 minutos, incluido Nepal.
  const candidates: number[] = [];
  for (let offset = -14 * 60; offset <= 14 * 60; offset += 15) {
    const candidate = center + offset * 60000;
    if (format.format(new Date(candidate)) === target) candidates.push(candidate);
  }
  if (candidates.length !== 1) throw new Error(candidates.length ? 'ambiguous' : 'invalid');
  return new Date(candidates[0]).toISOString();
}
