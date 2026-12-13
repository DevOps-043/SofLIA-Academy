import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import es from '../../../../public/locales/es/instructor.json';
import { SessionRerunPanel } from '../session-management';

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
const standard = {
  kind: 'standard', canRerun: true,
  source: { title: 'Clase de repaso', description: 'Repaso guiado', duration_minutes: 75, session_type: 'webinar' },
  audience: { mode: 'selected', users: 2, teams: 1 },
};

function mount(options: unknown, onPost?: (body: Record<string, unknown>) => unknown) {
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

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('programar nueva edición', () => {
  it('programa varias fechas con la configuración de la sesión y enlaza cada edición', async () => {
    let index = 0;
    const api = mount(standard, body => ({ session: { id: `${created.slice(0, -1)}${index++}`, starts_at: body.starts_at }, audience: 'copied', dropped: index === 1 ? 1 : 0 }));
    expect(await screen.findByDisplayValue('Clase de repaso')).toBeInTheDocument();
    expect(screen.getByText('Webinar')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Fecha y hora 1'), { target: { value: '2099-03-01T10:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Añadir otra fecha' }));
    fireEvent.change(screen.getByLabelText('Fecha y hora 2'), { target: { value: '2099-03-08T10:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Programar 2 ediciones' }));

    await waitFor(() => expect(posts(api)).toHaveLength(2));
    const [first, second] = posts(api);
    expect(first.url).toBe(`${endpoint}/rerun`);
    expect(first.body).toEqual({ starts_at: new Date('2099-03-01T10:00').toISOString(), copy_audience: true, request_id: expect.any(String) });
    expect(second.body.starts_at).toBe(new Date('2099-03-08T10:00').toISOString());
    expect(first.body.request_id).not.toBe(second.body.request_id);
    expect(await screen.findAllByRole('link', { name: /2099|mar/i })).toHaveLength(2);
    expect(screen.getByText('1 participante ya no está disponible y no se copió.')).toBeInTheDocument();
  });

  it('envía el título cambiado y respeta la opción de no copiar participantes', async () => {
    const api = mount(standard, body => ({ session: { id: created, starts_at: body.starts_at }, audience: 'default', dropped: 0 }));
    fireEvent.change(await screen.findByDisplayValue('Clase de repaso'), { target: { value: 'Repaso · grupo 2' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Copiar los participantes de esta sesión' }));
    expect(screen.getByText(es.sessionRerun.courseAudience)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Fecha y hora 1'), { target: { value: '2099-03-01T10:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Programar nueva edición' }));
    await waitFor(() => expect(posts(api)).toHaveLength(1));
    expect(posts(api)[0].body).toMatchObject({ title: 'Repaso · grupo 2', copy_audience: false });
  });

  it('conserva el request_id al reintentar una fecha fallida', async () => {
    let attempts = 0;
    const api = mount(standard, body => {
      attempts++;
      if (attempts === 1) throw new Error('Fallo de red');
      return { session: { id: created, starts_at: body.starts_at }, audience: 'copied', dropped: 0 };
    });
    fireEvent.change(await screen.findByLabelText('Fecha y hora 1'), { target: { value: '2099-03-01T10:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Programar nueva edición' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Programar nueva edición' }));
    await waitFor(() => expect(posts(api)).toHaveLength(2));
    expect(posts(api)[1].body.request_id).toBe(posts(api)[0].body.request_id);
  });

  it('rechaza fechas pasadas sin llamar al servidor', async () => {
    const api = mount(standard);
    fireEvent.change(await screen.findByLabelText('Fecha y hora 1'), { target: { value: '2020-03-01T10:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Programar nueva edición' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(es.sessionRerun.futureDates);
    expect(posts(api)).toHaveLength(0);
  });

  it('lleva los talleres híbridos a su plantilla y explica cuando solo el autor puede programar', async () => {
    mount({ kind: 'hybrid', href: '/qa/instructor/hybrid?publication=p#template-t' });
    expect(await screen.findByRole('link', { name: /Programar desde la plantilla/ })).toHaveAttribute('href', '/qa/instructor/hybrid?publication=p#template-t');
    cleanup();
    mount({ ...standard, canRerun: false });
    expect(await screen.findByText(es.sessionRerun.authorOnly)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Programar nueva edición' })).not.toBeInTheDocument();
  });
});
