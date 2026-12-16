import { z } from "zod";

export const agendaFile = z.object({
  version: z.literal(1),
  sessions: z.array(z.object({
    id: z.string().uuid(), title: z.string().trim().min(1).max(160),
    minutes: z.number().int().min(15).max(480), description: z.string().max(4000),
  }).strict()).min(1).max(24),
}).strict().refine(data => new Set(data.sessions.map(s => s.id)).size === data.sessions.length);

export const agendaSubmission = z.object({
  type: z.literal("agenda"), actor_id: z.string().uuid(), artifact_id: z.string().uuid(),
  organization_slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(100),
  revision: z.number().int().positive().max(2147483647), title: z.string().trim().min(1).max(160),
  agenda: agendaFile,
}).strict();
