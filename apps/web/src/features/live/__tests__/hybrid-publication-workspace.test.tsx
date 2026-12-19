import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SchedulingReservation } from '../scheduling-guide.contract';
import { HybridPublicationWorkspace } from '../HybridPublicationWorkspace';
import { LIVE_DATE_TIME_VALUE_SELECTOR } from '../components/LiveDateTimeField';
import fixture from '@/lib/course-import/contracts/fixtures/hybrid-package-v2.json';

const base = '/api/pulsehub/business/hybrid-publications';
const endpoint = `${base}/${fixture.source.publication_id}`;
const courseId='20000000-0000-4000-8000-000000000091';
vi.mock('next/navigation',()=>({useSearchParams:()=>new URLSearchParams()}));

function renderReview(role: 'reviewer' | 'instructor' | 'admin' | 'admin-instructor', publication = fixture, reservation: SchedulingReservation | null = null, initialFailure?: 'list') {
  const status = role === 'reviewer' ? 'RECEIVED' : 'APPROVED';
  let failList = initialFailure === 'list';
  const fetcher = vi.fn(async (url: string, options: RequestInit = {}) => {
    if (url === base && failList) { failList = false; throw new TypeError('Failed to fetch'); }
    if (options.method === 'POST') return url.endsWith('/schedule')
      ? Response.json({ error: 'Resultado pendiente' }, { status: 503 })
      : Response.json({ success: true });
    if(url.endsWith('/scheduling')) return Response.json({kind:'hybrid',courseId,publicationId:fixture.source.publication_id,
      revision:fixture.source.revision,enabled:true,isAdmin:false,canSchedule:true,hasMoreSessions:false,sessions:[],
      templates:publication.delivery.sessions.map(session=>({id:session.session_id,title:session.title,minutes:session.minutes,sessionId:null,reservation}))});
    if (url === base) return Response.json({
      publications: [{ publication_id: fixture.source.publication_id, title: fixture.course.title, revision: fixture.source.revision, status }],
    });
    return Response.json({
      publication, status, sessions: [], canReview: role !== 'instructor',
      canManageCourse: role === 'instructor' || role === 'admin-instructor',
      canSchedule: role === 'instructor' || role === 'admin-instructor', canActivate: false,
      courseId,
    });
  });
  vi.stubGlobal('fetch', fetcher);
  const view = render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, revalidateOnFocus: false }}>
    <HybridPublicationWorkspace orgSlug="pulsehub" />
  </SWRConfig>);
  return { fetcher, view };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('revisión y programación híbrida en Academy', () => {
  it('enlaza la asignación y la vista previa para administración sin autoría', async () => {
    renderReview('admin');
    fireEvent.click(await screen.findByRole('button', { name: /Aprobado/ }));
    expect(await screen.findByRole('link', { name: /Asignar curso a alumnos/ }))
      .toHaveAttribute('href', `/pulsehub/business-panel/courses/${courseId}`);
    expect(screen.getByRole('link', { name: 'Revisar contenido de Academy' })).toHaveAttribute('href', '#hybrid-content');
    expect(screen.queryByRole('link', { name: /Ver alumnos/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Ver contenido del curso' })).not.toBeInTheDocument();
    expect(screen.getByText(/estadísticas docentes están disponibles para el instructor asignado/)).toBeInTheDocument();
  });

  it('conserva gestión docente y asignación cuando el administrador también es autor', async () => {
    renderReview('admin-instructor');
    fireEvent.click(await screen.findByRole('button', { name: /Aprobado/ }));
    expect(await screen.findByRole('link', { name: 'Ver contenido del curso' })).toHaveAttribute('href', `/pulsehub/instructor/courses/${courseId}`);
    expect(screen.getByRole('link', { name: /Ver alumnos/ })).toHaveAttribute('href', `/pulsehub/instructor/statistics/${courseId}`);
    expect(screen.getByRole('link', { name: /Asignar curso a alumnos/ })).toBeInTheDocument();
  });

  it('muestra el recorrido y exige confirmar antes de aprobar la revisión seleccionada', async () => {
    const { fetcher } = renderReview('reviewer');
    fireEvent.click(await screen.findByRole('button', { name: /Recibido/ }));
    expect(await screen.findByRole('heading', { name: 'Recorrido' })).toBeInTheDocument();
    expect(screen.getAllByText('Ver preparación y documentos').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar' }));
    expect(fetcher.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar aprobación' }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledWith(`${endpoint}/decision`, expect.objectContaining({
      method: 'POST', body: JSON.stringify({ decision: 'APPROVED' }),
    })));
  });

  it('requiere una fecha del instructor y conserva la reserva de programación', async () => {
    const { fetcher, view } = renderReview('instructor');
    fireEvent.click(await screen.findByRole('button', { name: /Aprobado/ }));
    await screen.findAllByRole('button', { name: 'Programar sesión' });
    expect(screen.queryByRole('button', { name: 'Aprobar' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: /Título del aula/ })).toBeNull();
    const input = view.container.querySelector<HTMLInputElement>(LIVE_DATE_TIME_VALUE_SELECTOR)!;
    expect(input.value).toBe('');
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true);
    const startsAt = '2099-01-15T10:30';
    fireEvent.change(input, { target: { value: startsAt } });
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false);
    fireEvent.submit(input.form!);
    const request = () => JSON.parse(String(fetcher.mock.calls.find(([url]) => url === `${endpoint}/schedule`)?.[1]?.body));
    await waitFor(() => expect(request()).toEqual({
      templateId: fixture.session_preparations[0].session_id,
      startsAt: new Date(startsAt).toISOString(), requestId: expect.any(String),
    }));
    const requestId = request().requestId;
    expect(input).toBeDisabled();
    const retry = await within(input.form!).findByRole('button', { name: 'Consultar o reintentar programación' });
    fireEvent.click(retry);
    await waitFor(() => {
      const attempts = fetcher.mock.calls.filter(([url]) => url === `${endpoint}/schedule`);
      expect(attempts).toHaveLength(2);
      expect(JSON.parse(String(attempts[1][1]?.body)).requestId).toBe(requestId);
    });
  });

  it('pide un título de aula para la plantilla histórica y lo conserva al reintentar', async () => {
    const publication = structuredClone(fixture);
    publication.delivery.sessions[0].title = 'A'.repeat(161);
    const { fetcher, view } = renderReview('instructor', publication);
    fireEvent.click(await screen.findByRole('button', { name: /Aprobado/ }));
    const title = await screen.findByRole<HTMLInputElement>('textbox', { name: /Título del aula en Hub/ });
    const date = view.container.querySelector<HTMLInputElement>(LIVE_DATE_TIME_VALUE_SELECTOR)!;
    const startsAt = '2099-01-15T10:30';
    fireEvent.change(date, { target: { value: startsAt } });
    fireEvent.submit(date.form!);
    expect(screen.getByRole('alert').textContent).toContain('160 caracteres');

    fireEvent.change(title, { target: { value: '  gestión del tiempo  ' } });
    fireEvent.submit(date.form!);
    const requests = () => fetcher.mock.calls.filter(([url]) => url === `${endpoint}/schedule`)
      .map(([, options]) => JSON.parse(String(options?.body)));
    await waitFor(() => expect(requests()).toEqual([{
      templateId: fixture.session_preparations[0].session_id, requestId: expect.any(String),
      startsAt: new Date(startsAt).toISOString(), title: 'gestión del tiempo',
    }]));
    expect(title.disabled).toBe(true);
    fireEvent.click(await screen.findByRole('button', { name: 'Consultar o reintentar programación' }));
    await waitFor(() => expect(requests()).toHaveLength(2));
    expect(requests()[1]).toEqual(requests()[0]);
  });
});

