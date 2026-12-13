# Sesiones síncronas en Soflia Hub

Learning conserva administración, catálogo y permisos académicos. Soflia Hub de escritorio recibe la sesión y ejecuta Zoom en su navegador integrado.

La arquitectura y el contrato vigente se documentan en [Sesiones de Learning en Hub](learning-hub-synchronous-plan.md). Ese documento reemplaza la propuesta anterior de un aula integrada en Learning.

La ruta /{orgSlug}/live/{sessionId} es ahora una ficha administrativa. Las tarjetas del dashboard y agenda ofrecen Abrir Soflia Hub. Los endpoints de interacción del aula anterior responden 410 para clientes antiguos autorizados.

## Volver a impartir una sesión finalizada

Desde In Live → Historial → Ver detalles, el instructor actual del curso puede
elegir **Volver a impartir**, indicar una fecha futura y confirmar la creación.
Debe tener también permiso de gestión sobre la sesión original y acceso vigente
al curso activo de la misma organización. El estado de la sesión anterior sigue
siendo Finalizada; se crea otra aula con credenciales nuevas de Video SDK.

Se copia la preparación guardada en esa aula, con sus escenas, archivos,
quizzes, prácticas y notas privadas, sin regenerar contenido ni depender de una
plantilla posterior. Los archivos se copian bajo el ID nuevo, se verifican por
tamaño, formato y SHA-256, y se adjuntan con la creación en una transacción.
La procedencia queda en `live_session_repetitions`; las ediciones híbridas
conservan también su vínculo de publicación para la guía del curso.

El chat, asistencia, respuestas, entregas, salas, publicaciones de documentos,
consentimientos y grabaciones comienzan vacíos. Se conserva atómicamente la
configuración de acceso (curso, organización o selección) de la sesión original.
Las notificaciones e invitaciones se gestionan después
desde la nueva ficha. Un reintento usa el mismo ID y fecha y recupera el aula
confirmada incluso si ya pasó su horario.

Aplicar [la migración](../../supabase/migrations/20261213020000_repeat_live_session.sql)
en SOFIA/Academy después de las migraciones de Video SDK, estudio, acuse,
reutilización híbrida y audiencias, antes de publicar Academy. Es aditiva y reejecutable; no
requiere cambios de IPC o runtime de Hub. Para revertir la aplicación, conservar
el esquema y las aulas creadas. Las funciones y procedencia son privadas de
`service_role`, con revalidación bajo bloqueo de membresía, tenant, autoría,
estado y revisión del contenido. Las escrituras de la sesión histórica no se
reabren. [Validación y límites](../reports/repeat-live-session/verification.md).

## Apertura y autenticación (QA fase 5 · local, 2026-12-11)

Las tarjetas y la ficha usan `HubSessionLaunch`: un enlace nativo explícito con
organización e ID validados, sin credenciales ni apertura automática. La ayuda
desplegable, disponible en español, inglés y portugués, explica permitir la
apertura, usar la misma cuenta y recuperar el aula desde Sesiones de Hub según
el rol. No afirma que la aplicación haya abierto mediante temporizadores o
eventos de foco. Si falta acceso, guía a revisar cuenta y asignación.

El escritorio corregido deriva el enlace del origen Academy configurado desde
su navegador integrado; no requiere habilitar protocolos arbitrarios. Hub
mantiene la referencia durante el login y vuelve a consultar la autorización
académica. Academy no transfiere sus cookies a la aplicación. Se conserva
`hub_url` en la respuesta API para compatibilidad, aunque la UI construye el
enlace desde la sesión autorizada. Este cambio está verificado localmente;
requiere integrar/publicar Academy y distribuir una compilación actualizada
de Hub para comprobar el recorrido real. No hubo despliegue en esta fase.

En **In Live → Acceso de instructor**, propietarios y administradores pueden
habilitar a un miembro activo por el correo de su cuenta. Academy verifica la
membresía en la organización antes de guardar el permiso. Los cursos y las
sesiones tienen su propia asignación. Una confirmación repetida conserva la
vinculación de Zoom existente.

Se conserva la migración histórica y sus datos. La migración 20261010173000_live_hub_desktop.sql añade webinars y retira la publicación de mensajes/actividades antiguas. No se hacen borrados remotos como parte de este refactor.

## Administración de una sesión existente (QA fase 1)

En In Live, el administrador puede activar «Ver todas las sesiones de esta
organización», consultar Próximas o Historial y abrir la ficha. El instructor
del curso y el de cada sesión se muestran por separado. Reasignar un curso no
transfiere sus sesiones existentes. La ficha instructora denegada ofrece un
diagnóstico de asignación al autor del curso sin habilitar el aula ajena.

