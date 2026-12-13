import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import es from '../../../../public/locales/es/instructor.json';
import { SessionRerunPanel } from '../session-management';
import type { RerunOptions } from '../session-rerun.contract';

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
// Resuelve claves de es.json con plurales (_one/_other) e interpolación, como i18next.
vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: 'es' }, t: (key: string, options?: Record<string, unknown> | string) => {
  const values = typeof options === 'object' ? options : {};
  const find = (path: string) => path.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], es);
  const plural = typeof values.count === 'number' ? find(`${key}_${values.count === 1 ? 'one' : 'other'}`) : undefined;
  const value = plural ?? find(key) ?? key;
  return typeof value === 'string' ? value.replace(/\{\{(\w+)\}\}/g, (match, name: string) => values[name] === undefined ? match : String(values[name])) : value;
} }) }));

const endpoint = '/api/qa/live/51000000-0000-4000-8000-000000000081';
const created = '51000000-0000-4000-8000-000000000090';
const author: RerunOptions = {
  kind: 'standard', canRerun: true, reason: null, delegated: false, instructorName: 'Pedro QA', titleEditable: true,
  source: { title: 'Clase de repaso', duration_minutes: 75, session_type: 'webinar' },
  audience: null, totals: { course: 0, organization: 11 }, editions: [],
};

function mount(options: RerunOptions, onPost?: (body: Record<string, unknown>) => unknown) {
  const api = vi.fn(async (url: string, init?: RequestInit) => ({
    ok: true,
    json: async () => {
      if (String(url).endsWith('/instructor/calendar')) return { connected: [] };
      if (init?.method === 'POST') return onPost?.(JSON.parse(String(init.body))) ?? {};
      return options;
    },
  }));
  vi.stubGlobal('fetch', api);
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <SessionRerunPanel endpoint={endpoint} orgSlug="qa" sessionHref={id => `/qa/instructor/in-live/${id}`} />
  </SWRConfig>);
  return api;
}
const posts = (api: ReturnType<typeof mount>) => api.mock.calls.filter(([, init]) => init?.method === 'POST')
  .map(([url, init]) => ({ url, body: JSON.parse(String(init?.body)) }));
const scheduled = (body: Record<string, unknown>, id = created) => ({ session: { id, starts_at: body.starts_at }, audience: 'organization', dropped: 0 });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('reprogramar en una nueva fecha', () => {
  it('programa varias fechas y propone toda la organización si nadie tiene el curso asignado', async () => {
    let index = 0;
    const api = mount(author, body => scheduled(body, `${created.slice(0, -1)}${index++}`));
    expect(await screen.findByDisplayValue('Clase de repaso')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Toda la organización/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /Toda la organización/ }).closest('label')).toHaveTextContent('11 personas');
    fireEvent.change(screen.getByLabelText('Fecha y hora 1'), { target: { value: '2099-03-01T10:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Añadir otra fecha' }));
    fireEvent.change(screen.getByLabelText('Fecha y hora 2'), { target: { value: '2099-03-08T10:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Programar 2 fechas' }));

    await waitFor(() => expect(posts(api)).toHaveLength(2));
    const [first, second] = posts(api);
    expect(first.url).toBe(`${endpoint}/rerun`);
    expect(first.body).toEqual({ starts_at: new Date('2099-03-01T10:00').toISOString(), audience: 'organization', request_id: expect.any(String) });
    expect(second.body.starts_at).toBe(new Date('2099-03-08T10:00').toISOString());
    expect(first.body.request_id).not.toBe(second.body.request_id);
    expect(await screen.findAllByRole('link', { name: /2099|mar/i })).toHaveLength(2);
  });

  it('avisa si se elige el curso sin asignaciones y envía el título cambiado', async () => {
    const api = mount(author, body => scheduled(body));
    fireEvent.change(await screen.findByDisplayValue('Clase de repaso'), { target: { value: 'Repaso · grupo 2' } });
    fireEvent.click(screen.getByRole('radio', { name: /Usuarios con el curso asignado/ }));
    expect(screen.getByText(es.sessionAudience.courseEmpty)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Fecha y hora 1'), { target: { value: '2099-03-01T10:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Programar nueva fecha' }));
    await waitFor(() => expect(posts(api)).toHaveLength(1));
    expect(posts(api)[0].body).toMatchObject({ title: 'Repaso · grupo 2', audience: 'course' });
  });

  it('propone los mismos participantes cuando la sesión tenía acceso personalizado', async () => {
    mount({ ...author, audience: { mode: 'selected', users: 2, teams: 1 } });
    const copy = await screen.findByRole('radio', { name: /Los mismos participantes/ });
    expect(copy).toBeChecked();
    expect(copy.closest('label')).toHaveTextContent('2 usuarios y 1 equipos de esta sesión');
  });

  it('un administrador programa en nombre del autor sin invitaciones de calendario', async () => {
    mount({ ...author, delegated: true });
    expect(await screen.findByText(/La programas en nombre de Pedro QA, autor del curso/)).toBeInTheDocument();
    expect(screen.getByText(es.sessionRerun.deliveryDelegated)).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /Google Calendar/ })).not.toBeInTheDocument();
  });

  it('un taller híbrido conserva el título de su plantilla', async () => {
    const api = mount({ ...author, kind: 'hybrid', titleEditable: false, source: { title: 'Taller aprobado', duration_minutes: 90, session_type: 'meeting' } }, body => scheduled(body));
    expect(await screen.findByText('Taller aprobado')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('Taller aprobado')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Fecha y hora 1'), { target: { value: '2099-03-01T10:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Programar nueva fecha' }));
    await waitFor(() => expect(posts(api)).toHaveLength(1));
    expect(posts(api)[0].body).not.toHaveProperty('title');
  });

  it('conserva el request_id al reintentar una fecha fallida y rechaza fechas pasadas', async () => {
    let attempts = 0;
    const api = mount(author, body => {
      if (++attempts === 1) throw new Error('Fallo de red');
      return scheduled(body);
    });
    fireEvent.change(await screen.findByLabelText('Fecha y hora 1'), { target: { value: '2020-03-01T10:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Programar nueva fecha' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(es.sessionRerun.futureDates);
    expect(posts(api)).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Fecha y hora 1'), { target: { value: '2099-03-01T10:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Programar nueva fecha' }));
    await waitFor(() => expect(posts(api)).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Programar nueva fecha' })).toBeEnabled());
    expect(screen.getByRole('alert')).not.toHaveTextContent(es.sessionRerun.futureDates);
    fireEvent.click(screen.getByRole('button', { name: 'Programar nueva fecha' }));
    await waitFor(() => expect(posts(api)).toHaveLength(2));
    expect(posts(api)[1].body.request_id).toBe(posts(api)[0].body.request_id);
  });

  it('explica por qué no se puede y enlaza reprogramaciones anteriores', async () => {
    mount({ ...author, canRerun: false, reason: 'forbidden', editions: [{ id: created, starts_at: '2099-03-01T16:00:00Z', status: 'scheduled' }] });
    expect(await screen.findByText(es.sessionRerun.forbidden)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /2099|mar/i })).toHaveAttribute('href', `/qa/instructor/in-live/${created}`);
    expect(screen.queryByRole('button', { name: 'Programar nueva fecha' })).not.toBeInTheDocument();
    cleanup();
    mount({ ...author, kind: 'hybrid', canRerun: false, reason: 'template_unavailable' });
    expect(await screen.findByText(es.sessionRerun.templateUnavailable)).toBeInTheDocument();
  });
});
