import type { SupabaseClient } from '@supabase/supabase-js';

import { readAllSupabasePages, readSupabasePagesByIds } from '@/lib/api/pagination';
import type { Database } from '@/lib/supabase/types';

interface ResponseUserRow {
  id: string;
  username: string | null;
  display_name: string | null;
  first_name: string | null;
  last_name: string | null;
  profile_picture_url: string | null;
}

interface CourseQuestionResponseRow {
  id: string;
  question_id: string;
  course_id: string;
  user_id: string;
  content: string;
  parent_response_id: string | null;
  is_deleted: boolean | null;
  is_approved_answer?: boolean | null;
  is_instructor_answer?: boolean | null;
  created_at: string;
  attachment_url?: string | null;
  attachment_type?: string | null;
  attachment_data?: Record<string, unknown> | null;
  user: ResponseUserRow | null;
}

export interface ResponseTreeNode extends CourseQuestionResponseRow {
  replies: ResponseTreeNode[];
  reaction_count: number;
  user_reaction: string | null;
}

export async function readQuestionResponseTree(
  client: SupabaseClient<Database>,
  questionId: string,
  userId: string | undefined,
): Promise<ResponseTreeNode[]> {
  const { data: responses, error } = await readAllSupabasePages((from, to) => client
    .from('course_question_responses')
    .select('*, user:users!course_question_responses_user_id_fkey(id, username, display_name, first_name, last_name, profile_picture_url)')
    .eq('question_id', questionId)
    .eq('is_deleted', false)
    .order('created_at')
    .order('id')
    .range(from, to)
    .overrideTypes<CourseQuestionResponseRow[], { merge: false }>());
  if (error) throw error;

  const responseIds = responses.map(response => response.id);
  const [totals, reactions] = await Promise.all([
    readSupabasePagesByIds(responseIds, (ids, from, to) => client
      .from('course_question_reactions')
      .select('response_id')
      .in('response_id', ids)
      .order('id')
      .range(from, to)),
    userId ? readSupabasePagesByIds(responseIds, (ids, from, to) => client
      .from('course_question_reactions')
      .select('response_id, reaction_type')
      .eq('user_id', userId)
      .in('response_id', ids)
      .order('id')
      .range(from, to)) : null,
  ]);
  if (totals.error) throw totals.error;
  if (reactions?.error) throw reactions.error;

  const reactionCounts = new Map<string, number>();
  const userReactions = new Map<string, string>();
  for (const { response_id } of totals.data) {
    if (response_id) reactionCounts.set(response_id, (reactionCounts.get(response_id) ?? 0) + 1);
  }
  for (const { response_id, reaction_type } of reactions?.data ?? []) {
    if (response_id && reaction_type) userReactions.set(response_id, reaction_type);
  }

  const nodes = new Map<string, ResponseTreeNode>();
  for (const response of responses) {
    nodes.set(response.id, {
      ...response,
      replies: [],
      reaction_count: reactionCounts.get(response.id) ?? 0,
      user_reaction: userReactions.get(response.id) ?? null,
    });
  }

  const roots: ResponseTreeNode[] = [];
  for (const node of nodes.values()) {
    if (node.parent_response_id) nodes.get(node.parent_response_id)?.replies.push(node);
    else roots.push(node);
  }

  return roots.sort((a, b) =>
    Number(Boolean(b.is_approved_answer)) - Number(Boolean(a.is_approved_answer)) ||
    Number(Boolean(b.is_instructor_answer)) - Number(Boolean(a.is_instructor_answer)) ||
    new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );
}