«Administrar esta sesión» permite al propietario/administrador con cuenta,
organización y membresía activas cambiar el instructor o reprogramar. Esta fase
admite únicamente sesiones `scheduled` de Video SDK sin actividad registrada ni
invitaciones/reservas de calendario, incluidas las de horario vencido. No admite
`live`, `ended`, `cancelled` ni recursos Zoom Meeting legados. El destino debe
tener membresía activa, cuenta no bloqueada y habilitación explícita en In Live.

La confirmación presenta antes/después. La reprogramación usa una zona IANA
explícita, rechaza horas locales ambiguas/inexistentes y guarda el instante UTC.
Se conserva ID, curso, duración, plantilla, preparación y credenciales de video.
La agenda de Hub consulta ese mismo instante al actualizarse; no hay otra copia
del horario ni una mutación en el escritorio.

Las invitaciones se cancelan con la cuenta instructora que las creó mediante
«Cancelar invitación de calendario», también mientras la sesión está programada.
La sesión conserva su estado. Una reserva pendiente sin ID remoto bloquea la
edición hasta resolver el envío; no debe borrarse manualmente para omitir el
control. Si la cuenta anterior ya no está disponible, hace falta recuperación
operativa autorizada; esta fase no transfiere credenciales de calendarios.

Contratos web (identidad derivada de la sesión autenticada):

- `GET /api/{orgSlug}/live/{sessionId}/assignment`: solo nombres de ambas
  asignaciones para quien tiene acceso o autoría del curso en esa organización.
- `GET /api/{orgSlug}/live/{sessionId}/administration?page=0`: administrador;
  versión, elegibilidad, instructores activos (50 por página) y últimos 20 cambios.
- `PATCH` en la misma ruta: `action=reassign`, `expected_revision`, `instructor_id`;
  o `action=reschedule`, `expected_revision`, `starts_at` ISO con offset y `time_zone`.
  Se rechazan campos adicionales. El RPC revalida permisos bajo bloqueo y escribe
  sesión/auditoría atómicamente. Una versión obsoleta devuelve 409 y exige recarga.

La auditoría conserva actor, organización, instante, revisión y valores
anteriores/posteriores sin credenciales. Si se elimina legítimamente una cuenta,
el actor se anonimiza por FK; el historial no desaparece.

Antes de desplegar el código deben aplicarse, con autorización operativa aparte,
[administración de sesiones](../../supabase/migrations/20261210120000_live_session_administration.sql)
y [nombres de asignación](../../supabase/migrations/20261210120100_live_catalog_assignment_names.sql),
en ese orden. Ambas son aditivas y reentrantes. El rollback de aplicación conserva
revisiones y auditoría; una edición errónea se corrige con otra operación elegible
y auditada, sin restaurar snapshots del aula.

Regresiones locales: `session-administration-*.test.*` bajo features/live y
contrato de agenda de Hub. La conexión audiovisual real no se acredita por emitir
un token sintético: «Sesión conectada» frente a «Horario en curso · sin iniciar»
sigue siendo el siguiente P0 y requiere una fase propia.

## Participantes por sesión

En **In Live → Ver detalles → Participantes de la sesión**, el instructor de la
sesión o un administrador de la organización puede elegir el acceso por
asignación de curso, para todos los miembros activos de la organización o para
una selección de personas y equipos. El administrador lo necesita en sesiones
programadas desde Architect, donde el curso suele no tener asignaciones y, con
el modo por curso, nadie podría entrar; el panel lo advierte. La búsqueda de
personas acepta nombre, usuario o correo y el selector conserva las selecciones
al cambiar de página. Un equipo se resuelve con la membresía vigente dentro de
su organización. El acceso a la sesión no crea una inscripción al curso.

El panel muestra **Quién tiene acceso**: la lista efectiva según el acceso
guardado (no el borrador), calculada con la misma regla que controla el ingreso
y sin el instructor, que entra como anfitrión.

La sesión de Academia determina al instructor que abre y conduce el aula. Los
roles administrativos mantienen sus acciones en la ficha de Academy. Si otro
administrador cumple la regla de audiencia, al abrir Hub entra con un token de
participante. El mismo criterio se aplica a agenda, ingreso directo, operaciones
del aula, grabaciones y destinatarios de nuevas invitaciones de esa sesión.

