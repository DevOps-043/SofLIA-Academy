import { NextRequest, NextResponse } from 'next/server';
import { responseCreateSchema, type ResponseCreateBody } from '@/app/api/courses/_schemas';
import { readQuestionResponseTree } from '@/app/api/courses/_lib/question-response-tree';
import { apiError } from '@/lib/api/errors';
import { withZodBody } from '@/lib/api/with-validation';
import { sanitizeHtml } from '@/lib/sanitize/html-sanitizer.core';
import { createClient } from '@/lib/supabase/server';
import { SessionService } from '@/features/auth/services/session.service';
import {
  isQuestionInOrgScope,
  resolveQuestionsOrgScope,
} from '@/app/api/courses/_lib/question-org-scope';

/**
 * GET /api/courses/[slug]/questions/[questionId]/responses
 * Obtiene todas las respuestas de una pregunta con respuestas anidadas
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string; questionId: string }> }
) {
  try {
    const { slug, questionId } = await params;
    const supabase = await createClient();

    // Obtener el curso por slug
    const { data: course, error: courseError } = await supabase
      .from('courses')
      .select('id')
      .eq('slug', slug)
      .single();

    if (courseError || !course) {
      return NextResponse.json(
        { error: 'Curso no encontrado' },
        { status: 404 }
      );
    }

    // Verificar que la pregunta existe y pertenece a la comunidad del usuario
    const { data: question, error: questionError } = await supabase
      .from('course_questions')
      .select('id, organization_id')
      .eq('id', questionId)
      .eq('course_id', course.id)
      .single();

    const currentUser = await SessionService.getCurrentUser();
    const orgScope = await resolveQuestionsOrgScope(supabase, currentUser, course.id);

    if (questionError || !question || !isQuestionInOrgScope(question, orgScope)) {
      return NextResponse.json(
        { error: 'Pregunta no encontrada' },
        { status: 404 }
      );
    }

    const responses = await readQuestionResponseTree(supabase, questionId, currentUser?.id);
    return NextResponse.json(responses);
  } catch (error) {
    return NextResponse.json(
      { 
        error: 'Error interno del servidor',
        details: error instanceof Error ? error.message : 'Error desconocido'
      },
      { status: 500 }
    );
  }
}

/**
 * POST /api/courses/[slug]/questions/[questionId]/responses
 * Crea una nueva respuesta a una pregunta
 */
async function handlePost(
  _request: NextRequest,
  body: ResponseCreateBody,
  { params }: { params: Promise<{ slug: string; questionId: string }> }
) {
  try {
    const { slug, questionId } = await params;
    const supabase = await createClient();

    // Obtener usuario actual
    const user = await SessionService.getCurrentUser();
    if (!user) {
      return apiError('UNAUTHENTICATED', 'No autorizado.', 401);
    }

    // Obtener el curso por slug
    const { data: course, error: courseError } = await supabase
      .from('courses')
      .select('id, instructor_id')
      .eq('slug', slug)
      .single();

    if (courseError || !course) {
      return apiError('COURSE_NOT_FOUND', 'Curso no encontrado.', 404);
    }

    // Verificar que la pregunta existe y que el usuario pertenece a su comunidad:
    // sólo se responde dentro de la propia organización.
    const { data: question, error: questionError } = await supabase
      .from('course_questions')
      .select('id, organization_id')
      .eq('id', questionId)
      .eq('course_id', course.id)
      .single();

    const orgScope = await resolveQuestionsOrgScope(supabase, user, course.id);

    if (questionError || !question || !isQuestionInOrgScope(question, orgScope)) {
      return apiError('QUESTION_NOT_FOUND', 'Pregunta no encontrada.', 404);
    }

    const { content, parent_response_id, attachment_url, attachment_type, attachment_data } = body;
    const sanitizedContent = sanitizeHtml(content, {
      level: 'rich',
      maxLength: 50_000,
    }).trim();

    if (!sanitizedContent) {
      return apiError('VALIDATION_ERROR', 'El contenido de la respuesta es requerido.', 422);
    }

    // Determinar si es respuesta de instructor
    const isInstructorAnswer = course.instructor_id === user.id;

    // Crear la respuesta
    const { data: response, error: responseError } = await supabase
      .from('course_question_responses')
      .insert({
        question_id: questionId,
        course_id: course.id,
        user_id: user.id,
        content: sanitizedContent,
        parent_response_id: parent_response_id || null,
        is_instructor_answer: isInstructorAnswer,
        attachment_url: attachment_url || null,
        attachment_type: attachment_type || null,
        attachment_data: attachment_data || {}
      })
      .select(`
        *,
        user:users!course_question_responses_user_id_fkey(
          id,
          username,
          display_name,
          first_name,
          last_name,
          profile_picture_url
        )
      `)
      .single();

    if (responseError) {
      return apiError('RESPONSE_CREATE_FAILED', 'Error al crear respuesta.', 500);
    }

    return NextResponse.json(response, { status: 201 });
  } catch (error) {
    return apiError('INTERNAL_ERROR', 'Error interno del servidor.', 500, {
      details: error instanceof Error ? error.message : 'Error desconocido',
    });
  }
}

export const POST = withZodBody(responseCreateSchema, handlePost);
