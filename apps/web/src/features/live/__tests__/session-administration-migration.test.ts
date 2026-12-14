// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { administrationContext, administrationDatabase, future, preparation, qa, qaId, seedAdministration } from './session-administration.fixture';
import { editSessionAdministration, readSessionAdministration } from '../services/session-administration.service';
import { listLiveCatalog } from '../services/catalog.service';
import { liveSession } from '../server';

let db: PGlite;
beforeAll(async()=>{db=await administrationDatabase();},60000);
beforeEach(async()=>seedAdministration(db));
afterAll(async()=>db?.close());
const reassign=(actor=qa.admin,revision=0,target=qa.next,org=qa.org)=>editSessionAdministration(administrationContext(db,actor,org),qa.session,{action:'reassign',expected_revision:revision,instructor_id:target});
const reschedule=(revision=0)=>editSessionAdministration(administrationContext(db),qa.session,{action:'reschedule',expected_revision:revision,starts_at:future,time_zone:'America/Mexico_City'});
async function invariants() {
  return (await db.query(`select s.id,s.course_id,s.duration_minutes,s.video_provider,s.zoom_meeting_id,s.zoom_webinar_id,
    to_jsonb(b) as binding,to_jsonb(v) as credentials,to_jsonb(st) as preparation
    from live_sessions s join hybrid_publication_live_sessions b on b.session_id=s.id
    join live_video_credentials v on v.session_id=s.id join live_studio_state st on st.session_id=s.id where s.id=$1`,[qa.session])).rows[0];
}

