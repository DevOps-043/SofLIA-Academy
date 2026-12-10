# Integración y despliegue del QA del taller

10 de diciembre de 2026. El usuario autorizó integrar y desplegar Academy y
Architect, incluidas sus migraciones; Hub se entrega en main sin instalador.

Academy combina main `0ad06d9a2` con QA `67ace5770`. Se conciliaron nueve archivos
conservando el contrato de capacidades, salas, tutor y títulos históricos de main,
y agregando confirmación de estado y reserva de plantilla del QA. La recuperación
de una reserva histórica permite reintroducir su título elegido antes del primer
envío, conservando requestId e instante exacto; el servidor rechaza otro payload.

## Verificación local de la integración

- Suite ampliada: 59 archivos, 424/424 pruebas aprobadas. La primera pasada
  detectó fixtures antiguas sin RPC/capacidad lifecycle y dos workers agotados;
  se corrigieron fixtures y se repitió con un worker, sin relajar aserciones.
- Tras el ajuste del título reservado: cuatro archivos, 40/40 aprobadas,
  incluida una regresión nueva de recuperación con segundos y fracciones.
- El CLI incremental de tipos devolvió 15 diagnósticos. Una comparación limpia
  con TypeScript y el mismo host, reemplazando las fuentes modificadas por las de
  origin/main para la base, devolvió los mismos diez diagnósticos por archivo,
  código y multiplicidad en ambos árboles. Ninguno pertenece al cambio.
  No se declara aprobada la comprobación global ni se cambió su configuración.
- `git diff --check` aprobado. La revisión propia conserva las guardas tenant,
  snapshots tardíos, reservas previas al proveedor y autorización en servidor.
- ESLint de 50 archivos TS/TSX comparados con origin/main: cero incidencias
  nuevas. Se conserva el workaround documentado del preset inválido del proyecto:
  mismas reglas y preset recomendado resuelto en configuración temporal, sin
  cambiar configuración del repositorio ni declarar lint global aprobado.

## Migraciones y recuperación

Se aplicaron en SOFIA Learning las versiones `20261210120000`, `20261210120100`,
`20261210130000` y `20261210140000`, antes de publicar código. Se usó una sola
transacción con lock_timeout de 5 s y statement_timeout de 60 s. Se comprobó
dentro de ella que el digest de todas las sesiones, excluyendo la columna nueva
admin_revision, permaneciera igual; el SQL no alteró preparación ni credenciales.
Las cuatro versiones y su SQL exacto constan en el registro de migraciones.

Verificación posterior: RLS activo en las tres tablas nuevas, anon sin permiso
de ejecutar la guía y service_role con permiso; cero programaciones pendientes
o inciertas en ese corte. No se crearon reuniones ni invitaciones reales.

Sitio objetivo: soflia-learning, https://soflia.ai, producción desde main.
Se conservó la configuración de Netlify existente. Revertir la aplicación no
debe borrar auditoría, instancias ni reservas: conciliar pendientes antes de
reactivar un programador antiguo. La comparación inicial de cero solicitudes
no acredita que se haya bloqueado tráfico concurrente durante todo el rollout.

## Configuración externa y límites

En los metadatos de configuración de producción de Netlify no aparece
`ZOOM_VIDEO_WEBHOOK_SECRET_TOKEN`. El endpoint nuevo devuelve 503 mientras
falte, y no se falsifica el estado live. Antes de cerrar el P0 audiovisual se
debe registrar en la app Video SDK la URL
`https://soflia.ai/api/internal/jobs/zoom-video`, sus eventos session.started y
session.ended, y guardar el secreto correspondiente en Functions sin exponerlo.
No se sustituyó por una clave de Meetings ni se generó un secreto inventado.

Netlify confirmó el deploy `6b1b0ae16819eacaf4f4e5b6` como ready y publicado con
el commit `efe778b69e1806aca4118217c8215f0172ed4471` a las 20:30:26 UTC
(14:30:26 CDMX). Los cambios posteriores de este informe son documentales.
`getSite` confirmó el mismo deploy como publicado en soflia.ai. El acceso anónimo
a `/api/auth/live/studio` devuelve 401 y el webhook sin configurar devuelve 503.
La portada y `/auth` devolvieron HTTP 200. La primera comprobación usó `/login`,
que devuelve 404 porque la entrada real del repositorio es `/auth`.

Pendiente: el piloto autenticado del aula, webhook auténtico, preparación y
privacidad. Publicar el código y aplicar SQL no
acredita esos casos. La matriz compartida conserva los pendientes de QA real.