`GET /api/{orgSlug}/live/{sessionId}/audience?q=&page=0` devuelve la configuración
y un directorio paginado. `PUT` en la misma ruta guarda modo, identificadores
y revisión observada. La escritura exige instructor asignado o administrador
activo, revalida audiencia bajo bloqueo y rechaza sesiones cerradas o revisiones
obsoletas. `GET .../audience/members?q=&page=0` devuelve quién tiene acceso
(solo nombres; el correo sirve para buscar) y los totales por modo
(`course_total`, `organization_total`). El listado de personas, equipos y
accesos se mantiene privado.

La [migración de gestión administrativa](../../supabase/migrations/20261212210000_live_session_audience_admin.sql)
conserva firma y respuesta de lectura y guardado, por lo que se aplica antes del
código. Sin ella, los administradores reciben 403 y la lista de acceso falla.

La [migración de audiencia](../../supabase/migrations/20261212183649_live_session_audience.sql)
se aplica antes de desplegar Academy compatible. Antes de editar audiencias,
verificar que todas las instancias de la API usen la versión nueva. Conservar
la tabla y las reglas al revertir la aplicación y pausar cambios de audiencia
si hay servidores incompatibles. Para sesiones existentes sin configuración
se mantiene el acceso por curso. La prueba de producción requiere dos cuentas
autorizadas en la organización de la sesión. La revocación bloquea nuevas
operaciones y el siguiente refresco de Hub, con tarjetas de calendario ya
entregadas y credenciales del proveedor sujetas a su propio ciclo de vida.

## Reprogramar una sesión en una nueva fecha

En **Ver detalles → Reprogramar en una nueva fecha** se vuelve a dar una sesión
(programada, en vivo, finalizada o cancelada) en hasta 10 fechas. Cada fecha
crea una sesión **nueva** con su propia aula; la original se conserva como
historial y enlaza a sus reprogramaciones. "Reprogramar sesión" del panel de
administración es distinto: mueve la misma sesión y solo si no ha empezado.

Reabrir la sesión original no es posible a propósito: ya registró inicio y fin
en Zoom, asistencia y grabación, y mezclaría dos impartidas en un solo registro.

**Quién puede.** El autor del curso, o un administrador **en nombre del autor**.
En ese caso la sesión queda a cargo del autor: se programa con su identidad
(`liveActorContext`, que revalida que siga activo y habilitado) y las funciones
de la base de datos conservan su regla "solicitante = autor = instructor". Quién
la pidió queda en `live_session_reruns.requested_by`. Las invitaciones de
calendario solo las envía el propio instructor; al administrador no se le
ofrecen y el servidor las rechaza.

**Qué se conserva.** Curso, descripción, duración y formato; el título es
editable. En talleres híbridos se usa la plantilla de la revisión aprobada
vigente (título y duración de la plantilla, preparación de Architect). Si la
plantilla ya no está aprobada, el panel lo indica. Mensajes, grabaciones,
asistencia y materiales del estudio no se copian.

**Participantes.** Se eligen al programar: los mismos de la sesión (se
descartan usuarios inactivos o bloqueados y equipos eliminados), toda la
organización o los usuarios con el curso asignado. Se propone "toda la
organización" cuando nadie tiene el curso asignado, para no repetir una sesión
a la que nadie puede entrar. El acceso se fija antes de enviar la notificación,
cuyos destinatarios dependen de él.

`GET /api/{orgSlug}/live/{sessionId}/rerun` devuelve opciones, recuentos y
reprogramaciones anteriores. `POST` programa una fecha con `{request_id,
starts_at, title?, audience?, calendar?}`; `request_id` se conserva entre
reintentos y la idempotencia la dan `live_scheduling_requests` y la reserva
híbrida. Requiere la [migración de historial](../../supabase/migrations/20261213120000_live_session_reruns.sql);
sin ella la sesión se crea igual y el historial se registra en el log como error.

## Confirmación de inicio y cierre de Video SDK (QA fase 2)

Academy recibe `POST /api/internal/jobs/zoom-video`. El endpoint verifica el HMAC
del cuerpo exacto con `ZOOM_VIDEO_WEBHOOK_SECRET_TOKEN`, la ventana de cinco
minutos y la cuenta `ZOOM_VIDEO_ACCOUNT_ID`. Este secreto es exclusivo de la app
Video SDK; el webhook de Meeting/Webinar y su secreto siguen independientes.

Los eventos `session.started` y `session.ended` se vinculan por `session_key`
(ID del aula), `session_name` y cuenta contra `live_video_credentials`. El
`session_id` del proveedor identifica cada instancia y no reemplaza al ID del
aula. Emitir un token, pulsar conectar, declarar presencia o recibir un evento
local del iframe no marca `live`.

