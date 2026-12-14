import {cleanup,render,screen} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {HubSessionLaunch} from '../HubSessionLaunch';
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(_key:string,values:{defaultValue:string;organization?:string;title?:string})=>values.defaultValue.replace('{{organization}}',values.organization??'').replace('{{title}}',values.title??'')})}));
afterEach(cleanup);
const id='00000000-0000-4000-8000-000000000031';
it('conserva la referencia exacta y ofrece recuperación sin afirmar que Hub abrió',()=>{
  render(<HubSessionLaunch orgSlug="acme" sessionId={id} title="Actividad sintética"/>);
  const link=screen.getByRole('link',{name:'Abrir Soflia Hub'});
  expect(link).toHaveAttribute('href',`soflia://learning-session?organization_slug=acme&session_id=${id}`);
  expect(link).not.toHaveAttribute('target');
  expect(screen.getByText('¿Hub no se abrió o solicita iniciar sesión?')).toBeInTheDocument();
  expect(screen.getByText(/Actividad sintética.*acme/)).toBeInTheDocument();
  expect(screen.queryByText(/Sesión conectada|Hub abierto/)).not.toBeInTheDocument();
});
it('no convierte un tenant o ID inválidos en un enlace arbitrario',()=>{
  const log=vi.spyOn(console,'error').mockImplementation(()=>{});
  try{expect(()=>render(<HubSessionLaunch orgSlug="otro/../../auth" sessionId={id} title="QA"/>)).toThrow();}
  finally{log.mockRestore();}
});
