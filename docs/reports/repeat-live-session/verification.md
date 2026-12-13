# Volver a impartir · evidencia local

Fecha: 12 dic 2026. Rama `codex/repeat-live-session`, base `9e77348c3`.
Implementación aislada en un worktree de Academy; no se modificaron los cambios
existentes del checkout principal. No hay commits, push, despliegue, migración
remota ni creación de aulas reales.

## Comportamiento

La ficha de una sesión finalizada ofrece «Volver a impartir» al instructor
actual del curso que también puede gestionarla. Una fecha futura y confirmación
crean otra sesión con archivos independientes y la preparación que quedó
guardada en el aula original. La nueva sesión conserva procedencia, sin
copiar datos de participantes, publicaciones de documentos ni grabaciones.

La fuente, sus permisos y la revisión se revalidan bajo bloqueo al finalizar.
La creación de sesión, credenciales, estado, adjuntos y procedencia es atómica.
La copia externa usa la reserva, conciliación y compensación del programador
existente. Un reintento de una operación confirmada recupera su sesión, también
después del horario; no copia ni llama de nuevo al proveedor.

## Verificación ejecutada

- Regresión completa: `vitest run src/features/live/__tests__
  src/lib/course-import/__tests__/hybrid-publication-decision.test.ts
  --maxWorkers=1`: **417 pruebas aprobadas, 59 archivos**, 206,51 s.
- Regresión focalizada de SQL, servidor y UI: 35 pruebas en 6 archivos aprobadas.
- Regresión de SQL/HTTP de administración, ciclo de vida y privacidad: 55 pruebas
  en 4 archivos aprobadas. Incluye las regresiones SQL nuevas con esquema real
  de las migraciones existentes y PostgreSQL embebido.
- Tras añadir recuperación posterior al horario: 14 pruebas en 3 archivos
  aprobadas (servicio, formulario y programador Video SDK).
- `node --max-old-space-size=6144 node_modules/typescript/bin/tsc --noEmit -p
  apps/web/repeat-session-typecheck.json`: comprobación focalizada de archivos
  modificados y dependencias, con declaraciones estándar de Next, aprobada sin
  diagnósticos. Configuración temporal de verificación, retirada antes de entrega.
- ESLint sobre los 14 archivos TypeScript modificados/nuevos: aprobado sin salida.
- `git diff --check` y `node scripts/check-merge-conflicts.cjs`: aprobados.
- Chromium local con componente y CSS reales y API sintética: apertura,
  fecha, confirmación y enlace de éxito a 1280 y 390 px, sin errores de página
  ni desbordamiento horizontal. Capturas inspeccionadas:
  [escritorio](desktop.png), [móvil](mobile.png). Solo se sustituyó Next Link por
  un enlace HTML para servir el componente fuera de Next; no acredita login real.

Los conteos anteriores corresponden a ejecuciones que se solapan; no se suman.
La primera ejecución de Vitest dentro del sandbox falló al renombrar temporales
de Vite, antes de ejecutar pruebas; el mismo comando pasó fuera del sandbox.
El chequeo amplio de tipos de features agotó inicialmente 2 GB de heap. Con
6 GB terminó con diagnósticos fuera del cambio, incluidas declaraciones de CSS
ausentes al faltar `next-env.d.ts` en el checkout nuevo y dependencias locales.
Se prepararon las declaraciones estándar de Next para el chequeo focalizado.
No se presenta el chequeo global como aprobado ni se debilitaron validaciones.

## Revisión de casos adversos

Se comprobaron alumno, otro tenant, otro instructor, administrador sin autoría,
membresía retirada, instructor revocado, usuario bloqueado, curso inactivo o
reasignado, estados no finalizados, revisión cambiada, archivos ajenos, archivo
en purga, falta de confirmación, doble clic, respuesta perdida y archivo del
mismo tamaño con contenido distinto. El fallo de adjuntar revierte también
sesión y credenciales y mantiene la solicitud pendiente. `authenticated` no
tiene acceso a la procedencia ni a las nuevas funciones. SQL reejecutado dos
veces sobre la base sintética.

## Operación y límites

Aplicar `20261213010000_repeat_live_session.sql` en SOFIA/Academy antes de
publicar el código. La migración conserva los datos históricos y no requiere
cambios en Hub. Revertir la aplicación conservando esquema, aulas y procedencia;
no eliminar las nuevas sesiones como rollback.

Pendientes: aplicación y prueba real autorizadas con Zoom/Storage/Hub. La
contención entre conexiones PostgreSQL reales y el tiempo de copia con el
volumen máximo de archivos no están acreditados por PGlite y dobles de proveedor.
Se mantienen los límites del estudio de 25 MB por archivo. El formulario retiene
la clave de reintento mientras permanece montado; tras recargar, comprobar el
historial antes de iniciar otra solicitud. No se ejecutó build ni se afirma
que una compuerta global de Academy o Hub esté aprobada.
