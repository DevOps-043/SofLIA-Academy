// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import fixture from '../contracts/fixtures/hybrid-package-v2.json';
import { hybridPublicationPackageSchema, type HybridPublicationPackage } from '../contracts/hybrid-publication-package';
import { buildHybridTemplateState } from '@/features/live/hybrid-template-state';
import { readPreparationDelivery } from '@/features/live/preparation-delivery.server';
import { createAdminSupabase } from '../admin-client';
import { projectStudioResponse } from '@/features/live/studio-response';
import { projectStudioState } from '@/features/live/live-studio-domain';
vi.mock('../admin-client', () => ({ createAdminSupabase: vi.fn() }));

const db = new PGlite();
const academy = '20000000-0000-4000-8000-000000000001';
const actor = '20000000-0000-4000-8000-000000000002';
const outsider = '20000000-0000-4000-8000-000000000003';
const otherAcademy = '20000000-0000-4000-8000-000000000004';
const movePublication = '20000000-0000-4000-8000-000000000005';
const instructor = fixture.course.instructor_id;
const migrations = [
  '20261126120000_hybrid_publication_storage.sql',
  '20261126120500_hybrid_publication_assets.sql',
  '20261126121000_receive_hybrid_publication.sql',
  '20261128120000_approve_hybrid_publication.sql',
  '20261128121000_hybrid_publication_capabilities.sql',
  '20261128122000_read_hybrid_publication_status.sql',
  '20261019120000_live_video_sdk.sql',
  '20261128124000_hybrid_review_and_schedule.sql',
  '20261128125000_activate_hybrid_publication.sql',
  '20261128130000_verify_hybrid_publication_readiness.sql',
  '20261128150000_hybrid_publication_large_videos.sql',
  '20261210140000_hybrid_scheduling_guidance.sql',
  '20261211120000_hybrid_preparation_receipt.sql',
  '20261212011025_reuse_hybrid_workshop.sql',
  '20261213011855_hybrid_preparation_after_insert.sql',
  '20261217120000_hybrid_publication_thumbnail.sql',
];

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema storage;
    create table storage.buckets(
      id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
    );
    create table storage.objects(bucket_id text references storage.buckets, name text);
    insert into storage.buckets values ('live-studio-assets','live-studio-assets',false,26214400,array['application/pdf']);
    alter table storage.objects enable row level security;
    create table organizations(id uuid primary key, slug text unique, is_active boolean default true);
    create table users(id uuid primary key, is_banned boolean default false, email text);
    create table organization_users (
      organization_id uuid references organizations, user_id uuid references users,
      role text, status text, primary key (organization_id, user_id)
    );
    create table organization_instructors (
      organization_id uuid references organizations, user_id uuid references users,
      primary key (organization_id, user_id)
    );
    create table user_course_enrollments (
      enrollment_id uuid primary key default gen_random_uuid(), user_id uuid,
      organization_id uuid, course_id uuid
    );
    create table organization_course_assignments (
      user_id uuid, organization_id uuid, course_id uuid, status text
    );
  `);
  // Columnas y checks reales del snapshot, con índices de orden inmediatos.
  const snapshot = readFileSync('../../supabase/scripts/Database.sql', 'utf8');
  for (const table of ['courses', 'course_modules', 'course_lessons', 'lesson_activities', 'lesson_materials', 'user_lesson_progress']) {
    const start = snapshot.indexOf(`CREATE TABLE public.${table} (`);
    const end = snapshot.indexOf('\n);', start);
    if (start < 0 || end < 0) throw new Error(`No se encontró la tabla ${table} del snapshot`);
    await db.exec(snapshot.slice(start, end + 3));
  }
  // Precondición de la migración de ámbito sin cargar RPC ajenos a la aprobación.
  await db.exec(`
    alter table courses add column hybrid_organization_id uuid references organizations;
    alter table courses add unique(id, hybrid_organization_id);
    alter table course_modules add unique(course_id, module_order_index);
    alter table course_lessons add unique(module_id, lesson_order_index);
    alter table lesson_activities add unique(lesson_id, activity_order_index);
    alter table lesson_materials add unique(lesson_id, material_order_index);
    create table retained_activity_answers (
      activity_id uuid references lesson_activities, answer text not null
    );
    create table live_sessions (
      id uuid primary key default gen_random_uuid(), course_id uuid references courses,
      organization_id uuid references organizations, instructor_id uuid,
      title text, description text, starts_at timestamptz, duration_minutes integer, session_type text,
      status text not null default 'scheduled'
    );
    create table live_scheduling_requests (
      id uuid primary key, organization_id uuid, user_id uuid, state text default 'pending', session_id uuid
    );
    create table live_zoom_credentials (session_id uuid references live_sessions, host_id text, password text);
    create table live_studio_assets (path text primary key, status text, session_id uuid references live_sessions);
    create table live_studio_state (session_id uuid primary key references live_sessions, revision bigint, state jsonb);
    create table live_studio_revisions (session_id uuid primary key references live_sessions, revision bigint);
  `);
  for (const migration of migrations) {
    await db.exec(readFileSync(`../../supabase/migrations/${migration}`, 'utf8'));
  }
  await db.exec(`
    alter table hybrid_publication_artifacts add foreign key (course_id, organization_id)
      references courses(id, hybrid_organization_id);
    create trigger hybrid_course_scope before insert or update of course_id, organization_id on live_sessions
      for each row execute function public.enforce_hybrid_course_scope();
  `);
  for (const migration of migrations.filter(name => name.startsWith('20261128'))) {
    await db.exec(readFileSync(`../../supabase/migrations/${migration}`, 'utf8'));
  }
  await db.exec(readFileSync('../../supabase/migrations/20261210140000_hybrid_scheduling_guidance.sql', 'utf8'));
  await db.exec(readFileSync('../../supabase/migrations/20261211120000_hybrid_preparation_receipt.sql', 'utf8'));
  await db.exec(readFileSync('../../supabase/migrations/20261212011025_reuse_hybrid_workshop.sql', 'utf8'));
  await db.exec(readFileSync('../../supabase/migrations/20261213011855_hybrid_preparation_after_insert.sql', 'utf8'));
  await db.query("insert into organizations values ($1, $2, true), ($3, 'otro-tenant', true)", [
    academy, fixture.source.organization_slug, otherAcademy,
  ]);
  await db.query('insert into users(id) values ($1), ($2), ($3)', [actor, instructor, outsider]);
  await db.query("update users set email = 'Instructor@example.test' where id = $1", [instructor]);
  await db.query(`
    insert into organization_users values
      ($1, $2, 'admin', 'active'), ($1, $3, 'member', 'active'), ($4, $5, 'owner', 'active')
  `, [academy, actor, instructor, otherAcademy, outsider]);
  await db.query('insert into organization_instructors values ($1, $2)', [academy, instructor]);
  await db.query('insert into hybrid_publication_organizations values ($1, $2)', [fixture.source.organization_id, academy]);
}, 60_000);

beforeEach(async () => {
  await db.exec(`
    truncate hybrid_publication_decisions, hybrid_publication_revisions, hybrid_publication_artifacts,
      hybrid_publication_assets, courses, course_modules, course_lessons, lesson_activities,
      lesson_materials, user_lesson_progress, user_course_enrollments, retained_activity_answers, live_sessions,
      live_video_credentials, live_zoom_credentials, live_scheduling_requests, live_studio_assets,
      live_studio_state, live_studio_revisions, hybrid_publication_live_sessions, organization_course_assignments,
      hybrid_template_scheduling_requests;
  `);
});

afterAll(async () => { await db.close(); });

it('rechaza la creación sin preparación y no deja sesión ni credenciales ni acuse', async () => {
  const courseId = await readyWorkshop();
  await reserveTemplate();
  await db.query('insert into live_scheduling_requests(id,organization_id,user_id) values($1,$2,$3)', [templateRequest,academy,instructor]);
  const templateId = fixture.session_preparations[0].session_id;
  const publication = hybridPublicationPackageSchema.parse(fixture);
  const { state } = buildHybridTemplateState(publication, templateId, courseId, academy, templateRequest, instructor);
  delete state.engine_preparation;
  const assetPath = `${academy}/${templateRequest}/${fixture.assets[0].id}`;
  await db.query("insert into live_studio_assets(path,status) values($1,'staged')", [assetPath]);
  const session = {course_id:courseId,instructor_id:instructor,organization_id:academy,title:'QA automático',starts_at:futureStart,duration_minutes:fixture.delivery.sessions[0].minutes};
  await expect(db.query('select finalize_hybrid_video_session($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [templateRequest,session,'remoto-sintetico','clave','cuenta',fixture.source.publication_id,templateId,state,[assetPath]]))
    .rejects.toThrow('HYBRID_PREPARATION_INVALID');
  expect((await db.query('select id from live_sessions')).rows).toEqual([]);
  expect((await db.query('select session_id from live_video_credentials')).rows).toEqual([]);
  expect((await db.query('select session_id from hybrid_publication_live_sessions')).rows).toEqual([]);
});

it('carga automáticamente la plantilla y lee el mismo acuse privado sin reimportar al reintentar', async () => {
  const courseId = await readyWorkshop(); await reserveTemplate();
  await db.query('insert into live_scheduling_requests(id,organization_id,user_id) values($1,$2,$3)', [templateRequest,academy,instructor]);
  const templateId = fixture.session_preparations[0].session_id;
  const { state } = buildHybridTemplateState(hybridPublicationPackageSchema.parse(fixture),templateId,courseId,academy,templateRequest,instructor);
  const assetPath = `${academy}/${templateRequest}/${fixture.assets[0].id}`;
  await db.query("insert into live_studio_assets(path,status) values($1,'staged')", [assetPath]);
  await db.query('select finalize_hybrid_video_session($1,$2,$3,$4,$5,$6,$7,$8,$9)', [templateRequest,
    {course_id:courseId,instructor_id:instructor,organization_id:academy,title:'Nueva sesión sintética',starts_at:futureStart,duration_minutes:fixture.delivery.sessions[0].minutes},
    'remoto-sintetico','clave','cuenta',fixture.source.publication_id,templateId,state,[assetPath]]);
  const stored = (await db.query<{state: typeof state}>('select state from live_studio_state where session_id=$1',[templateRequest])).rows[0].state;
  expect(stored.engine_preparation).toEqual(fixture.session_preparations[0].template.preparation);
  expect(stored).toEqual(state);
  const receipt = (await db.query<{prepared_at:Date;source_revision:number;preparation_revision:number;publication_id:string;template_id:string}>('select * from hybrid_publication_live_sessions')).rows[0];
  expect(receipt.prepared_at).toBeInstanceOf(Date);
  expect(receipt.source_revision).toBe(fixture.source.revision);
  expect(receipt.preparation_revision).toBe(fixture.session_preparations[0].revision);
  const filters: [string,unknown][] = [];
  const client = {from: (table:string) => {
    const query = {select:()=>query,eq:(key:string,value:unknown)=>{filters.push([key,value]);return query;},maybeSingle:async()=>({data:table==='live_studio_state'?{state:stored}:{...receipt,prepared_at:receipt.prepared_at.toISOString()},error:null})};return query;
  }};
  vi.mocked(createAdminSupabase).mockReturnValue(client as never);
  const context = {orgId:academy,userId:instructor,db:client} as never;
  const session = {id:templateRequest,organization_id:academy};
  const delivery = await readPreparationDelivery(context,session,true);
  expect(delivery).toEqual({status:'ready',prepared_at:receipt.prepared_at.toISOString(),source_revision:fixture.source.revision,preparation_revision:fixture.session_preparations[0].revision});
  expect(filters).toContainEqual(['live_sessions.organization_id',academy]);
  const now = new Date().toISOString();
  const teacher = {id:instructor,name:'QA',courseId,canManage:true,status:'scheduled'};
  const snapshot = {session_id:templateRequest,user_id:instructor,title:'QA',server_time:now,can_manage:true,state:projectStudioState(stored,teacher,now),asset_urls:{},preparation_delivery:delivery};
  expect(projectStudioResponse({snapshot},{preparation:true,preparationReceipt:true,documents:true,participation:true}).snapshot?.preparation_delivery).toEqual(delivery);
  expect(projectStudioResponse({snapshot},{preparation:true}).snapshot).not.toHaveProperty('preparation_delivery');
  const learner = {...snapshot,can_manage:false,state:projectStudioState(stored,{...teacher,canManage:false},now)};
  const publicResponse = projectStudioResponse({snapshot:learner},{preparation:true,preparationReceipt:true});
  expect(publicResponse.snapshot).not.toHaveProperty('preparation_delivery');
  expect(publicResponse.snapshot?.state).not.toHaveProperty('engine_preparation');
  expect(JSON.stringify(publicResponse)).not.toContain('speaker_notes');
  expect(await readPreparationDelivery(context,session,false)).toBeUndefined();
  await expect(readPreparationDelivery(context,{...session,organization_id:otherAcademy},true)).rejects.toMatchObject({status:403});
  const before = (await db.query('select * from hybrid_publication_live_sessions')).rows;
  // live_studio_commit escribe con UPSERT incluso si la plantilla ya creó la revisión 1.
  const edited = {...stored,revision:2,engine_revision:'engine:correccion:manual:2'};
  await db.query(`insert into live_studio_state(session_id, revision, state) values ($1, 2, $2)
    on conflict (session_id) do update set revision=excluded.revision, state=excluded.state`,
    [templateRequest, edited]);
  expect((await reserveTemplate()).rows[0].claim).toEqual({kind:'linked',sessionId:templateRequest});
  expect((await db.query('select * from hybrid_publication_live_sessions')).rows).toEqual(before);
  expect(await readPreparationDelivery(context,session,true,edited)).toMatchObject({status:'modified',prepared_at:delivery?.prepared_at});
  expect((await db.query<{state:typeof edited}>('select state from live_studio_state')).rows[0].state).toEqual(edited);
  // Representa un vínculo histórico: reejecutar DDL no fabrica fecha ni reimporta.
  await db.exec('update hybrid_publication_live_sessions set prepared_at=null,source_revision=null,preparation_revision=null');
  await db.exec(readFileSync('../../supabase/migrations/20261211120000_hybrid_preparation_receipt.sql','utf8'));
  await db.exec(readFileSync('../../supabase/migrations/20261213011855_hybrid_preparation_after_insert.sql', 'utf8'));
  expect((await db.query('select prepared_at,source_revision,preparation_revision from hybrid_publication_live_sessions')).rows)
    .toEqual([{prepared_at:null,source_revision:null,preparation_revision:null}]);
  expect((await db.query<{state:typeof edited}>('select state from live_studio_state')).rows[0].state).toEqual(edited);
});

it.each(['materials','scenes','quizzes','practices'] as const)('no confirma una plantilla con %s alterados', async field => {
  const courseId=await readyWorkshop(); await reserveTemplate();
  await db.query('insert into live_scheduling_requests(id,organization_id,user_id) values($1,$2,$3)',[templateRequest,academy,instructor]);
  const templateId=fixture.session_preparations[0].session_id;
  const {state}=buildHybridTemplateState(hybridPublicationPackageSchema.parse(fixture),templateId,courseId,academy,templateRequest,instructor);
  state[field]=[];
  await expect(db.query('select finalize_hybrid_video_session($1,$2,$3,$4,$5,$6,$7,$8,$9)',[templateRequest,
    {course_id:courseId,instructor_id:instructor,organization_id:academy,title:'QA',starts_at:futureStart,duration_minutes:fixture.delivery.sessions[0].minutes},
    'remoto','clave','cuenta',fixture.source.publication_id,templateId,state,[]])).rejects.toThrow('HYBRID_PREPARATION_INVALID');
  expect((await db.query('select id from live_sessions')).rows).toEqual([]);
});

it('el acuse y su trigger no conceden lectura o ejecución a clientes públicos',async()=>{
  for(const role of ['anon','authenticated','service_role']) {
    expect((await db.query<{allowed:boolean}>("select has_function_privilege($1,'public.confirm_initial_hybrid_preparation()','execute') as allowed",[role])).rows[0].allowed).toBe(false);
  }
  await db.exec('set role authenticated');
  try { await expect(db.query('select prepared_at from hybrid_publication_live_sessions')).rejects.toThrow('permission denied'); }
  finally { await db.exec('reset role'); }
});

async function receive(input: unknown = fixture) {
  const payload = hybridPublicationPackageSchema.parse(input);
  const { organization_id, organization_slug, artifact_id, revision, publication_id } = payload.source;
  for (const asset of payload.assets) {
    for (const phase of ['reserve', 'confirm']) {
      await db.query('select stage_hybrid_publication_asset($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
        [phase, actor, organization_id, organization_slug, artifact_id, publication_id, asset.id, asset.mime, asset.bytes, asset.sha256]);
    }
  }
  return db.query('select receive_hybrid_publication($1,$2,$3,$4,$5,$6) as status',
    [actor, organization_id, artifact_id, revision, publication_id, payload]);
}

async function decide(publication = fixture.source.publication_id, decision = 'APPROVED', user = actor, org = academy) {
  const { rows } = await db.query<{ result: { status: string; course_id: string | null } }>(
    'select decide_hybrid_publication($1,$2,$3,$4) as result', [user, org, publication, decision]);
  return rows[0].result;
}

function nextRevision(): HybridPublicationPackage {
  const next = hybridPublicationPackageSchema.parse(fixture);
  next.source.revision += 1;
  next.source.publication_id = movePublication;
  return next;
}

it('aprueba una vez y conserva preparación privada, sin crear sesiones ni activar el curso', async () => {
  await receive();
  const result = await decide();
  expect(result).toEqual({ status: 'APPROVED', course_id: expect.any(String) });
  expect(await decide()).toEqual(result);
  expect((await receive()).rows).toEqual([{ status: 'APPROVED' }]);
  expect((await db.query('select id, hybrid_organization_id, is_active from courses')).rows)
    .toEqual([{ id: result.course_id, hybrid_organization_id: academy, is_active: false }]);
  expect((await db.query('select hybrid_source_id, is_published from course_lessons order by lesson_order_index')).rows)
    .toEqual([{ hybrid_source_id: 'lesson-academy', is_published: false }, { hybrid_source_id: 'lesson-shared', is_published: false }]);
  expect((await db.query('select id from live_sessions')).rows).toEqual([]);
  expect((await db.query("select payload->'session_preparations' as templates from hybrid_publication_revisions")).rows)
    .toEqual([{ templates: fixture.session_preparations }]);
  await expect(db.query('update courses set is_active = true')).rejects.toThrow('hybrid_course_explicit_activation');
  await expect(db.query('insert into live_sessions(course_id, organization_id) values ($1, $2)', [result.course_id, academy]))
    .rejects.toThrow('HYBRID_COURSE_ACTIVATION_PENDING');
  await expect(db.query('insert into live_sessions(course_id, organization_id) values ($1, $2)', [result.course_id, otherAcademy]))
    .rejects.toThrow('HYBRID_COURSE_SCOPE_FORBIDDEN');
});

it('proyecta la portada únicamente al aprobar y conserva la existente si una revisión la omite', async () => {
  const publication = hybridPublicationPackageSchema.parse(fixture);
  const prefix = 'https://example.supabase.co/storage/v1/object/public/thumbnails/organizations/'
    + publication.source.organization_id + '/artifacts/' + publication.source.artifact_id + '/';
  const first = prefix + '20000000-0000-4000-8000-000000000007.png';
  const second = prefix + '20000000-0000-4000-8000-000000000008.webp';
  const thumbnail = async () => (await db.query<{ thumbnail_url: string }>('select thumbnail_url from courses')).rows;

  expect((await db.query('select hybrid_publication_thumbnail_ready() as ready')).rows).toEqual([{ ready: true }]);
  publication.course.thumbnail_url = first;
  await receive(publication);
  expect(await thumbnail()).toEqual([]);
  const result = await decide();
  expect(await decide()).toEqual(result);
  expect(await thumbnail()).toEqual([{ thumbnail_url: first }]);

  const next = nextRevision();
  await receive(next);
  expect((await decide(next.source.publication_id)).course_id).toBe(result.course_id);
  expect(await thumbnail()).toEqual([{ thumbnail_url: first }]);

  const rejected = { ...next, course: { ...next.course, thumbnail_url: second },
    source: { ...next.source, revision: next.source.revision + 1, publication_id: '20000000-0000-4000-8000-000000000009' } };
  await receive(rejected);
  await decide(rejected.source.publication_id, 'REJECTED');
  expect(await thumbnail()).toEqual([{ thumbnail_url: first }]);

  const replacement = { ...rejected,
    source: { ...rejected.source, revision: rejected.source.revision + 1, publication_id: '20000000-0000-4000-8000-000000000010' } };
  await receive(replacement);
  expect(await thumbnail()).toEqual([{ thumbnail_url: first }]);
  expect((await decide(replacement.source.publication_id)).course_id).toBe(result.course_id);
  expect(await thumbnail()).toEqual([{ thumbnail_url: second }]);
});

it('deniega un revisor ajeno, un instructor inhabilitado y los roles del navegador', async () => {
  await receive();
  await expect(decide(undefined, undefined, outsider, otherAcademy)).rejects.toThrow('HYBRID_PUBLICATION_FORBIDDEN');
  await expect(decide(undefined, undefined, outsider)).rejects.toThrow('HYBRID_PUBLICATION_FORBIDDEN');
  await db.exec('set role authenticated');
  try {
    await expect(decide()).rejects.toThrow('permission denied');
  } finally {
    await db.exec('reset role');
  }
  await db.query('update users set is_banned = true where id = $1', [instructor]);
  try {
    await expect(decide()).rejects.toThrow('HYBRID_PUBLICATION_INSTRUCTOR_FORBIDDEN');
  } finally {
    await db.query('update users set is_banned = false where id = $1', [instructor]);
  }
  expect((await db.query('select status from hybrid_publication_decisions')).rows).toEqual([]);
});

it('rechaza una revisión obsoleta y conserva una decisión de rechazo terminal', async () => {
  await receive();
  await receive(nextRevision());
  await expect(decide()).rejects.toThrow('HYBRID_PUBLICATION_STALE');
  expect(await decide(movePublication, 'REJECTED')).toEqual({ status: 'REJECTED', course_id: null });
  expect(await decide(movePublication, 'REJECTED')).toEqual({ status: 'REJECTED', course_id: null });
  await expect(decide(movePublication)).rejects.toThrow('HYBRID_PUBLICATION_DECISION_CONFLICT');
  expect((await db.query('select id from courses')).rows).toEqual([]);
});

it('mueve una lección y conserva progreso y respuestas al retirar una actividad', async () => {
  await receive();
  const first = await decide();
  const before = (await db.query<{ lesson_id: string }>(
    "select lesson_id from course_lessons where hybrid_source_id = 'lesson-academy'")).rows[0];
  const active = (await db.query<{ activity_id: string }>(
    "select activity_id from lesson_activities where hybrid_source_id = 'reading'")).rows[0];
  await db.query(`
    with enrollment as (insert into user_course_enrollments default values returning enrollment_id)
    insert into user_lesson_progress(lesson_id, enrollment_id, user_id, is_completed)
    select $1, enrollment_id, $2, true from enrollment
  `, [before.lesson_id, actor]);
  await db.query("insert into retained_activity_answers values ($1, 'avance anterior')", [active.activity_id]);

  const next = nextRevision();
  const lessons = next.delivery.curriculum[0].lessons;
  next.delivery.curriculum[0].lessons = [lessons[2], lessons[0]];
  next.delivery.curriculum.unshift({ module_id: 'second-module', title: 'Otro módulo', lessons: [lessons[1]] });
  next.lessons[0].activities = [];
  await receive(next);
  expect(await decide(movePublication)).toEqual(first);
  expect((await db.query(`
    select l.lesson_id, m.hybrid_source_id as module from course_lessons l
    join course_modules m on m.module_id = l.module_id where l.hybrid_source_id = 'lesson-academy'
  `)).rows).toEqual([{ lesson_id: before.lesson_id, module: 'second-module' }]);
  expect((await db.query('select lesson_id, is_completed from user_lesson_progress')).rows)
    .toEqual([{ lesson_id: before.lesson_id, is_completed: true }]);
  expect((await db.query(`
    select a.activity_id, a.hybrid_retired, r.answer from lesson_activities a join retained_activity_answers r using(activity_id)
  `)).rows).toEqual([{ activity_id: active.activity_id, hybrid_retired: true, answer: 'avance anterior' }]);
});

it('revierte curso y contenido si falla una escritura antes de registrar la aprobación', async () => {
  await receive();
  await db.exec("alter table lesson_activities add constraint test_forced_failure check (activity_title <> 'Lectura')");
  try {
    await expect(decide()).rejects.toThrow('test_forced_failure');
    expect((await db.query('select id from courses')).rows).toEqual([]);
    expect((await db.query('select module_id from course_modules')).rows).toEqual([]);
    expect((await db.query('select lesson_id from course_lessons')).rows).toEqual([]);
    expect((await db.query('select status from hybrid_publication_decisions')).rows).toEqual([]);
    expect((await db.query('select course_id from hybrid_publication_artifacts')).rows).toEqual([{ course_id: null }]);
  } finally {
    await db.exec('alter table lesson_activities drop constraint test_forced_failure');
  }
  expect((await decide()).status).toBe('APPROVED');
});

it('rechaza una colisión de slug sin vincular ni sobrescribir el curso existente', async () => {
  await receive();
  await db.query("insert into courses(title, slug) values ('Curso previo', $1)", [fixture.course.slug]);
  await expect(decide()).rejects.toThrow('HYBRID_PUBLICATION_SLUG_CONFLICT');
  expect((await db.query('select title, hybrid_organization_id from courses')).rows)
    .toEqual([{ title: 'Curso previo', hybrid_organization_id: null }]);
  expect((await db.query('select course_id from hybrid_publication_artifacts')).rows).toEqual([{ course_id: null }]);
});

it('informa capacidad únicamente al revisor del tenant con un instructor habilitado', async () => {
  const capability = (reviewer = actor, slug = fixture.source.organization_slug, email = 'instructor@example.test') =>
    db.query('select hybrid_publication_capabilities($1,$2,$3,$4) as instructor_id',
      [reviewer, fixture.source.organization_id, slug, email]);
  expect((await capability()).rows).toEqual([{ instructor_id: instructor }]);
  await expect(capability(outsider)).rejects.toThrow('HYBRID_PUBLICATION_FORBIDDEN');
  await expect(capability(actor, 'otro-tenant')).rejects.toThrow('HYBRID_PUBLICATION_FORBIDDEN');
  await expect(capability(actor, fixture.source.organization_slug, 'otro@example.test'))
    .rejects.toThrow('HYBRID_PUBLICATION_INSTRUCTOR_FORBIDDEN');
  await db.exec('set role authenticated');
  try {
    await expect(capability()).rejects.toThrow('permission denied');
  } finally {
    await db.exec('reset role');
  }
  expect((await db.query('select id from courses')).rows).toEqual([]);
});

it.each([
  'alter function public.receive_hybrid_publication(uuid,uuid,uuid,bigint,uuid,jsonb) rename to receptor_fuera_de_servicio',
  'grant execute on function public.receive_hybrid_publication(uuid,uuid,uuid,bigint,uuid,jsonb) to authenticated',
  "update storage.buckets set public = true where id = 'hybrid-publication-assets'",
])('rechaza la capacidad ante un receptor incompleto o permisos incorrectos', async (change) => {
  await db.exec('begin');
  try {
    await db.exec(change);
    await expect(db.query('select hybrid_publication_capabilities($1,$2,$3,$4)', [
      actor, fixture.source.organization_id, fixture.source.organization_slug, 'instructor@example.test',
    ])).rejects.toThrow('HYBRID_PUBLICATION_UNAVAILABLE');
  } finally {
    await db.exec('rollback');
  }
});

it('amplía solo videos y conserva la cuota por publicación y la custodia privada', async () => {
  const { organization_id, organization_slug, artifact_id, publication_id } = fixture.source;
  const reserve = (assetId: string, mime: string, bytes: number) => db.query(
    'select stage_hybrid_publication_asset($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    ['reserve', actor, organization_id, organization_slug, artifact_id, publication_id, assetId, mime, bytes, 'a'.repeat(64)],
  );
  expect((await db.query('select hybrid_publication_large_video_limit() as bytes')).rows)
    .toEqual([{ bytes: 268435456 }]);
  const assetId = (suffix: number) => `10000000-0000-4000-8000-${String(suffix).padStart(12, '0')}`;
  await expect(reserve(assetId(1), 'application/pdf', 25 * 1024 * 1024 + 1)).rejects.toThrow('HYBRID_PUBLICATION_INVALID');
  await expect(reserve(assetId(1), 'video/mp4', 256 * 1024 * 1024 + 1)).rejects.toThrow('HYBRID_PUBLICATION_INVALID');
  for (const suffix of [1, 2, 3, 4]) {
    await expect(reserve(assetId(suffix), 'video/mp4', 256 * 1024 * 1024)).resolves.toBeDefined();
  }
  await expect(reserve(assetId(5), 'video/mp4', 1)).rejects.toThrow('HYBRID_PUBLICATION_ASSET_QUOTA');
  await db.exec('set role authenticated');
  try {
    await expect(db.query('select hybrid_publication_large_video_limit()')).rejects.toThrow('permission denied');
  } finally {
    await db.exec('reset role');
  }
});

it('consulta el recibo exacto y luego la decisión sin recrear la publicación', async () => {
  const { organization_id, artifact_id, revision, publication_id } = fixture.source;
  const status = (reviewer = actor, currentRevision = revision) =>
    db.query('select read_hybrid_publication_status($1,$2,$3,$4,$5) as status',
      [reviewer, organization_id, artifact_id, currentRevision, publication_id]);
  await expect(status()).rejects.toThrow('HYBRID_PUBLICATION_NOT_FOUND');
  await receive();
  expect((await status()).rows).toEqual([{ status: 'RECEIVED' }]);
  await expect(status(outsider)).rejects.toThrow('HYBRID_PUBLICATION_FORBIDDEN');
  await expect(status(actor, revision + 1)).rejects.toThrow('HYBRID_PUBLICATION_NOT_FOUND');
  await decide();
  expect((await status()).rows).toEqual([{ status: 'APPROVED' }]);
  expect((await db.query('select publication_id from hybrid_publication_revisions')).rows).toEqual([{ publication_id }]);
});

it('activa solo para el tenant autorizado y sirve adjuntos a miembros con el curso', async () => {
  const payload = hybridPublicationPackageSchema.parse(fixture);
  const assetId = payload.assets[0].id;
  payload.lessons[0].attachments = [{ id: 'guia', title: 'Guía', asset_id: assetId }];
  await receive(payload);
  const activate = (user = actor, org = academy) => db.query('select activate_hybrid_publication($1,$2,$3)', [
    user, org, payload.source.publication_id,
  ]);
  await expect(activate()).rejects.toThrow('HYBRID_PUBLICATION_NOT_APPROVED');
  const { course_id: courseId } = await decide();
  const media = (user: string) => db.query('select * from resolve_hybrid_course_media($1,$2,$3)', [user, courseId, assetId]);
  expect((await media(instructor)).rows).toEqual([]);
  await expect(activate(outsider, otherAcademy)).rejects.toThrow('HYBRID_PUBLICATION_FORBIDDEN');
  await activate();
  expect((await media(instructor)).rows).toEqual([{ object_path: expect.stringMatching(/^verified\//), mime: payload.assets[0].mime }]);
  expect((await media(outsider)).rows).toEqual([]);
  await db.query("insert into organization_course_assignments values ($1,$2,$3,'assigned')", [actor, academy, courseId]);
  expect((await media(actor)).rows).toHaveLength(1);
  await db.query("update organization_course_assignments set status = 'cancelled'");
  expect((await media(actor)).rows).toEqual([]);
});

it('revierte el aula y sus credenciales si falta un archivo y exige una reserva propia', async () => {
  await receive();
  const { course_id: courseId } = await decide();
  const { publication_id: publicationId } = fixture.source;
  await db.query('select activate_hybrid_publication($1,$2,$3)', [actor, academy, publicationId]);
  const templateId = fixture.session_preparations[0].session_id;
  const request = '20000000-0000-4000-8000-000000000009';
  const otherRequest = '20000000-0000-4000-8000-000000000010';
  const { state } = buildHybridTemplateState(hybridPublicationPackageSchema.parse(fixture), templateId, courseId!, academy, request, instructor);
  const session = {
    course_id: courseId, instructor_id: instructor, organization_id: academy, title: 'Taller',
    starts_at: new Date(Date.now() + 600_000).toISOString(), duration_minutes: fixture.delivery.sessions[0].minutes,
  };
  await reserveTemplate(request, session.starts_at);
  for (const requestId of [request, otherRequest]) {
    await db.query('insert into live_scheduling_requests(id,organization_id,user_id) values ($1,$2,$3)', [requestId, academy, instructor]);
  }
  const path = `${academy}/${request}/${fixture.assets[0].id}`;
  const schedule = (requestId = request) => db.query(
    'select finalize_hybrid_video_session($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [requestId, session, 'recurso-remoto-ficticio', 'clave', 'cuenta-de-prueba', publicationId, templateId, state, [path]],
  );
  await expect(schedule()).rejects.toThrow('HYBRID_TEMPLATE_INVALID_ASSET');
  expect((await db.query('select id from live_sessions')).rows).toEqual([]);
  expect((await db.query('select session_id from live_video_credentials')).rows).toEqual([]);
  await db.query("insert into live_studio_assets(path,status) values($1,'staged')", [path]);
  await schedule();
  expect((await db.query('select session_id,revision from live_studio_state')).rows).toEqual([{ session_id: request, revision: 1 }]);
  expect((await db.query('select session_id,status from live_studio_assets')).rows).toEqual([{ session_id: request, status: 'attached' }]);
  await expect(schedule(otherRequest)).rejects.toThrow('HYBRID_TEMPLATE_UNAVAILABLE');
});

const templateRequest = '20000000-0000-4000-8000-000000000071';
const competingRequest = '20000000-0000-4000-8000-000000000072';
const futureStart = '2099-01-15T16:30:00.000Z';
async function readyWorkshop() {
  await receive(); const result=await decide();
  await db.query('select activate_hybrid_publication($1,$2,$3)',[actor,academy,fixture.source.publication_id]);
  return result.course_id!;
}
async function guide(courseId: string, user=instructor, org=academy) {
  return (await db.query<{guide: Record<string,unknown>}>(
    'select live_course_scheduling_guide($1,$2,$3) as guide',[org,user,courseId])).rows[0].guide;
}
const reserveTemplate=(request=templateRequest, starts=futureStart, publication=fixture.source.publication_id, user=instructor, org=academy) =>
  db.query<{claim: {kind:string;requestId?:string;sessionId?:string}}>('select reserve_hybrid_template_schedule($1,$2,$3,$4,$5,$6) as claim',
    [org,user,publication,fixture.session_preparations[0].session_id,request,starts]);

it('diagnostica curso normal, aprobación y activación sin programar ni devolver preparación privada', async () => {
  await db.query('insert into courses(id,instructor_id,title,slug) values($1,$2,$3,$4)',[templateRequest,instructor,'Curso normal','normal-sintetico']);
  expect(await guide(templateRequest)).toEqual({kind:'standard',courseId:templateRequest});
  await db.query('insert into courses(id,instructor_id,title,slug,hybrid_organization_id,is_active) values($1,$2,$3,$4,$5,false)',
    [competingRequest,instructor,'Taller pendiente','pendiente-sintetico',academy]);
  expect(await guide(competingRequest)).toMatchObject({kind:'hybrid',publicationId:null,canSchedule:false,templates:[],sessions:[]});
  await receive(); const result=await decide();
  expect(await guide(result.course_id!)).toMatchObject({canSchedule:false,publicationId:fixture.source.publication_id});
  await db.query('select activate_hybrid_publication($1,$2,$3)',[actor,academy,fixture.source.publication_id]);
  const details=await guide(result.course_id!);
  expect(details).toMatchObject({canSchedule:true,templates:[expect.objectContaining({id:fixture.session_preparations[0].session_id,sessionId:null,reservation:null})]});
  expect(JSON.stringify(details)).not.toMatch(/participant_sections|facilitator_sections|asset_path|password|rescueContent/);
  expect((await db.query('select id from live_sessions')).rows).toEqual([]);
  expect((await db.query('select request_id from hybrid_template_scheduling_requests')).rows).toEqual([]);
});

it('reserva antes del proveedor y conserva solicitud, actor, revisión y horario en un reintento', async () => {
  const courseId=await readyWorkshop();
  expect((await reserveTemplate()).rows[0].claim).toEqual({kind:'reserved',requestId:templateRequest});
  expect((await reserveTemplate()).rows[0].claim).toEqual({kind:'reserved',requestId:templateRequest});
  await expect(reserveTemplate(competingRequest)).rejects.toThrow('HYBRID_SCHEDULING_RESERVED');
  await expect(reserveTemplate(templateRequest,'2099-01-16T16:30:00.000Z')).rejects.toThrow('HYBRID_SCHEDULING_REQUEST_MISMATCH');
  const templates=(await guide(courseId)).templates as {reservation:{requestId:string;startsAt:string;canResume:boolean}}[];
  expect(templates).toEqual([expect.objectContaining({reservation:{requestId:templateRequest,startsAt:expect.any(String),canResume:true}})]);
  expect(new Date(templates[0].reservation.startsAt).toISOString()).toBe(futureStart);
  expect((await db.query('select request_id from hybrid_template_scheduling_requests')).rows).toEqual([{request_id:templateRequest}]);
  expect((await db.query('select id from live_sessions')).rows).toEqual([]);
});

it('dos solicitudes distintas compiten por una sola reserva de plantilla', async () => {
  await readyWorkshop();
  const attempts=await Promise.allSettled([reserveTemplate(),reserveTemplate(competingRequest)]);
  expect(attempts.filter(result=>result.status==='fulfilled')).toHaveLength(1);
  expect(attempts.filter(result=>result.status==='rejected')).toHaveLength(1);
  expect((await db.query('select request_id from hybrid_template_scheduling_requests')).rows).toHaveLength(1);
  expect((await db.query('select id from live_sessions')).rows).toEqual([]);
});

it('la misma plantilla programa dos ediciones y un reintento recupera solo su propia sesión', async () => {
  const courseId=await readyWorkshop(); await reserveTemplate();
  await db.query('insert into live_scheduling_requests(id,organization_id,user_id) values($1,$2,$3)',[templateRequest,academy,instructor]);
  const templateId=fixture.session_preparations[0].session_id;
  const {state}=buildHybridTemplateState(hybridPublicationPackageSchema.parse(fixture),templateId,courseId,academy,templateRequest,instructor);
  const assetPath=`${academy}/${templateRequest}/${fixture.assets[0].id}`;
  await db.query("insert into live_studio_assets(path,status) values($1,'staged')",[assetPath]);
  await db.query('select finalize_hybrid_video_session($1,$2,$3,$4,$5,$6,$7,$8,$9)',[
    templateRequest,{course_id:courseId,instructor_id:instructor,organization_id:academy,title:'Sesión histórica',starts_at:futureStart,duration_minutes:fixture.delivery.sessions[0].minutes},
    'remoto-sintetico','prueba','cuenta-sintetica',fixture.source.publication_id,templateId,state,[assetPath],
  ]);
  // La primera edición sigue programada, con su configuración y su preparación intactas.
  await expect(reserveTemplate(competingRequest)).rejects.toThrow('HYBRID_SCHEDULING_SLOT_TAKEN');
  expect(await guide(courseId)).toMatchObject({templates:[{sessionId:templateRequest,reservation:null}]});
  const nextStart = '2099-01-22T16:30:00.000Z';
  expect((await reserveTemplate(competingRequest,nextStart)).rows[0].claim)
    .toEqual({kind:'reserved',requestId:competingRequest});
  await db.query('insert into live_scheduling_requests(id,organization_id,user_id) values($1,$2,$3)',[competingRequest,academy,instructor]);
  const nextState=buildHybridTemplateState(hybridPublicationPackageSchema.parse(fixture),templateId,courseId,academy,competingRequest,instructor).state;
  const nextAssetPath=`${academy}/${competingRequest}/${fixture.assets[0].id}`;
  await db.query("insert into live_studio_assets(path,status) values($1,'staged')",[nextAssetPath]);
  await db.query('select finalize_hybrid_video_session($1,$2,$3,$4,$5,$6,$7,$8,$9)',[
    competingRequest,{course_id:courseId,instructor_id:instructor,organization_id:academy,title:'Segunda edición',starts_at:nextStart,duration_minutes:fixture.delivery.sessions[0].minutes},
    'remoto-segunda-edicion','prueba','cuenta-sintetica',fixture.source.publication_id,templateId,nextState,[nextAssetPath],
  ]);
  const snapshot=async()=>({
    sessions:(await db.query('select id, starts_at from live_sessions order by id')).rows,
    credentials:(await db.query('select session_id, remote_id from live_video_credentials order by session_id')).rows,
    studio:(await db.query('select session_id,state from live_studio_state order by session_id')).rows,
  });
  const before=await snapshot();
  expect(before.studio).toEqual([{session_id:templateRequest,state},{session_id:competingRequest,state:nextState}]);
  expect(before.credentials).toEqual([
    {session_id:templateRequest,remote_id:'remoto-sintetico'},
    {session_id:competingRequest,remote_id:'remoto-segunda-edicion'},
  ]);
  expect((await reserveTemplate()).rows[0].claim).toEqual({kind:'linked',sessionId:templateRequest});
  expect((await reserveTemplate(competingRequest,nextStart)).rows[0].claim).toEqual({kind:'linked',sessionId:competingRequest});
  await expect(reserveTemplate(templateRequest,nextStart)).rejects.toThrow('HYBRID_SCHEDULING_REQUEST_MISMATCH');
  expect(await snapshot()).toEqual(before);
  expect(await guide(courseId)).toMatchObject({templates:[{sessionId:competingRequest,reservation:null}],sessions:[
    {id:competingRequest,templateId,assignedToYou:true,canManage:true},
    {id:templateRequest,templateId,assignedToYou:true,canManage:true},
  ]});
  await db.query("update live_sessions set instructor_id=$1, status='ended' where id=$2",[actor,templateRequest]);
  expect(await guide(courseId)).toMatchObject({sessions:[
    {id:competingRequest,assignedToYou:true,canManage:true},
    {id:templateRequest,status:'ended',assignedToYou:false,canManage:false},
  ]});
  const beforeMigration = await snapshot();
  await db.exec(readFileSync('../../supabase/migrations/20261212011025_reuse_hybrid_workshop.sql','utf8'));
  expect(await snapshot()).toEqual(beforeMigration);

});

it('una reserva incierta conserva identidad y no admite otra solicitud ni adopción por otro instructor', async () => {
  const courseId=await readyWorkshop(); await reserveTemplate();
  await db.query("insert into live_scheduling_requests(id,organization_id,user_id,state) values($1,$2,$3,'uncertain')",[templateRequest,academy,instructor]);
  await expect(reserveTemplate(competingRequest)).rejects.toThrow('HYBRID_SCHEDULING_RESERVED');
  await db.query('update courses set instructor_id=$1 where id=$2',[actor,courseId]);
  expect(await guide(courseId,actor)).toMatchObject({templates:[{reservation:{requestId:templateRequest,canResume:false}}]});
  await expect(reserveTemplate(templateRequest,futureStart,fixture.source.publication_id,actor)).rejects.toThrow('HYBRID_SCHEDULING_REQUEST_MISMATCH');
  expect((await db.query('select state from live_scheduling_requests')).rows).toEqual([{state:'uncertain'}]);
});

it('revalida aprobación vigente y no reemplaza una reserva al cambiar la revisión', async () => {
  await readyWorkshop(); await reserveTemplate();
  await receive(nextRevision()); await decide(movePublication);
  await expect(reserveTemplate()).rejects.toThrow('HYBRID_SCHEDULING_UNAVAILABLE');
  await expect(reserveTemplate(competingRequest,futureStart,movePublication)).rejects.toThrow('HYBRID_SCHEDULING_RESERVED');
  expect((await db.query('select request_id,publication_id from hybrid_template_scheduling_requests')).rows)
    .toEqual([{request_id:templateRequest,publication_id:fixture.source.publication_id}]);
});

it('deniega tenant, actor, membresía y habilitación ajenos antes de reservar', async () => {
  const courseId=await readyWorkshop();
  for(const [user,org] of [[outsider,academy],[outsider,otherAcademy],[instructor,otherAcademy]]) {
    await expect(guide(courseId,user,org)).rejects.toThrow('HYBRID_SCHEDULING_FORBIDDEN');
    await expect(reserveTemplate(templateRequest,futureStart,fixture.source.publication_id,user,org)).rejects.toThrow('HYBRID_SCHEDULING_FORBIDDEN');
  }
  await db.exec('begin');
  try {
    await db.query("update organization_users set status='suspended' where user_id=$1 and organization_id=$2",[instructor,academy]);
    await expect(reserveTemplate()).rejects.toThrow('HYBRID_SCHEDULING_FORBIDDEN');
  } finally { await db.exec('rollback'); }
  await db.exec('begin');
  try {
    await db.query('delete from organization_instructors where user_id=$1 and organization_id=$2',[instructor,academy]);
    await expect(guide(courseId)).rejects.toThrow('HYBRID_SCHEDULING_FORBIDDEN');
  } finally { await db.exec('rollback'); }
  await expect(reserveTemplate(templateRequest,'2000-01-01T10:00:00Z')).rejects.toThrow('HYBRID_SCHEDULING_INVALID');
  expect((await db.query('select request_id from hybrid_template_scheduling_requests')).rows).toEqual([]);
});

it('clientes públicos no pueden leer ni reservar y el servicio no puede escribir la tabla directamente', async () => {
  const courseId=await readyWorkshop();
  for(const role of ['anon','authenticated']) {
    await db.exec(`set role ${role}`);
    try {
      await expect(guide(courseId)).rejects.toThrow('permission denied');
      await expect(reserveTemplate()).rejects.toThrow('permission denied');
      await expect(db.query('select * from hybrid_template_scheduling_requests')).rejects.toThrow('permission denied');
    } finally { await db.exec('reset role'); }
  }
  await db.exec('set role service_role');
  try { await expect(db.query('delete from hybrid_template_scheduling_requests')).rejects.toThrow('permission denied'); }
  finally { await db.exec('reset role'); }
});