describe('presentación de la revisión', () => {
  it('pide elegir una publicación y muestra su estado y revisión en la tarjeta', async () => {
    renderReview('instructor');
    const card = await screen.findByRole('button', { name: /Aprobado/ });
    expect(card).toHaveTextContent(`Revisión ${fixture.source.revision}`);
    expect(card).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('Elige una publicación para revisar su recorrido, contenido y sesiones.')).toBeInTheDocument();
    fireEvent.click(card);
    await screen.findByRole('heading', { name: fixture.course.title });
    expect(card).toHaveAttribute('aria-pressed', 'true');
  });

  it('resume el taller y distingue los tramos de Academy y Hub en el recorrido', async () => {
    renderReview('instructor');
    fireEvent.click(await screen.findByRole('button', { name: /Aprobado/ }));
    expect(await screen.findByRole('link', { name: /Ver alumnos/ })).toHaveAttribute('href', `/pulsehub/instructor/statistics/${courseId}`);
    expect(screen.getAllByText(/Documentos de apoyo/).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: /Asignar curso a alumnos/ })).not.toBeInTheDocument();
    const summary = await screen.findByRole('complementary', { name: 'Resumen del taller' });
    const liveSessions = within(summary).getByText('Sesiones en vivo').parentElement!;
    expect(liveSessions).toHaveTextContent(String(fixture.delivery.sessions.length));
    expect(within(summary).getByText('Lecciones en Academy').parentElement).toHaveTextContent(String(fixture.lessons.length));
    expect(within(summary).getByRole('link', { name: /Recorrido/ })).toHaveAttribute('href', '#hybrid-route');

    const route = screen.getByRole('heading', { name: 'Recorrido' }).closest('section')!;
    const steps = within(route).getAllByRole('listitem').filter(item => item.parentElement?.tagName === 'OL');
    expect(steps).toHaveLength(fixture.delivery.route.length);
    expect(within(route).getAllByText(/Autoestudio · Academy/)).not.toHaveLength(0);
    expect(within(route).getAllByText(/En vivo · Soflia Hub/)).not.toHaveLength(0);
  });

  it('lista las actividades de cada lección con su tipo', async () => {
    renderReview('instructor');
    fireEvent.click(await screen.findByRole('button', { name: /Aprobado/ }));
    const content = (await screen.findByRole('heading', { name: 'Contenido de Academy' })).closest('section')!;
    const lesson = fixture.lessons.find(item => item.activities.length > 0)!;
    const activities = within(content).getAllByRole('list', { name: 'Actividades' })[0];
    // En el fixture el título de la actividad coincide con su tipo; se comprueban ambos.
    expect(within(activities).getAllByText(lesson.activities[0].title)).not.toHaveLength(0);
    expect(within(activities).getByRole('listitem')).toHaveTextContent(/Lectura|Ejercicio|Evaluación|Diálogo con SofLIA/);
  });

  it('prioriza la preparación y permite desplegar cada sección reservada de la guía', async () => {
    const publication = structuredClone(fixture);
    const documents = publication.session_preparations[0].template.preparation.documents;
    const guide = documents.find(document => document.kind === 'facilitator_guide')!;
    guide.title = 'Guía del ponente';
    guide.facilitator_sections = [
      { heading: 'Qué comprender', body: 'Primera nota reservada.\nSegunda línea de la nota.' },
      { heading: 'Qué conducir', body: 'Criterio reservado para conducir la práctica.' },
      ...Array.from({ length: 29 }, (_, index) => ({
        heading: `Sección ${index + 3}`,
        body: 'Contenido reservado. '.repeat(67).slice(0, 1324),
      })),
    ];
    const participantDocument = documents.find(document => document.kind === 'participant_material')!;
    participantDocument.title = 'Material del participante';
    participantDocument.participant_sections = [{ heading: 'Consigna', body: 'Material para el grupo.' }];
    participantDocument.facilitator_sections = [{ heading: 'Notas privadas', body: 'Respuesta esperada reservada.' }];

    renderReview('instructor', publication);
    fireEvent.click(await screen.findByRole('button', { name: /Aprobado/ }));
    const preparation = (await screen.findByText('Ver preparación y documentos')).closest('details')!;
    const checklist = within(preparation).getByText('Comprueba la agenda y los tiempos de cada bloque.').closest('ol')!;
    expect(within(checklist).getAllByRole('listitem', { hidden: true })).toHaveLength(3);
    const support = within(preparation).getByText('Documentos de apoyo (10)').closest('details')!;
    expect(support.open).toBe(false);
    const guideCard = within(preparation).getByText(guide.title).closest('details')!;
    expect(support).not.toContainElement(guideCard);
    expect(guideCard.querySelectorAll('details')).toHaveLength(31);
    expect(within(guideCard).queryByText('Para participantes')).toBeNull();
    expect(within(guideCard).getByText('Para quien facilita')).toBeInTheDocument();
    const first = within(guideCard).getByText('Qué comprender').closest('details')!;
    const second = within(guideCard).getByText('Qué conducir').closest('details')!;
    expect(first.open).toBe(true);
    expect(second.open).toBe(false);
    expect(first.querySelector('p')?.textContent).toBe(guide.facilitator_sections[0].body);
    const toggle = within(guideCard).getByText('Qué conducir');
    fireEvent.click(toggle);
    expect(second.open).toBe(true);
    expect(first.open).toBe(true);
    fireEvent.click(toggle);
    expect(second.open).toBe(false);

    const participantCard = within(support).getByText(participantDocument.title).closest('details')!;
    const forParticipants = within(participantCard).getByText('Para participantes').parentElement!;
    expect(within(forParticipants).getByText('Material para el grupo.')).toBeInTheDocument();
    expect(within(forParticipants).queryByText('Respuesta esperada reservada.')).toBeNull();
    const forFacilitator = within(participantCard).getByText('Para quien facilita').parentElement!;
    expect(within(forFacilitator).getByText('Respuesta esperada reservada.')).toBeInTheDocument();
  });

  it('expone los documentos de preparación con su audiencia', async () => {
    renderReview('instructor');
    fireEvent.click(await screen.findByRole('button', { name: /Aprobado/ }));
    const documents = fixture.session_preparations[0].template.preparation.documents;
    expect(await screen.findByText(`${documents.length} documentos`)).toBeInTheDocument();
    expect(screen.getAllByText(documents[0].title)).toHaveLength(documents.filter(item => item.title === documents[0].title).length);
  });
});

