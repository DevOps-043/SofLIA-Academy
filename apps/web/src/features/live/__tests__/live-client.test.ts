import { afterEach, expect, it, vi } from 'vitest';
import { liveFetch } from '../client';
afterEach(()=>vi.unstubAllGlobals());
it('explica un fallo de red sin mostrar Failed to fetch ni repetir el envío',async()=>{
 const fetcher=vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));vi.stubGlobal('fetch',fetcher);
 await expect(liveFetch('/api/qa/schedule',{requestId:'sintetico'})).rejects.toThrow('No se pudo conectar con Academy. Revisa tu conexión y vuelve a intentarlo.');
 expect(fetcher).toHaveBeenCalledOnce();
});
it('controla una respuesta ilegible sin publicar su HTML',async()=>{
 const fetcher=vi.fn().mockResolvedValue(new Response('<html>DETALLE_INTERNO</html>',{status:502}));vi.stubGlobal('fetch',fetcher);
 await expect(liveFetch('/api/qa/revision')).rejects.toThrow('Academy no pudo devolver una respuesta válida. Vuelve a intentarlo.');
 expect(fetcher).toHaveBeenCalledOnce();
});
it('conserva el mensaje de dominio y la forma de una solicitud de solo lectura',async()=>{
 const fetcher=vi.fn().mockResolvedValueOnce(Response.json({error:'Se requiere membresía activa'},{status:403})).mockResolvedValueOnce(Response.json({publications:[]}));vi.stubGlobal('fetch',fetcher);
 await expect(liveFetch('/api/qa/lista')).rejects.toThrow('Se requiere membresía activa');
 expect(await liveFetch('/api/qa/lista')).toEqual({publications:[]});
 expect(fetcher).toHaveBeenLastCalledWith('/api/qa/lista',{cache:'no-store'});
});
