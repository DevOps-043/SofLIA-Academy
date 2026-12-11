import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PreparationDeliveryNotice } from '../PreparationDeliveryNotice';
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (_key: string, values: {defaultValue:string;[key:string]:unknown}) => values.defaultValue.replace(/{{(\w+)}}/g, (_match,key:string) => String(values[key])) }) }));
afterEach(cleanup);
const receipt = {status:'ready' as const,source_revision:1,preparation_revision:7,prepared_at:'2026-12-11T20:00:00.000Z'};
it('muestra revisiones y hora CDMX del acuse sin afirmar una apertura de Hub', () => {
  render(<PreparationDeliveryNotice delivery={receipt}/>);
  expect(screen.getByRole('status')).toHaveTextContent('Preparación automática disponible');
  expect(screen.getByText('Publicación 1 · preparación 7')).toBeInTheDocument();
  expect(screen.getByText(/Carga confirmada:.*14:00.*CDMX/)).toBeInTheDocument();
});
it.each(['missing','modified','unavailable'] as const)('distingue %s sin proponer crear otra sesión', status => {
  render(<PreparationDeliveryNotice delivery={{...receipt,status}}/>);
  expect(screen.getByRole(status==='modified'?'status':'alert')).toHaveTextContent(status==='missing'?'No se encontró':status==='modified'?'fue modificada':'No se pudo comprobar');
});
it('no inventa fecha histórica ni acuse si el cliente anterior no lo recibió', () => {
  const view=render(<PreparationDeliveryNotice delivery={{...receipt,prepared_at:null}}/>);
  expect(screen.getByText(/Sin acuse temporal registrado/)).toBeInTheDocument();
  view.rerender(<PreparationDeliveryNotice/>);
  expect(screen.queryByRole('region')).not.toBeInTheDocument();
});
it('permite consultar de nuevo un fallo sin activar una programación',()=>{
  const refresh=vi.fn();render(<PreparationDeliveryNotice delivery={{...receipt,status:'unavailable'}} refresh={refresh}/>);
  fireEvent.click(screen.getByRole('button',{name:'Actualizar preparación'}));expect(refresh).toHaveBeenCalledOnce();
});