it('permite recuperar el título elegido para una reserva histórica sin cambiar su identidad ni instante', async () => {
  const publication = structuredClone(fixture);
  publication.delivery.sessions[0].title = 'A'.repeat(161);
  const reservation = {requestId: '10000000-0000-4000-8000-000000000030', startsAt: '2099-01-15T16:30:22.123Z', canResume: true};
  const {fetcher, view} = renderReview('instructor', publication, reservation);
  fireEvent.click(await screen.findByRole('button', {name: /Aprobado/}));
  const title = await screen.findByRole<HTMLInputElement>('textbox', {name: /Título del aula en Hub/});
  expect(title).toBeEnabled();
  const date = view.container.querySelector<HTMLInputElement>(LIVE_DATE_TIME_VALUE_SELECTOR)!;
  expect(date).toBeDisabled();
  fireEvent.change(title, {target: {value: 'Gestión del tiempo'}});
  fireEvent.submit(date.form!);
  await waitFor(() => expect(fetcher).toHaveBeenCalledWith(`${endpoint}/schedule`, expect.objectContaining({
    method: 'POST', body: JSON.stringify({templateId: publication.session_preparations[0].session_id,
      requestId: reservation.requestId, startsAt: reservation.startsAt, title: 'Gestión del tiempo'}),
  })));
  expect(title).toBeDisabled();
});

