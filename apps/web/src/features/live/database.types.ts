import type { Database } from "@/lib/supabase/types";
import type { Json } from "@/lib/supabase/types";
import type { LiveActivity, LiveMessage, LiveSession } from "./types";
type Table<R> = {
  Row: { [K in keyof R]: R[K] };
  Insert: Partial<R>;
  Update: Partial<R>;
  Relationships: [];
};
type LiveTables = {
  live_session_repetitions: Table<{ session_id: string; source_session_id: string; organization_id: string; actor_id: string; created_at: string }>;
  live_agenda_proposals: Table<{
    organization_id: string; instructor_id: string; artifact_id: string; revision: number;
    title: string; agenda: Json; updated_at: string;
  }>;
  instructor_calendar_connections: Table<{
    user_id: string; provider: string; encrypted_tokens: string; updated_at: string;
  }>;
  instructor_calendar_events: Table<{ session_id: string; provider: string; remote_id: string | null }>;
  live_video_credentials: Table<{ session_id: string; session_name: string; remote_id: string; password: string; account_id: string }>;
  live_studio_assets: Table<{ path: string; session_id: string | null; status: 'staged' | 'attached' | 'purging'; created_at: string }>;
  live_studio_state: Table<{ session_id: string; revision: number; state: Json; updated_at: string }>;
  live_studio_commands: Table<{ session_id: string; user_id: string; id: string; payload_hash: string; revision: number; created_at: string }>;

  live_studio_tutor_turns: Table<{
    session_id: string; user_id: string; post_id: string; attempt_id: string;
    started_at: string; answer: string | null;
  }>;
  live_workspace_consents: Table<{ session_id: string; user_id: string; policy_version: number; ai_enabled: boolean }>;
  live_workspace_policies: Table<{ organization_id: string; version: number; ai_enabled: boolean; telemetry_enabled: boolean; retention_days: number }>;
  live_session_ratings: Table<{ session_id: string; user_id: string; rating: number; comment: string | null; created_at: string; updated_at: string }>;
  live_session_presence_peaks: Table<{ session_id: string; peak_connected: number; peak_at: string }>;
  live_studio_chat_log: Table<{
    session_id: string; user_id: string; message_id: string; instructor: boolean; question: boolean;
    room_id: string | null; content: string; created_at: string;
  }>;
  live_studio_private_tutor_turns: Table<{
    id: string; session_id: string; user_id: string; question: string; answer_chars: number; practice_id: string | null; created_at: string;
  }>;
  live_session_metric_insights: Table<{
    session_id: string; insights: Json; model: string | null; locale: 'es' | 'en' | 'pt'; generated_by: string | null; generated_at: string;
  }>;
  organization_instructors: Table<{
    organization_id: string;
    user_id: string;
    zoom_user_id: string | null;
    created_at: string;
  }>;
  live_sessions: Table<LiveSession>;
  live_zoom_credentials: Table<{
    session_id: string;
    host_id: string;
    password: string;
  }>;
  live_messages: Table<LiveMessage>;
  live_transcripts: Table<{
    id: string;
    session_id: string;
    source_id: string;
    speaker: string;
    content: string;
    spoken_at: string;
    created_at: string;
  }>;
  live_activities: Table<LiveActivity>;
  live_quiz_keys: Table<{ activity_id: string; correct_option: number }>;
  live_activity_responses: Table<{
    activity_id: string;
    user_id: string;
    answer: number | null;
    is_correct: boolean | null;
    created_at: string;
  }>;
  live_attendance: Table<{
    session_id: string;
    user_id: string;
    joined_at: string;
    last_seen_at: string;
    present_seconds: number;
  }>;
  live_private_messages: Table<{
    id: string;
    session_id: string;
    user_id: string;
    question: string;
    answer: string;
    created_at: string;
  }>;
  live_session_audiences: Table<{
    session_id: string;
    mode: "course" | "organization" | "selected";
    user_ids: string[];
    team_ids: string[];
    revision: number;
  }>;
  hybrid_publication_live_sessions: Table<{ session_id: string; template_id: string; publication_id: string }>;
  live_session_reruns: Table<{
    session_id: string; source_session_id: string; requested_by: string | null; instructor_id: string | null; created_at: string;
  }>;
  live_scheduling_requests: Table<{
    id: string;
    organization_id: string;
    user_id: string;
    payload_hash: string;
    state: "pending" | "completed" | "failed" | "uncertain";
    session_id: string | null;
    created_at: string;
  }>;
};
type LiveFunctions = {
  live_repeat_source: { Args: { p_org: string; p_actor: string; p_source: string }; Returns: Json };
  live_finalize_repeat_video_session: { Args: { p_request: string; p_session: Json; p_remote: string; p_password: string; p_account: string; p_source: string; p_expected: number; p_assets: string[] }; Returns: LiveSession };
  live_participant_allowed: { Args: { p_org: string; p_session: string; p_user: string }; Returns: boolean };
  live_read_session_audience: { Args: { p_org: string; p_session: string; p_user: string; p_query: string; p_offset: number }; Returns: Json };
  live_record_session_rerun: { Args: { p_org: string; p_actor: string; p_source: string; p_session: string }; Returns: undefined };
  live_session_audience_members: { Args: { p_org: string; p_session: string; p_user: string; p_query: string; p_offset: number }; Returns: Json };
  live_save_session_audience: {
    Args: { p_org: string; p_session: string; p_user: string; p_revision: number; p_mode: string; p_users: string[]; p_teams: string[] };
    Returns: number;
  };
  live_apply_video_lifecycle: { Args: { p_session: string; p_account: string; p_name: string; p_instance: string; p_start: string; p_end?: string }; Returns: string };
  live_session_administration: { Args: { p_org: string; p_user: string; p_session: string; p_offset?: number }; Returns: Json };
  live_edit_session: { Args: { p_org: string; p_user: string; p_session: string; p_expected: number; p_action: string; p_instructor?: string; p_starts?: string; p_zone?: string }; Returns: LiveSession };
  live_reserve_session_invitation: { Args: { p_org: string; p_user: string; p_session: string; p_starts: string; p_provider: string }; Returns: undefined };

  instructor_course_learner_metrics: {
    Args: { p_org: string; p_user: string; p_course: string; p_learners: string[] };
    Returns: {
      user_id: string; lessons_completed: number; minutes_spent: number; activities_completed: number;
      sessions_attended: number; last_accessed_at: string | null;
    }[];
  };
  instructor_session_attendee_emails: {
    Args: { p_org: string; p_user: string; p_session: string };
    Returns: string[];
  };
  create_instructor_learning_path: {
    Args: { p_org: string; p_user: string; p_id: string; p_title: string; p_description: string; p_courses: string[] };
    Returns: string;
  };
  notify_instructor_course: {
    Args: {
      p_org: string; p_user: string; p_course: string; p_request: string; p_kind: string;
      p_title: string; p_message: string; p_url: string; p_learner?: string;
    };
    Returns: number;
  };
  live_finalize_video_session: { Args: { p_request: string; p_session: Json; p_remote: string; p_password: string; p_account: string }; Returns: LiveSession };
  live_studio_claim_asset_gc: { Args: { p_limit: number }; Returns: string[] };
  live_studio_purge: { Args: Record<string, never>; Returns: undefined };
  live_session_metrics_purge: { Args: Record<string, never>; Returns: undefined };
  live_rate_session: { Args: { p_org: string; p_user: string; p_session: string; p_rating: number; p_comment?: string | null }; Returns: Json };
  live_studio_mark_attendance: { Args: { p_org: string; p_user: string; p_session: string; p_connected: number }; Returns: undefined };
  live_studio_commit: { Args: { p_org: string; p_user: string; p_session: string; p_id: string; p_hash: string; p_expected: number; p_type: string; p_state: Json }; Returns: number };

  live_studio_tutor_turn: {
    Args: { p_org: string; p_user: string; p_session: string; p_post: string; p_attempt: string;
      p_action: string; p_policy: number; p_answer?: string; p_sources?: string[] };
    Returns: boolean;
  };
  live_workspace_snapshot: {
    Args: { p_org: string; p_user: string; p_session: string };
    Returns: Json;
  };
  live_workspace_ai_context: { Args: { p_org: string; p_user: string; p_session: string }; Returns: Json };
  live_workspace_command: {
    Args: { p_org: string; p_user: string; p_session: string; p_id: string; p_command: Json };
    Returns: Json;
  };
  live_workspace_purge: { Args: Record<string, never>; Returns: undefined };
  live_catalog: {
    Args: {
      p_org: string;
      p_user: string;
      p_teaching: boolean;
      p_instructor?: string;
      p_offset: number;
      p_limit: number;
      p_course_offset: number;
      p_instructor_offset: number;
      p_period?: string;
    };
    Returns: Json;
  };
  live_course_scheduling_guide: {
    Args: { p_org: string; p_actor: string; p_course: string }; Returns: Json;
  };
  reserve_hybrid_template_schedule: {
    Args: { p_org: string; p_actor: string; p_publication: string; p_template: string; p_request: string; p_starts: string }; Returns: Json;
  };
  live_finalize_session: {
    Args: {
      p_request: string;
      p_session: Json;
      p_host: string;
      p_password: string;
    };
    Returns: LiveSession;
  };
  live_publish_activity: {
    Args: { p_session: string; p_activity: Json; p_correct: number | null };
    Returns: LiveActivity;
  };
};
export type LiveDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables" | "Functions"> & {
    Tables: Database["public"]["Tables"] & LiveTables;
    Functions: Database["public"]["Functions"] & LiveFunctions;
  };
};