[La migración de ciclo de vida](../../supabase/migrations/20261210130000_live_video_lifecycle.sql)
registra las instancias de forma privada e idempotente, con la sesión bloqueada
mientras decide el estado. Un inicio auténtico permite `scheduled → live`; el fin
de la instancia vigente produce `ended`. Un fin de instancia anterior no cierra
una posterior activa. Un fin recibido antes de su inicio se conserva como marca
terminal; `ended` y `cancelled` nunca se reabren por un inicio tardío. No se toca
horario, plantilla, preparación ni configuración de video.

Video SDK emite fin al cerrar el anfitrión o salir todos los usuarios. Por ello,
la reconexión al mismo ID solo es posible mientras no exista un cierre confirmado;
no se cambia a scheduled ni se reabre automáticamente un aula finalizada. Una
desconexión local aislada no escribe un cierre en Academy.

Hub negocia `snapshot.session_status` con `X-Soflia-Studio-Lifecycle: 1` en la API
existente. Sin esa cabecera se conserva el contrato anterior. Main valida el estado
y las invalidaciones de `live_sessions` vuelven a leer la API autorizada; el
heartbeat ya existente mantiene la recuperación si Realtime no está disponible.
No se publica el registro privado de instancias ni se crea un canal IPC nuevo.

Hub muestra «Video conectado» y confirmación pendiente mientras Academy no
registra live. Tras recibirlo muestra «Sesión en vivo»; grabación y chat conservan
sus propios indicadores. Al recibir ended/cancelled libera la llamada y descarta
una autorización que llegue tarde. Los snapshots tardíos no revierten el estado
confirmado del mismo actor/aula. La ficha de Academy muestra «En vivo» y permite
«Finalizar sesión». Si un webhook confirma el cierre durante esa acción, la API
reconcilia el resultado idéntico sin un conflicto falso.

Preparación operativa futura, con autorización de despliegue aparte:

1. Aplicar las migraciones de las fases 1 y 2 antes del código de esta rama.
2. Configurar el secreto dedicado solo en el servidor y suscribir ambos eventos
   en la app Video SDK con la URL HTTPS del endpoint. Validar su reto firmado.
3. Verificar una nueva conexión y su cierre con cuentas QA y datos sintéticos.
   Una sesión abierta antes de suscribir el webhook necesita la entrega auténtica
   del evento o una nueva conexión autorizada; no se inventa su inicio con SQL.
4. Confirmar grabación, chat, aislamiento y estados desde ambas aplicaciones.