it('explica el título aprobado antes de programar sin cambiar el título solicitado por el contrato',async()=>{
 renderReview('instructor');fireEvent.click(await screen.findByRole('button',{name:/Aprobado/}));
 expect(await screen.findAllByText('El título del aula en Academy y Hub se toma de esta plantilla aprobada.')).not.toHaveLength(0);
});

it('recupera el detalle tras un fallo de red sin emitir mutaciones',async()=>{
 const {fetcher}=renderReview('instructor');await screen.findByRole('button',{name:/Aprobado/});
 const original=fetcher.getMockImplementation()!;
 fetcher.mockRejectedValueOnce(new TypeError('Failed to fetch'));
 fireEvent.click(screen.getByRole('button',{name:/Aprobado/}));
 await screen.findByRole('alert');expect(screen.queryByText('Failed to fetch')).not.toBeInTheDocument();
 fetcher.mockImplementation(original);
 fireEvent.click(screen.getByRole('button',{name:'Reintentar carga de la revisión'}));
 await screen.findByRole('heading',{name:fixture.course.title});
 expect(fetcher.mock.calls.every(([,options])=>!options?.method)).toBe(true);
});

it('recupera la lista tras un fallo inicial solo mediante lecturas',async()=>{
 const {fetcher}=renderReview('instructor',fixture,null,'list');
 await screen.findByRole('alert');expect(screen.queryByText('Failed to fetch')).not.toBeInTheDocument();
 expect(fetcher.mock.calls.filter(([url])=>url===base)).toHaveLength(1);
 fireEvent.click(screen.getByRole('button',{name:'Reintentar carga de la lista'}));
 await screen.findByRole('button',{name:/Aprobado/});
 expect(fetcher.mock.calls.filter(([url])=>url===base)).toHaveLength(2);
 expect(fetcher.mock.calls.every(([,options])=>!options?.method)).toBe(true);
});

it('permite cambiar la fecha tras un conflicto sin reserva y confirmar una nueva edición', async () => {
  const {fetcher,view}=renderReview('instructor');
  const previous=fetcher.getMockImplementation()!;
  const requests: {requestId:string;startsAt:string}[]=[];
  fetcher.mockImplementation(async (url,options) => {
    if(!url.endsWith('/schedule')) return previous(url,options);
    requests.push(JSON.parse(String(options?.body)));
    return requests.length === 1
      ? Response.json({code:'HYBRID_SCHEDULING_SLOT_TAKEN',error:'El horario ya está ocupado.'},{status:409})
      : Response.json({session:{id:requests[1].requestId}});
  });
  fireEvent.click(await screen.findByRole('button',{name:/Aprobado/}));
  await screen.findAllByRole('button',{name:'Programar sesión'});
  const input=view.container.querySelector<HTMLInputElement>(LIVE_DATE_TIME_VALUE_SELECTOR)!;
  fireEvent.change(input,{target:{value:'2099-01-15T10:30'}});
  fireEvent.submit(input.form!);
  expect(await screen.findByRole('alert')).toHaveTextContent('El horario ya está ocupado');
  expect(input).toBeEnabled();
  fireEvent.change(input,{target:{value:'2099-01-22T10:30'}});
  fireEvent.submit(input.form!);
  await waitFor(()=>expect(input.value).toBe(''));
  expect(requests).toHaveLength(2);
  expect(requests[0].requestId).not.toBe(requests[1].requestId);
  expect(requests[0].startsAt).not.toBe(requests[1].startsAt);
});
