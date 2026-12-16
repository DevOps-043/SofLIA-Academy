import "server-only";
import { prepareVideoSession, videoProviderForNewSession, videoRequest, videoSessionPath } from "../video-sdk.server";
import { z } from "zod";
import { createHash } from "node:crypto";
import type { LiveContext } from "../server";
import { checked, LiveError } from "../errors";
import { scheduleSchema } from "../schemas";
import { zoomRequest } from "../zoom.server";
import { logger } from "@/lib/utils/logger";
import { LIVE_SESSION_COLUMNS } from "../columns";
import {
  claimPlatformHost,
  verifyAutomaticRecording,
  preflightRecordingHost,
} from "../recordings/platform-hosts.server";
import { recordingDb } from "../recordings/database";
import { createAdminSupabase } from '@/lib/course-import/admin-client';
import type { StudioState } from '../live-studio.contract';

type HybridTemplate = { publicationId: string; templateId: string; state: StudioState; stageAssets: () => Promise<string[]> };
type RepeatedSession = { sourceId: string; sourceRevision: number; stageAssets: () => Promise<string[]> };
export async function scheduleSession(context: LiveContext, body: unknown, hybrid?: HybridTemplate, repeat?: RepeatedSession) {
  if (!context.canTeach)
    throw new LiveError(403, "Necesitas el rol de instructor");
  const { request_id: requestId, ...input } = scheduleSchema.parse(body);
  const provider = videoProviderForNewSession();
  if ((hybrid || repeat) && provider !== "zoom-video") throw new LiveError(409, "Programa la preparación con Video SDK habilitado");
  const course = checked(
    await context.db
      .from("courses")
      .select("id,instructor_id,hybrid_organization_id")
      .eq("id", input.course_id)
      .maybeSingle(),
  );
  if (!course || course.instructor_id !== context.userId)
    throw new LiveError(403, "Solo puedes programar los cursos de tu autoría");
  if (course.hybrid_organization_id && !hybrid && !repeat)
    throw new LiveError(409, "Selecciona una plantilla aprobada en Talleres híbridos");
  const payloadHash = createHash("sha256")
    .update(JSON.stringify(hybrid ? { ...input, publication: hybrid.publicationId, template: hybrid.templateId }
      : repeat ? { ...input, repeat_source: repeat.sourceId } : input))
    .digest("hex");
  const reservation = await context.db.from("live_scheduling_requests").insert({
    id: requestId,
    organization_id: context.orgId,
    user_id: context.userId,
    payload_hash: payloadHash,
  });
  if (reservation.error?.code === "23505") {
    const previous = checked(
      await context.db
        .from("live_scheduling_requests")
        .select("payload_hash,state,session_id")
        .eq("id", requestId)
        .eq("organization_id", context.orgId)
        .eq("user_id", context.userId)
        .maybeSingle(),
    );
    if (!previous || previous.payload_hash !== payloadHash)
      throw new LiveError(409, "La solicitud ya existe con otros datos");
    if (previous.state === "completed" && previous.session_id) {
      const session = checked(
        await context.db
          .from("live_sessions")
          .select(LIVE_SESSION_COLUMNS)
          .eq("id", previous.session_id)
          .single(),
      );
      if (session?.video_provider === "zoom-video") return { session };
      const credentials = checked(
        await context.db
          .from("live_zoom_credentials")
          .select("host_id")
          .eq("session_id", previous.session_id)
          .single(),
      );
      if (!session || !credentials)
        throw new LiveError(
          503,
          "La sesión programada necesita reconciliación.",
        );
      await preflightRecordingHost(
        credentials.host_id,
        session.session_type === "webinar",
      );
      await verifyAutomaticRecording(session, credentials.host_id);
      return { session };
    }
    // Solo una solicitud `failed` (sin sesión de video o ya compensada) se reintenta con el mismo
    // identificador. Plantillas híbridas y reimparticiones copian archivos antes de crear el video
    // y piden al usuario «reintenta la misma solicitud»; antes la reimpartición quedaba bloqueada aquí.
    if (!(hybrid || repeat || provider === "zoom-video") || previous.state !== "failed")
      throw new LiveError(409, previous.state === "pending"
        ? "La programación de esta solicitud sigue en curso. Espera unos segundos y vuelve a consultar; si continúa así, solicita revisión."
        : "La programación está pendiente o requiere revisión. No reintentes con una nueva solicitud hasta verificar Zoom.");
    const retried = checked(await context.db.from("live_scheduling_requests")
      .update({ state: "pending" }).eq("id", requestId)
      .eq("organization_id", context.orgId).eq("user_id", context.userId)
      .eq("state", "failed").is("session_id", null).select("id").maybeSingle());
    if (!retried) throw new LiveError(409, "La programación ya se está reintentando");
  } else {
    checked(reservation);
  }
  let videoRemoteId: string | undefined;
  let videoRequested = false;
  let meetingId: string | undefined;
  let host: string | undefined;
  const resource = input.session_type === "webinar" ? "webinars" : "meetings";
  try {
    if (provider === "zoom-video") {
      const paths = hybrid ? await hybrid.stageAssets() : repeat ? await repeat.stageAssets() : [];
      videoRequested = true;
      const prepared = await prepareVideoSession(requestId);
      videoRemoteId = prepared.remoteId;
      const request = {
        p_request: requestId, p_remote: prepared.remoteId, p_password: prepared.password, p_account: prepared.account,
        p_session: { ...input, organization_id: context.orgId, instructor_id: context.userId },
      };
      const finalized = hybrid ? await createAdminSupabase().rpc("finalize_hybrid_video_session", {
        ...request, p_publication: hybrid.publicationId, p_template: hybrid.templateId, p_state: hybrid.state, p_assets: paths,
      }) : repeat ? await context.db.rpc("live_finalize_repeat_video_session", {
        ...request, p_source: repeat.sourceId, p_expected: repeat.sourceRevision, p_assets: paths,
      }) : await context.db.rpc("live_finalize_video_session", request);
      if (repeat && finalized.error) {
        const { repeatFailure } = await import('./repeat-session.service');
        throw repeatFailure(finalized.error.message);
      }
      if (hybrid && finalized.error?.message === 'HYBRID_SCHEDULING_SLOT_TAKEN') {
        throw new LiveError(409, 'Ya hay una sesión de esta plantilla a esa hora. Actualiza el estado de la programación.');
      }
      if (hybrid && finalized.error?.message === 'HYBRID_PREPARATION_INVALID') {
        throw new LiveError(409, 'No se confirmó la preparación de la plantilla. Se conserva la solicitud; actualiza su estado antes de reintentar.');
      }
      const session = checked(finalized);
      return { session };
    }
    host = await claimPlatformHost(
      context,
      requestId,
      input.starts_at,
      input.duration_minutes,
      input.session_type === "webinar",
    );
    const meeting = z
      .object({
        id: z.union([
          z.string().regex(/^\d{9,11}$/),
          z.number().int().positive(),
        ]),
        password: z.string().max(100).optional(),
      })
      .parse(
        await zoomRequest(
          `/users/${encodeURIComponent(host)}/${resource}`,
          "POST",
          {
            topic: input.title,
            type: input.session_type === "webinar" ? 5 : 2,
            start_time: input.starts_at,
            duration: input.duration_minutes,
            timezone: "UTC",
            settings:
              input.session_type === "webinar"
                ? {
                    approval_type: 2,
                    automatic_recording: "cloud",
                    on_demand: false,
                  }
                : {
                    automatic_recording: "cloud",
                    join_before_host: false,
                    waiting_room: true,
                    mute_upon_entry: true,
                    approval_type: 2,
                  },
          },
        ),
      );
    meetingId = String(meeting.id);
    await verifyAutomaticRecording(
      {
        session_type: input.session_type,
        zoom_meeting_id: input.session_type === "meeting" ? meetingId : null,
        zoom_webinar_id: input.session_type === "webinar" ? meetingId : null,
      },
      host,
    );
    const session = checked(
      await context.db.rpc("live_finalize_session", {
        p_request: requestId,
        p_host: host,
        p_password: meeting.password || "",
        p_session: {
          ...input,
          organization_id: context.orgId,
          instructor_id: context.userId,
          ...(input.session_type === "webinar"
            ? { zoom_webinar_id: meetingId }
            : { zoom_meeting_id: meetingId }),
        },
      }),
    );
    return { session };
  } catch (error) {
    // A lost HTTP response may hide a committed transaction: reconcile before compensation.
    const saved = await context.db
      .from("live_scheduling_requests")
      .select("state,session_id")
      .eq("id", requestId)
      .maybeSingle();
    if (saved.data?.state === "completed" && saved.data.session_id)
      return {
        session: checked(
          await context.db
            .from("live_sessions")
            .select(LIVE_SESSION_COLUMNS)
            .eq("id", saved.data.session_id)
            .single(),
        ),
      };
    let state: "failed" | "uncertain" = provider === "zoom-video" && !videoRequested ? "failed" : "uncertain";
    if (provider === "zoom-video" && videoRemoteId && !saved.error) {
      try { await videoRequest(`/videosdk/sessions/${videoSessionPath(videoRemoteId)}`, "DELETE"); state = "failed"; }
      catch { logger.error("La compensación Video SDK requiere reconciliación", { requestId }); }
    }
    if (meetingId && !saved.error) {
      try {
        await zoomRequest(`/${resource}/${meetingId}`, "DELETE");
        state = "failed";
      } catch {
        logger.error("La compensación de la sesión requiere reconciliación", {
          requestId,
        });
      }
    }
    await context.db
      .from("live_scheduling_requests")
      .update({ state })
      .eq("id", requestId)
      .eq("state", "pending");
    if (state === "failed" || !host)
      await recordingDb(context.db)
        .from("live_zoom_host_slots")
        .update({ released: true })
        .eq("request_id", requestId);
    logger.error("Falló la programación de la sesión", { requestId, state });
    throw error;
  }
}
