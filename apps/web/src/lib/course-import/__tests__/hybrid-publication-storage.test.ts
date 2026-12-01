// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import fixture from '../contracts/fixtures/hybrid-package-v2.json';
import { HYBRID_ASSET_MAX_BYTES, HYBRID_ASSET_MIME_TYPES } from '../contracts/hybrid-publication-preparation';
import { hybridPublicationPackageSchema } from '../contracts/hybrid-publication-package';

const database = new PGlite();
const academy = '20000000-0000-4000-8000-000000000001';
const actor = '20000000-0000-4000-8000-000000000002';
const outsider = '20000000-0000-4000-8000-000000000003';
const source = fixture.source;
const migrations = [
  '20261126120000_hybrid_publication_storage.sql',
  '20261126120500_hybrid_publication_assets.sql',
  '20261126121000_receive_hybrid_publication.sql',
];

beforeAll(async () => {
  await database.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema storage;
    create table storage.buckets(
      id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
    );
    create table storage.objects(bucket_id text references storage.buckets, name text);
    alter table storage.objects enable row level security;
    grant usage on schema storage to anon, authenticated;
    grant select, insert on storage.objects to anon, authenticated;
    create policy legacy_objects on storage.objects for all to anon, authenticated
      using (true) with check (true);
    create table organizations(id uuid primary key, slug text unique, is_active boolean default true);
    create table users(id uuid primary key, is_banned boolean default false);
    create table organization_users(
      organization_id uuid references organizations, user_id uuid references users,
      role text, status text, primary key (organization_id,user_id)
    );
    create table courses(id uuid primary key);
  `);
  for (let attempt = 0; attempt < 2; attempt++) {
    for (const migration of migrations) {
      await database.exec(readFileSync(resolve(process.cwd(), '../../supabase/migrations', migration), 'utf8'));
    }
  }
  await database.query('insert into organizations(id, slug) values ($1, $2)', [academy, source.organization_slug]);
  await database.query('insert into users(id) values ($1), ($2)', [actor, outsider]);
  await database.query("insert into organization_users values ($1, $2, 'admin', 'active'), ($1, $3, 'member', 'active')", [academy, actor, outsider]);
  await database.query('insert into hybrid_publication_organizations values ($1, $2)', [source.organization_id, academy]);
}, 60_000);

afterAll(async () => { await database.close(); });

beforeEach(async () => {
  await database.exec('truncate hybrid_publication_decisions, hybrid_publication_revisions, hybrid_publication_artifacts, hybrid_publication_assets');
});

async function asRole(role: 'anon' | 'authenticated' | 'service_role', run: () => Promise<void>) {
  await database.exec(`set role ${role}`);
  try {
    await run();
  } finally {
    await database.exec('reset role');
  }
}

function receive(payload: typeof fixture, user = actor) {
  const { organization_id, artifact_id, revision, publication_id } = payload.source;
  return database.query<{ status: string }>('select public.receive_hybrid_publication($1,$2,$3,$4,$5,$6) as status',
    [user, organization_id, artifact_id, revision, publication_id, payload]);
}

function stage(phase: 'reserve' | 'inspect' | 'confirm', payload = fixture, user = actor, asset = payload.assets[0]) {
  const { organization_id, organization_slug, artifact_id, publication_id } = payload.source;
  return database.query<{ status: string }>('select stage_hybrid_publication_asset($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as status',
    [phase, user, organization_id, organization_slug, artifact_id, publication_id, asset.id, asset.mime, asset.bytes, asset.sha256]);
}

async function registerVerifiedAsset(payload = fixture) {
  await stage('reserve', payload);
  await stage('confirm', payload);
}

it('comparte un paquete válido con Architect y conserva documentos y referencias', () => {
  const parsed = hybridPublicationPackageSchema.parse(fixture);
  expect(parsed.session_preparations[0].template.preparation.documents).toHaveLength(14);
  expect(parsed.assets[0].id).toBe(parsed.session_preparations[0].template.materials[0].asset_id);
  expect(hybridPublicationPackageSchema.safeParse({ ...fixture, assets: [] }).success).toBe(false);
});

it('el preflight distingue el receptor inicial de las funciones de activación pendientes', async () => {
  const sql = readFileSync(resolve(process.cwd(), '../../supabase/scripts/hybrid-publication-preflight.sql'), 'utf8');
  const [relations, routines, buckets] = await database.exec(sql);
  const tables = relations.rows.filter(row => String(row.name).startsWith('hybrid_publication_') && row.present);
  expect(tables).toHaveLength(5);
  expect(tables.every(row => row.rls_enabled)).toBe(true);
  expect(relations.rows).toContainEqual(expect.objectContaining({ name: 'hybrid_publication_live_sessions', present: false }));
  expect(routines.rows).toHaveLength(10);
  expect(routines.rows).toContainEqual(expect.objectContaining({
    signature: 'public.hybrid_publication_large_video_limit()',
    present: false,
  }));
  const installed = routines.rows.filter(row => row.present);
  expect(installed).toHaveLength(2);
  expect(installed.every(row => row.service_can_execute && !row.authenticated_can_execute && !row.anon_can_execute)).toBe(true);
  expect(buckets.rows).toContainEqual(expect.objectContaining({ id: 'hybrid-publication-assets', public: false }));
});

it('recibe una revisión inmutable, deduplica el reintento y protege el historial', async () => {
  await asRole('service_role', async () => {
    await registerVerifiedAsset();
    expect((await receive(fixture)).rows).toEqual([{ status: 'RECEIVED' }]);
    expect((await receive(fixture)).rows).toEqual([{ status: 'RECEIVED' }]);
    await expect(receive({ ...fixture, course: { ...fixture.course, title: 'Cambio' } })).rejects.toThrow('HYBRID_PUBLICATION_REVISION_CONFLICT');
    await expect(database.query("update hybrid_publication_revisions set payload = '{}'")).rejects.toThrow('permission denied');
    await expect(database.query('delete from hybrid_publication_revisions')).rejects.toThrow('permission denied');
    expect((await database.query('select payload from hybrid_publication_revisions')).rows).toEqual([{ payload: fixture }]);
    await expect(receive({ ...fixture, source: { ...source, revision: source.revision - 1 } })).rejects.toThrow('HYBRID_PUBLICATION_STALE');
  });
});

it('deniega tenant, slug y membresía no autorizados antes de reservar artefactos', async () => {
  await asRole('service_role', async () => {
    await expect(receive(fixture, outsider)).rejects.toThrow('HYBRID_PUBLICATION_FORBIDDEN');
    await expect(receive({ ...fixture, source: { ...source, organization_id: academy } })).rejects.toThrow('HYBRID_PUBLICATION_FORBIDDEN');
    await expect(receive({ ...fixture, source: { ...source, organization_slug: 'otra-organizacion' } })).rejects.toThrow('HYBRID_PUBLICATION_FORBIDDEN');
    expect((await database.query('select artifact_id from hybrid_publication_artifacts')).rows).toEqual([]);
  });
});

it('revierte la reserva de artefacto cuando la publicación ya corresponde a otro artefacto', async () => {
  const otherArtifact = '20000000-0000-4000-8000-000000000004';
  await asRole('service_role', async () => {
    await registerVerifiedAsset();
    await receive(fixture);
    const conflict = { ...fixture, source: { ...source, artifact_id: otherArtifact } };
    await registerVerifiedAsset(conflict);
    await expect(receive(conflict)).rejects.toThrow('HYBRID_PUBLICATION_ID_CONFLICT');
    expect((await database.query('select artifact_id from hybrid_publication_artifacts')).rows).toEqual([{ artifact_id: source.artifact_id }]);
  });
});

it('una confirmación posterior conserva la decisión sin reescribir la revisión', async () => {
  await registerVerifiedAsset();
  await receive(fixture);
  await database.query(`
    insert into hybrid_publication_decisions(source_organization_id, artifact_id, revision, status, reviewed_by)
    values ($1, $2, $3, 'REJECTED', $4)
  `, [source.organization_id, source.artifact_id, source.revision, actor]);
  await asRole('service_role', async () => {
    expect((await receive(fixture)).rows).toEqual([{ status: 'REJECTED' }]);
    expect((await database.query('select payload from hybrid_publication_revisions')).rows).toEqual([{ payload: fixture }]);
  });
});

it('deniega acceso directo a revisiones privadas y ejecución a roles del navegador', async () => {
  for (const role of ['anon', 'authenticated'] as const) {
    await asRole(role, async () => {
      await expect(database.query('select payload from hybrid_publication_revisions')).rejects.toThrow('permission denied');
      await expect(receive(fixture)).rejects.toThrow('permission denied');
    });
  }
});

it('mantiene el recibo exacto después de cambiar el slug de la organización', async () => {
  await registerVerifiedAsset();
  await receive(fixture);
  await database.query("update organizations set slug = 'nombre-actual' where id = $1", [academy]);
  try {
    await asRole('service_role', async () => {
      const exactRetry = await receive(fixture);
      expect(exactRetry.rows).toEqual([{ status: 'RECEIVED' }]);
      const nextRevision = { ...fixture, source: { ...source, revision: source.revision + 1 } };
      await expect(receive(nextRevision)).rejects.toThrow('HYBRID_PUBLICATION_FORBIDDEN');
    });
  } finally {
    await database.query('update organizations set slug = $2 where id = $1', [academy, source.organization_slug]);
  }
});

it('solo registra recepción después de verificar la custodia del archivo exacto', async () => {
  await asRole('service_role', async () => {
    await expect(stage('confirm')).rejects.toThrow('HYBRID_PUBLICATION_ASSET_NOT_RESERVED');
    await expect(stage('reserve', fixture, outsider)).rejects.toThrow('HYBRID_PUBLICATION_FORBIDDEN');
    await expect(receive(fixture)).rejects.toThrow('HYBRID_PUBLICATION_ASSETS_PENDING');
    expect((await stage('reserve')).rows).toEqual([{ status: 'RESERVED' }]);
    await expect(receive(fixture)).rejects.toThrow('HYBRID_PUBLICATION_ASSETS_PENDING');
    await expect(stage('confirm', fixture, actor, { ...fixture.assets[0], bytes: 129 })).rejects.toThrow('HYBRID_PUBLICATION_ASSET_CONFLICT');
    expect((await stage('confirm')).rows).toEqual([{ status: 'VERIFIED' }]);
    expect((await stage('inspect')).rows).toEqual([{ status: 'VERIFIED' }]);
    expect((await receive(fixture)).rows).toEqual([{ status: 'RECEIVED' }]);
    const otherArtifact = { ...fixture, source: { ...source, artifact_id: '20000000-0000-4000-8000-000000000004' } };
    await expect(receive(otherArtifact)).rejects.toThrow('HYBRID_PUBLICATION_ASSETS_PENDING');
    expect((await database.query('select artifact_id from hybrid_publication_artifacts')).rows).toEqual([{ artifact_id: source.artifact_id }]);
  });
});

it('acota la suma de reservas por publicación y no vuelve a contar los reintentos', async () => {
  const reserve = (index: number) => stage('reserve', fixture, actor, {
    ...fixture.assets[0], bytes: 25 * 1024 * 1024,
    id: `20000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  });
  await asRole('service_role', async () => {
    for (let index = 1; index <= 10; index++) await reserve(index);
    expect((await reserve(10)).rows).toEqual([{ status: 'RESERVED' }]);
    await expect(reserve(11)).rejects.toThrow('HYBRID_PUBLICATION_ASSET_QUOTA');
  });
});

it('el bucket privado queda fuera de una política general de Storage', async () => {
  const { rows } = await database.query('select public, file_size_limit::integer, allowed_mime_types from storage.buckets where id = $1',
    ['hybrid-publication-assets']);
  expect(rows).toEqual([{
    public: false, file_size_limit: HYBRID_ASSET_MAX_BYTES, allowed_mime_types: [...HYBRID_ASSET_MIME_TYPES],
  }]);
  await database.query("insert into storage.objects values ('hybrid-publication-assets', 'incoming/sintetico')");
  await asRole('authenticated', async () => {
    expect((await database.query('select name from storage.objects')).rows).toEqual([]);
    await expect(database.query("insert into storage.objects values ('hybrid-publication-assets', 'verified/sintetico')")).rejects.toThrow('row-level security');
    await expect(stage('reserve')).rejects.toThrow('permission denied');
  });
});