describe('administración transaccional de la sesión histórica',()=>{
  it('muestra asignaciones independientes y no confunde autoría con acceso al aula',async()=>{
    const info=await readSessionAdministration(administrationContext(db),qa.session,0);
    expect(info).toMatchObject({revision:0,course_instructor_name:'Alex sintético',session_instructor_name:'Anterior QA',blocked_reason:null});
    await expect(liveSession(administrationContext(db,qa.next),qa.session)).rejects.toMatchObject({status:403,message:expect.stringContaining('otro instructor')});
    const catalog=await listLiveCatalog(administrationContext(db),new URLSearchParams({view:'instructor',period:'past'}));
    expect(catalog.sessions[0]).toMatchObject({id:qa.session,course_instructor_name:'Alex sintético',session_instructor_name:'Anterior QA'});
  });
  it('reasigna y reprograma el mismo ID conservando aula, plantilla, preparación y video',async()=>{
    const before=await invariants();
    await reassign();await reschedule(1);
    expect(await invariants()).toEqual(before);
    expect((await invariants()).preparation).toMatchObject({state:{engine_preparation:preparation}});
    const info=await readSessionAdministration(administrationContext(db),qa.session,0);
    expect(info.history).toHaveLength(2);
    expect(info.history[0]).toMatchObject({action:'reschedule',time_zone:'America/Mexico_City',actor_name:'Admin QA',revision:2});
    expect(new Date(info.starts_at).toISOString()).toBe(future);
    expect(info.history[1]).toMatchObject({action:'reassign',previous_instructor_name:'Anterior QA',instructor_name:'Alex sintético'});
    expect(JSON.stringify(info)).not.toContain('qa123');
    const access=await liveSession(administrationContext(db,qa.next),qa.session,true);
    expect(access.canManage).toBe(true);
    await expect(liveSession(administrationContext(db,qa.teacher),qa.session,true)).rejects.toMatchObject({status:403});
    const agenda=await listLiveCatalog(administrationContext(db,qa.next),new URLSearchParams({view:'instructor',period:'upcoming'}));
    expect(agenda.sessions.map(s=>s.id)).toEqual([qa.session]);
    expect(new Date(agenda.sessions[0].starts_at).toISOString()).toBe(future);
  });
  it.each([qa.learner,qa.teacher,qa.outsider])('deniega actor no administrador del tenant %s sin auditoría de éxito',async actor=>{
    await expect(reassign(actor)).rejects.toMatchObject({status:403});
    expect((await db.query('select count(*)::int as count from live_session_admin_audit')).rows).toEqual([{count:0}]);
  });
  it('revalida permisos aun si el contexto HTTP conservaba isAdmin',async()=>{
    await db.query("update organization_users set status='suspended' where user_id=$1",[qa.admin]);
    await expect(reassign()).rejects.toMatchObject({status:403});
    await expect(readSessionAdministration(administrationContext(db),qa.session,0)).rejects.toMatchObject({status:403});
  });
  it.each(['banned','inactive','disabled','other-organization'])('rechaza destino %s',async condition=>{
    if(condition==='banned')await db.query('update users set is_banned=true where id=$1',[qa.next]);
    if(condition==='inactive')await db.query("update organization_users set status='suspended' where user_id=$1",[qa.next]);
    if(condition==='disabled')await db.query('delete from organization_instructors where user_id=$1',[qa.next]);
    await expect(reassign(qa.admin,0,condition==='other-organization'?qa.outsider:qa.next)).rejects.toMatchObject({status:409});
  });
  it.each(['live','ended','cancelled'])('bloquea estado %s tanto en lectura como en escritura',async status=>{
    await db.query('update live_sessions set status=$1 where id=$2',[status,qa.session]);
    expect((await readSessionAdministration(administrationContext(db),qa.session,0)).blocked_reason).toBe('state');
    await expect(reassign(qa.admin,1)).rejects.toMatchObject({status:409,message:expect.stringContaining('programadas')});
  });
  it('bloquea Video Meeting legado sin llamar al proveedor',async()=>{
    await db.query("update live_sessions set video_provider='zoom-meeting' where id=$1",[qa.session]);
    await expect(reassign(qa.admin,1)).rejects.toMatchObject({status:409,message:expect.stringContaining('Video SDK')});
  });
  it.each(['recording','attendance','studio','answers'])('bloquea actividad registrada %s',async kind=>{
    if(kind==='recording')await db.query('insert into live_recording_runs(session_id) values($1)',[qa.session]);
    if(kind==='attendance')await db.query('insert into live_attendance(session_id,user_id) values($1,$2)',[qa.session,qa.teacher]);
    if(kind==='studio')await db.query("update live_studio_state set state=jsonb_set(state,'{members}',$1) where session_id=$2",[[{user_id:qa.teacher}],qa.session]);
    if(kind==='answers')await db.query("update live_studio_state set state=jsonb_set(state,'{answers}',$1) where session_id=$2",[[{user_id:qa.learner}],qa.session]);
    await expect(reschedule()).rejects.toMatchObject({status:409,message:expect.stringContaining('actividad')});
  });
  it('serializa reserva de invitación y bloquea edición hasta cancelarla',async()=>{
    await db.query("select live_reserve_session_invitation($1,$2,$3,starts_at,'google') from live_sessions where id=$3",[qa.org,qa.teacher,qa.session]);
    await expect(reschedule()).rejects.toMatchObject({status:409,message:expect.stringContaining('invitaciones')});
    await db.query('delete from instructor_calendar_events where session_id=$1',[qa.session]);
    await reschedule();
    await expect(db.query("select live_reserve_session_invitation($1,$2,$3,now()-interval '2 days','google')",[qa.org,qa.teacher,qa.session])).rejects.toThrow('LIVE_ADMIN_CONFLICT');
  });
  it('rechaza versión obsoleta, repetición y cambios de estado entre lectura y confirmación',async()=>{
    const results=await Promise.allSettled([reassign(),reschedule()]);
    expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    expect(results.find(r=>r.status==='rejected')).toMatchObject({reason:{status:409,message:expect.stringContaining('cambió')}});
    await expect(reassign()).rejects.toMatchObject({status:409});
    expect((await db.query('select count(*)::int as count from live_session_admin_audit')).rows[0].count).toBe(1);
    await db.query("update live_sessions set status='live' where id=$1",[qa.session]);
    await expect(reschedule(1)).rejects.toMatchObject({status:409,message:expect.stringContaining('cambió')});
  });
  it('revierte la edición si falla la auditoría',async()=>{
    await db.exec(`reset role;create function public.qa_fail_audit() returns trigger language plpgsql as $$begin raise exception 'QA_AUDIT_FAILURE';end$$;create trigger qa_fail_audit before insert on live_session_admin_audit for each row execute function qa_fail_audit();set role service_role`);
    try {
      await expect(reassign()).rejects.toMatchObject({status:503});
      const {rows}=await db.query('select instructor_id,admin_revision from live_sessions where id=$1',[qa.session]);
      expect(rows[0]).toEqual({instructor_id:qa.teacher,admin_revision:0});
    } finally {await db.exec('reset role;drop trigger qa_fail_audit on live_session_admin_audit;drop function qa_fail_audit();set role service_role');}
  });
  it('niega RPC y auditoría a clientes públicos incluso con IDs válidos',async()=>{
    await db.exec('reset role;set role authenticated');
    try {
      await expect(db.query("select live_edit_session($1,$2,$3,0,'reassign',$4)",[qa.org,qa.admin,qa.session,qa.next])).rejects.toThrow(/permission denied/i);
      await expect(db.query('select * from live_session_admin_audit')).rejects.toThrow(/permission denied/i);
      await expect(db.query('select live_session_administration($1,$2,$3)',[qa.org,qa.admin,qa.session])).rejects.toThrow(/permission denied/i);
    } finally {await db.exec('reset role;set role service_role');}
  });
  it('preserva otros permisos legítimos del instructor anterior como alumno',async()=>{
    await reassign();
    await db.query('insert into organization_course_assignments(organization_id,course_id,user_id) values($1,$2,$3)',[qa.org,qa.course,qa.teacher]);
    expect((await liveSession(administrationContext(db,qa.teacher),qa.session)).canManage).toBe(false);
    await expect(liveSession(administrationContext(db,qa.outsider,qa.otherOrg),qa.session)).rejects.toMatchObject({status:404});
  });
  it('pagina instructores y excluye cuentas no activas o de otras organizaciones',async()=>{
    for(let i=100;i<151;i++){
      const user=qaId(i);await db.query('insert into users(id,display_name) values($1,$2)',[user,'Instructor '+i]);
      await db.query("insert into organization_users values($1,$2,'member','active')",[qa.org,user]);
      await db.query('insert into organization_instructors(organization_id,user_id) values($1,$2)',[qa.org,user]);
    }
    const first=await readSessionAdministration(administrationContext(db),qa.session,0);
    const second=await readSessionAdministration(administrationContext(db),qa.session,1);
    expect(first.instructors).toHaveLength(50);expect(second.instructors).toHaveLength(3);
    expect(new Set([...first.instructors,...second.instructors].map(i=>i.user_id)).size).toBe(53);
  });
  it.each(['account','organization'])('rechaza la autorización revocada por %s',async condition=>{
    if(condition==='account')await db.query('update users set is_banned=true where id=$1',[qa.admin]);
    else await db.query('update organizations set is_active=false where id=$1',[qa.org]);
    await expect(reassign()).rejects.toMatchObject({status:403});
  });
  it('rechaza fecha pasada y zona inválida también en SQL directo',async()=>{
    await expect(db.query("select live_edit_session($1,$2,$3,0,'reschedule',null,now()-interval '1 day','UTC')",[qa.org,qa.admin,qa.session])).rejects.toThrow('LIVE_ADMIN_DATE');
    await expect(db.query("select live_edit_session($1,$2,$3,0,'reschedule',null,$4,'No/Existe')",[qa.org,qa.admin,qa.session,future])).rejects.toThrow('LIVE_ADMIN_DATE');
  });

});
