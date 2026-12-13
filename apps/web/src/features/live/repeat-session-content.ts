import { emptyStudioState } from './live-studio-domain';
import { studioStateSchema, type StudioState } from './live-studio.contract';

/** Lista explícita: no trasladar actividad ni permisos individuales al aula nueva. */
export function repeatSessionContent(source: StudioState, orgId: string, sourceId: string, targetId: string): StudioState {
  const path = (value: string) => {
    const parts = value.split('/');
    if (parts.length !== 3 || parts[0] !== orgId || parts[1] !== sourceId ||
      !/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/.test(parts[2])) {
      throw new Error('Un archivo de la preparación no pertenece al aula de origen.');
    }
    return `${orgId}/${targetId}/${parts[2]}`;
  };
  return studioStateSchema.parse({
    ...emptyStudioState(), revision: 1,
    engine_revision: source.engine_revision,
    ...(source.engine_preparation ? { engine_preparation: structuredClone(source.engine_preparation) } : {}),
    scenes: source.scenes.map(scene => ({ ...scene, ...(scene.asset_path ? { asset_path: path(scene.asset_path) } : {}) })),
    materials: source.materials.map(material => ({ ...material, asset_path: path(material.asset_path) })),
    quizzes: structuredClone(source.quizzes), practices: structuredClone(source.practices),
  });
}