[Contrato oficial de eventos de Video SDK](https://developers.zoom.us/docs/api/video-sdk/events/).
La implementación y la migración solo se ejecutaron localmente con eventos
firmados sintéticos; no se modificaron secretos ni suscripciones reales.

## Programar un taller híbrido desde In Live

Al elegir el curso en «Programar sesión», Academy consulta
`GET /api/{orgSlug}/instructor/courses/{courseId}/scheduling`. La respuesta
autoriza actor, membresía activa, organización y curso en el servidor antes de
devolver modalidad y opciones. Un curso normal conserva el formulario estándar.
Un híbrido muestra sus plantillas de la revisión aprobada vigente y las sesiones
ya vinculadas. No devuelve preparación privada ni credenciales.

«Programar desde esta plantilla» abre `/{orgSlug}/instructor/hybrid` con el
parámetro `publication` y el ancla de plantilla. La misma plantilla admite
nuevas ediciones en fechas distintas. Una sesión ya vinculada ofrece acceso al
mismo ID a su instructor o administrador. Si pertenece a otra cuenta,
explica que se requiere revisión administrativa de la asignación. Un cambio de
horario usa la reprogramación de esa sesión y no crea otra reunión. También se
conservan vínculos de revisiones anteriores y sesiones vencidas o terminales.

La consulta identifica falta de aprobación/activación, módulo deshabilitado y
errores recuperables. Mientras no se confirme el diagnóstico, el formulario no
envía una programación general. El backend mantiene el rechazo de cursos híbridos
en esa ruta aunque el cliente esté desactualizado o sea manipulado.

La [migración de guía y reserva](../../supabase/migrations/20261210140000_hybrid_scheduling_guidance.sql)
añade `live_course_scheduling_guide`, `reserve_hybrid_template_schedule` y una
tabla privada `hybrid_template_scheduling_requests`. La reserva precede a la
copia de adjuntos y a Video SDK. Guarda requestId, actor, publicación y horario.
El reintento con la misma identidad devuelve su edición confirmada sin
reimportar la preparación. Otra solicitud puede programar una nueva edición;
un aula activa de esa plantilla a la misma hora produce un conflicto. El
programador concilia respuestas perdidas antes de compensar.

Tras recargar, la guía devuelve la reserva para consultar/reintentar con los
mismos datos y sin perder precisión del instante. Una reserva de otro actor o
revisión, con fecha vencida o resultado incierto necesita conciliación; no se
borra para obtener otra reunión. La lectura limita el historial a 50 sesiones
con orden estable y ofrece continuar al historial si hay más.

Ambos RPC son exclusivos de `service_role`, con `search_path` vacío y autoridad
verificada en SQL. RLS no permite lectura/escritura pública de reservas; el
servicio solo tiene lectura directa de la tabla. No se modifican sesiones,
credenciales, preparación o vínculos históricos durante la migración.

Operación futura con autorización separada: pausar la programación y drenar
solicitudes antiguas antes de aplicar la migración y publicar el código nuevo;
no mantener programadores antiguos que desconozcan las reservas. Activar después
de verificar que dos ediciones de una plantilla conservan sus propios IDs y preparación con cuentas QA. Para volver a una
versión anterior del servidor, mantener la programación deshabilitada hasta
conciliar reservas pendientes/inciertas; conservar tabla, vínculos y auditoría.
No se ejecutó ninguna de estas operaciones en producción en esta fase.

## Preparación automática y acuse (QA fase 6 · local)

El programador híbrido utiliza `buildHybridTemplateState` y conserva la creación
transaccional existente. La [migración de acuse](../../supabase/migrations/20261211120000_hybrid_preparation_receipt.sql)
comprueba al insertar el estudio que preparación, escenas, archivos, quizzes y
prácticas coinciden con el paquete aprobado y que los assets están adjuntos a ese
ID. Un fallo revierte sesión, credenciales y vínculo. La reserva se conserva y
su reintento sigue el protocolo existente; una respuesta perdida consulta el
vínculo y no reimporta ni crea otro recurso audiovisual.

El vínculo privado añade `prepared_at`, `source_revision` y `preparation_revision`
en la misma transacción. No hay backfill: los históricos conservan fecha desconocida.
La ficha autorizada y el snapshot para Hub pueden mostrar el acuse; no exponen
notas, documentos ni URLs privadas en la ficha ni a participantes. Hub negocia el
campo con `X-Soflia-Studio-Preparation-Receipt: 1`; clientes anteriores mantienen
su respuesta estricta. Una corrección en el aula con otra revisión se señala y
se conserva. Los errores de consulta no afirman una entrega ni provocan escritura.

Operación futura, solo bajo autorización: aplicar primero la migración aditiva
en SOFIA Learning y publicar después Academy/Hub. El trigger bloquea solo la
inserción inicial de un estudio híbrido; sin escaneo ni actualización de estados
históricos. DDL requiere un lock breve de tablas: ejecutar sin programación en
curso. Si se revierte la aplicación, conservar las columnas y el acuse; no borrar
sesiones ni importar otra vez. Para retirar la guarda tras diagnosticar una
incompatibilidad, pausar programación y retirar el trigger mediante migración
aprobada. La reversión conserva datos, pero retira la validación de integridad.
La migración se reejecutó en PGlite sintético, también con datos existentes, sin SQL remoto.

## Recuperación de lecturas y origen del título · QA local, 11 dic 2026

Talleres híbridos permite reintentar por separado la lista y la revisión después
de un fallo de carga. El botón solo revalida su lectura; no repite programación,
aprobación ni activación. No hay reintento automático nuevo de mutaciones. Las
lecturas de lista/detalle no reintentan automáticamente tras error; se conserva
la selección para una recuperación explícita. liveFetch transforma fallo de red
y respuesta JSON ilegible en mensajes comprensibles y mantiene errores de dominio.

La plantilla indica que su título procede de la revisión aprobada en Architect.
Al programar, Academy mantiene ese título para el aula de Academy/Hub. Solo una
plantilla histórica cuyo título excede 160 caracteres exige un título breve del
instructor. No se modifica el título histórico ni se infiere qué recibió al crearse.
Los reintentos conservan el requestId existente y su reserva.

## Continuación de entrega de fases QA 5–8

El usuario confirmó que aplicó 20261211120000_hybrid_preparation_receipt.sql en
SofLIA Learning el 11 dic 2026. Es confirmación del operador, sin verificación remota
independiente del agente. La entrega de código y el piloto siguen separados.

Entrega preparada para producción tras autorización expresa de commits/push/main
y despliegue de Academy. Integración local ab1812750 conserva main 5e4a42c2f
y su receptor Video SDK. Regresión ampliada: 396 pruebas/58 archivos antes del
merge; posterior: 45 pruebas/4 archivos de lifecycle, privacidad y preparación.
El piloto de cuentas QA y Hub instalado sigue pendiente.
