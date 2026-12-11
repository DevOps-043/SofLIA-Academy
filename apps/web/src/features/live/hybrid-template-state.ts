import type { HybridPublicationPackage } from '@/lib/course-import/contracts/hybrid-publication-package';
import { engineSessionManifestSchema } from './engine-preparation.contract';
import { applyStudioCommand, emptyStudioState } from './live-studio-domain';

/** Transforma la plantilla aprobada en estado inicial del aula, sin efectos externos. */
export function buildHybridTemplateState(publication: HybridPublicationPackage, templateId: string,
  courseId: string, organizationId: string, requestId: string, actorId: string) {
  const selected = publication.session_preparations.find(entry => entry.session_id === templateId);
  if (!selected) throw new Error('Plantilla aprobada no encontrada');
  const { template } = selected;
  const assetIds = new Set([...template.materials.map(item => item.asset_id),
    ...template.scenes.flatMap(item => item.asset_id ? [item.asset_id] : [])]);
  const assets = new Map(publication.assets.filter(asset => assetIds.has(asset.id)).map(asset => [asset.id, asset]));
  const path = (id: string) => `${organizationId}/${requestId}/${id}`;
  const manifest = engineSessionManifestSchema.parse({ ...template, version: 1, course_id: courseId,
    revision: `hybrid:${publication.source.publication_id}:${templateId}`,
    materials: template.materials.map(({ asset_id, ...material }) => ({ ...material,
      asset_path: path(asset_id), mime: assets.get(asset_id)?.mime, bytes: assets.get(asset_id)?.bytes })),
    scenes: template.scenes.map(({ asset_id, ...scene }) => ({ ...scene, ...(asset_id ? { asset_path: path(asset_id) } : {}) })),
  });
  const state = applyStudioCommand(emptyStudioState(), { type: 'import_engine', manifest }, {
    id: actorId, name: 'Instructor', canManage: true, courseId, status: 'scheduled',
  }, requestId, new Date().toISOString(), () => requestId);
  return { state, assets };
}
