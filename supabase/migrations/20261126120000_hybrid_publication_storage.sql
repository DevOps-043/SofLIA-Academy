-- Instancia SOFIA (Academy). Requiere organizations, courses y users.
-- Migración aditiva: no modifica el catálogo, asignaciones, progreso ni sesiones.
-- Sin backfill. El rollback de aplicación conserva estos registros privados.
begin;

create table if not exists public.hybrid_publication_organizations (
  source_organization_id uuid primary key,
  organization_id uuid not null unique references public.organizations(id),
  unique (source_organization_id, organization_id)
);

create table if not exists public.hybrid_publication_artifacts (
  source_organization_id uuid not null,
  artifact_id uuid not null,
  organization_id uuid not null,
  course_id uuid unique references public.courses(id),
  primary key (source_organization_id, artifact_id),
  foreign key (source_organization_id, organization_id)
    references public.hybrid_publication_organizations(source_organization_id, organization_id)
);

-- El recorrido y las plantillas sin programar son partes del mismo snapshot.
-- Se conserva una sola copia privada para que no diverjan de la revisión recibida.
create table if not exists public.hybrid_publication_revisions (
  source_organization_id uuid not null,
  artifact_id uuid not null,
  revision bigint not null check (revision between 1 and 9007199254740991),
  publication_id uuid not null unique,
  payload jsonb not null,
  received_by uuid references public.users(id) on delete set null,
  received_at timestamptz not null default now(),
  primary key (source_organization_id, artifact_id, revision),
  foreign key (source_organization_id, artifact_id)
    references public.hybrid_publication_artifacts(source_organization_id, artifact_id),
  check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 16777216),
  check (payload @> jsonb_build_object(
    'source', jsonb_build_object(
      'platform', 'courseengine', 'version', '2.0',
      'organization_id', source_organization_id, 'artifact_id', artifact_id,
      'revision', revision, 'publication_id', publication_id
    ),
    'delivery', jsonb_build_object('mode', 'HYBRID')
  ))
);

-- Ausencia de decisión significa RECEIVED. La decisión es única y terminal.
create table if not exists public.hybrid_publication_decisions (
  source_organization_id uuid not null,
  artifact_id uuid not null,
  revision bigint not null,
  status text not null check (status in ('APPROVED', 'REJECTED')),
  reviewed_by uuid references public.users(id) on delete set null,
  reviewed_at timestamptz not null default now(),
  primary key (source_organization_id, artifact_id, revision),
  foreign key (source_organization_id, artifact_id, revision)
    references public.hybrid_publication_revisions(source_organization_id, artifact_id, revision)
);

alter table public.hybrid_publication_organizations enable row level security;
alter table public.hybrid_publication_artifacts enable row level security;
alter table public.hybrid_publication_revisions enable row level security;
alter table public.hybrid_publication_decisions enable row level security;

revoke all on public.hybrid_publication_organizations, public.hybrid_publication_artifacts,
  public.hybrid_publication_revisions, public.hybrid_publication_decisions
  from public, anon, authenticated, service_role;
grant select on public.hybrid_publication_organizations, public.hybrid_publication_artifacts,
  public.hybrid_publication_revisions, public.hybrid_publication_decisions to service_role;

commit;
