import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RepeatSessionForm } from '../RepeatSessionForm';
import { setLiveDateTime } from './live-date-time.fixture';

afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const endpoint='/api/qa/live/51000000-0000-4000-8000-000000000009';
const target='51000000-0000-4000-8000-000000000090';
function show() { render(<RepeatSessionForm endpoint={endpoint} orgSlug="qa" title="Aula original"/>); }
function confirm() {
  fireEvent.click(screen.getByRole('button',{name:'Volver a impartir'}));
  setLiveDateTime(screen.getByLabelText(/Nueva fecha y hora/),'2099-12-10T08:43');
  fireEvent.click(screen.getByRole('button',{name:'Continuar'}));
}
it('exige fecha y confirmación; crea otra aula y muestra su enlace',async()=>{
  const fetcher=vi.fn(async()=>Response.json({session:{id:target}}));vi.stubGlobal('fetch',fetcher);
  show();confirm();expect(fetcher).not.toHaveBeenCalled();
  expect(screen.getByRole('group',{name:'Confirmar nueva impartición'})).toHaveTextContent('La sesión anterior conservará su historial');
  fireEvent.click(screen.getByRole('button',{name:'Confirmar nueva impartición'}));
  expect(await screen.findByRole('link',{name:'Ver nueva impartición'})).toHaveAttribute('href',`/qa/instructor/in-live/${target}`);
  expect(fetcher).toHaveBeenCalledOnce();
  const [url,init]=fetcher.mock.calls[0] as unknown as [string,RequestInit];
  expect(url).toBe(endpoint+'/repeat');expect(init.method).toBe('POST');
  expect(JSON.parse(String(init.body))).toEqual({request_id:expect.any(String),starts_at:new Date('2099-12-10T08:43').toISOString(),confirm:true});
});
it('reintenta la misma solicitud tras respuesta perdida y evita doble envío',async()=>{
  const fetcher=vi.fn().mockRejectedValueOnce(new Error('red')).mockResolvedValue(Response.json({session:{id:target}}));vi.stubGlobal('fetch',fetcher);
  show();confirm();const button=screen.getByRole('button',{name:'Confirmar nueva impartición'});
  fireEvent.click(button);fireEvent.click(button);
  expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo conectar');
  expect(fetcher).toHaveBeenCalledOnce();expect(screen.queryByRole('button',{name:'Cambiar fecha'})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Consultar o reintentar la misma solicitud'}));
  await screen.findByRole('link',{name:'Ver nueva impartición'});
  expect(fetcher.mock.calls[0][1].body).toBe(fetcher.mock.calls[1][1].body);
});
it('permite cancelar antes de crear y rechaza fechas pasadas',async()=>{
  const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);show();
  fireEvent.click(screen.getByRole('button',{name:'Volver a impartir'}));
  setLiveDateTime(screen.getByLabelText(/Nueva fecha y hora/),'2000-01-01T08:00');
  fireEvent.click(screen.getByRole('button',{name:'Continuar'}));
  expect(await screen.findByRole('alert')).toHaveTextContent('futura');
  fireEvent.click(screen.getByRole('button',{name:'Cancelar'}));
  await waitFor(()=>expect(screen.getByRole('button',{name:'Volver a impartir'})).toBeInTheDocument());expect(fetcher).not.toHaveBeenCalled();
});
