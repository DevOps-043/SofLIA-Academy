import { z } from "zod";

const uuid = z.string().uuid();
const mode = z.enum(["course", "organization", "selected"]);
const users = z.array(uuid).max(500);
const teams = z.array(uuid).max(100);
const item = z.object({ id: uuid, name: z.string() });
const revision = z.number().int().min(0).max(2147483646);

export const audienceUpdateSchema = z.object({
  mode, revision, user_ids: users, team_ids: teams,
}).strict().refine(({ mode, user_ids, team_ids }) =>
  (mode === "selected" || (user_ids.length === 0 && team_ids.length === 0)) &&
  new Set(user_ids).size === user_ids.length && new Set(team_ids).size === team_ids.length,
  "Revisa los usuarios y equipos seleccionados.",
);

export const audienceDirectorySchema = z.object({
  mode, revision, user_ids: users, team_ids: teams, closed: z.boolean(),
  users: z.array(item).max(50), teams: z.array(item).max(50),
  selected_users: z.array(item).max(500), selected_teams: z.array(item).max(100),
  has_more: z.boolean(),
}).strict();

export type AudienceUpdate = z.infer<typeof audienceUpdateSchema>;
export type AudienceDirectory = z.infer<typeof audienceDirectorySchema>;
