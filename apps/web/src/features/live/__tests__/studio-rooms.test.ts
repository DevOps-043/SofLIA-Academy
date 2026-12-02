// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { projectStudioResponse } from '../studio-response';
import { emptyStudioState, applyStudioCommand } from '../live-studio-domain';
import { studioSnapshotSchema } from '../live-studio.contract';

const id = (n:number) => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const now='2026-11-18T16:00:00.000Z';
function response(){
  const state=emptyStudioState();
  state.practices=[{id:id(3),title:'Una actividad',instructions:'Trabajen juntos.',collaboration:{mode:'teams',team_size:4}}];
  state.rooms=[{id:id(4),name:'Sala 1',user_ids:[id(1),id(2)]}];
  state.room_activity={practice_id:id(3),mode:'size',value:4,opened_at:now};
  return {snapshot:{session_id:id(5),user_id:id(1),can_manage:false,title:'Clase',server_time:now,state,asset_urls:{}}};
}
describe('compatibilidad de salas',()=>{
  it('retira toda la ampliación en clientes anteriores con y sin participación',()=>{
    for(const participation of [true,false]){
      const output=projectStudioResponse(response(), { participation }).snapshot!;
      expect(output).not.toHaveProperty('rooms_version');
      expect(output.state).not.toHaveProperty('room_activity');
      expect(output.state.practices[0]).not.toHaveProperty('collaboration');
      expect(output.state.rooms[0].user_ids).toEqual([id(1)]);
      if(participation) expect(output).toHaveProperty('participation_version',1);
      else expect(output).not.toHaveProperty('participation_version');
    }
  });
  it('conserva los metadatos y confirma la ampliación solo al negociarla',()=>{
    const output=projectStudioResponse(response(), { participation: true, rooms: true });
    expect(output.snapshot?.rooms_version).toBe(1);
    expect(output.snapshot?.state.room_activity?.practice_id).toBe(id(3));
    expect(output.snapshot?.state.practices[0].collaboration).toEqual({mode:'teams',team_size:4});
    expect(studioSnapshotSchema.safeParse(output.snapshot).success).toBe(true);
  });
  it('permite redistribuir salas legadas sin sobrescribir una actividad abierta', () => {
    const actor = { id: id(9), name: 'Instructor', canManage: true, courseId: id(6), status: 'live' };
    const state = response().snapshot.state;
    state.members = [{ user_id: id(1), name: 'Persona', instructor: false, room_id: id(4), seen_at: now }];
    const command = { type: 'rooms', mode: 'count', value: 1 } as const;
    expect(() => applyStudioCommand(state, command, actor, id(8), now, () => id(10))).toThrow('Cierra las salas');
    delete state.room_activity;
    const redistributed = applyStudioCommand(state, command, actor, id(8), now, () => id(10));
    expect(redistributed.rooms).toEqual([{ id: id(10), name: 'Sala 1', user_ids: [id(1)] }]);
    expect(redistributed).not.toHaveProperty('room_activity');
  });
  it('rechaza administración de participantes en los tres comandos nuevos',()=>{
    const actor={id:id(1),name:'Persona',canManage:false,courseId:id(6),status:'live'};
    const state=response().snapshot.state;
    expect(()=>applyStudioCommand(state,{type:'open_rooms',practice_id:id(3),mode:'size',value:4},actor,id(9),now,()=>id(10))).toThrow('permisos');
    expect(()=>applyStudioCommand(state,{type:'assign_room',user_id:id(1),room_id:id(4)},actor,id(9),now,()=>id(10))).toThrow('permisos');
    expect(()=>applyStudioCommand(state,{type:'rename_room',room_id:id(4),name:'Otra sala'},actor,id(9),now,()=>id(10))).toThrow('permisos');
  });
});
