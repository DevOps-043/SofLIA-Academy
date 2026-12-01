import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HybridPublicationWorkspace } from '../HybridPublicationWorkspace';
import fixture from '@/lib/course-import/contracts/fixtures/hybrid-package-v2.json';

const base = '/api/pulsehub/business/hybrid-publications';
const endpoint = `${base}/${fixture.source.publication_id}`;

function renderReview(role: 'reviewer' | 'instructor') {
  const status = role === 'reviewer' ? 'RECEIVED' : 'APPROVED';
  const fetcher = vi.fn(async (url: string, options: RequestInit = {}) => {
    if (options.method === 'POST') return Response.json({ success: true });
    if (url === base) return Response.json({
      publications: [{ publication_id: fixture.source.publication_id, title: fixture.course.title, revision: fixture.source.revision, status }],
    });
    return Response.json({
      publication: fixture, status, sessions: [], canReview: role === 'reviewer',
      canSchedule: role === 'instructor', canActivate: false,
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
  it('muestra el recorrido y exige confirmar antes de aprobar la revisión seleccionada', async () => {
    const { fetcher } = renderReview('reviewer');
    fireEvent.click(await screen.findByRole('button', { name: /Recibido/ }));
    expect(await screen.findByRole('heading', { name: 'Recorrido' })).toBeInTheDocument();
    expect(screen.getAllByText('Ver preparación y documentos').length).toBeGreaterThan(0);
    const academy = within(screen.getByRole('region', { name: 'Contenido de Academy' }));
    expect(academy.getByText('Organización del trabajo')).toBeInTheDocument();
    expect(academy.getByText('2 lecciones')).toBeInTheDocument();
    expect(academy.getByText('Estudio individual')).toBeInTheDocument();
    expect(academy.queryByText('Práctica en vivo')).not.toBeInTheDocument();
    const decision = within(screen.getByRole('complementary', { name: 'Decisión de la revisión' }));
    fireEvent.click(decision.getByRole('button', { name: 'Aprobar' }));
    expect(fetcher.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
    fireEvent.click(decision.getByRole('button', { name: 'Confirmar aprobación' }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledWith(`${endpoint}/decision`, expect.objectContaining({
      method: 'POST', body: JSON.stringify({ decision: 'APPROVED' }),
    })));
  });

  it('requiere una fecha del instructor y conserva la reserva de programación', async () => {
    const { fetcher, view } = renderReview('instructor');
    fireEvent.click(await screen.findByRole('button', { name: /Aprobado/ }));
    await screen.findAllByRole('button', { name: 'Programar sesión' });
    expect(screen.queryByRole('button', { name: 'Aprobar' })).toBeNull();
    const input = view.container.querySelector<HTMLInputElement>('input[type="datetime-local"]')!;
    expect(input.value).toBe('');
    const startsAt = '2099-01-15T10:30';
    fireEvent.change(input, { target: { value: startsAt } });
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
});
