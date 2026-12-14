# Backend del estudio síncrono

Estado: implementación local, pendiente de despliegue. Actualizado: 2026-11-18.

La migración `supabase/migrations/20261012193000_live_studio_runtime.sql` depende del aula colaborativa. `POST /api/auth/live/studio` verifica bearer Hub, organización y acceso de curso. El contrato y reducer en `apps/web/src/features/live/live-studio*.ts` son la fuente para la copia generada en Hub.

El RPC service-role revalida acceso, bloquea la sesión, compara revisión y deduplica por actor/comando. La presencia fusiona exclusivamente al actor; renovar fecha no publica revisión. Realtime publica solo `live_studio_revisions` con SELECT RLS autorizado, nunca mensajes, entregas o respuestas. Clientes no leen/escriben las tablas de estado ni el ledger directamente.

Storage usa bucket privado `live-studio-assets` de hasta 25 MB por objeto, URLs de subida y lectura firmadas y comprobación de ruta, MIME y tamaño. Las escenas/materiales Engine deben estar previamente subidos a la sesión de destino. Importar manifiesto v1 valida curso y límites, sin ejecutar contenido. No hay publicador automático Engine en esta fase.

Configurar `ZOOM_MEETING_SDK_CLIENT_ID` y `ZOOM_MEETING_SDK_CLIENT_SECRET` de la cuenta maestra. Conservar OAuth S2S para programación. El host de la sesión requiere permiso para obtener ZAK. El rol de firma se deriva del servidor y se revalida contexto tras llamadas externas. Credenciales SDK y ZAK no se persisten en navegador ni se registran.

El job de retención limpia ledger/estado y reclama hasta 100 assets por ejecución. Storage API borra bytes antes de confirmar el ledger. Subidas huérfanas y material retirado tienen 24 horas de gracia; archivos de sesiones cerradas siguen la política de organización. El bloqueo de sesión impide publicar archivos ya reclamados y los fallos conservan reclamaciones para reintento. Verificar la programación del job en staging. Salas académicas, moderación del aula y escenas sincronizadas están separadas de salas de audio, expulsión audiovisual y fuente transmitida en Zoom. No se declara completada la integración de esas rutas.

Pruebas de migración PGlite cubren reejecución, CAS, deduplicación, acceso RLS, revocación y presencia concurrente. El frontend y operación completa se documentan en `docs/architecture/learning-live-workspace.md` y `docs/operations/live-studio-runtime.md` del repositorio SofLIA-HUB.

Rollback: retirar endpoint o volver al cliente anterior, preservando tablas y bucket. No se ejecutó SQL remoto, no se publicó y no se modificaron secretos.


## Reacciones y cadencia de mensajes

El cambio local de 24 de octubre añade `reaction` y `chat_interval` al contrato
académico. Reacciones: seis emojis permitidos, identidad derivada del servidor,
ventana visible de cinco segundos, cien eventos como máximo y un segundo entre
reacciones por usuario. No se insertan en mensajes. El acceso bloqueado y la
configuración de reacciones se verifican; el modo lectura solo afecta mensajes.
Eventos visibles únicamente en la sala actual.

El instructor establece 0–300 segundos de espera entre mensajes de participantes;
0 la desactiva. Es por usuario/sesión y sobrevive cambios de sala e historial.
El ledger separado de mensajes mantiene solo la participación propia en la
proyección; se poda a cinco minutos al procesar comandos. El instructor está
exento de espera de mensajes. Dominio valida primero y la RPC verifica de nuevo
contra estado persistido bajo bloqueo de sesión, antes de guardar hora de base
de datos. CAS/idempotencia y los permisos existentes se conservan. HTTP 429 no
se debe reintentar automáticamente.

Migración incremental: `supabase/migrations/20261024180000_live_studio_participation.sql`.
Reentrante, reemplaza live_studio_commit, sin nuevas tablas o permisos. Se probó
localmente en PGlite, incluida aplicación doble, roles, deduplicación, concurrencia
y payload con ledger manipulado. No se aplicó SQL remoto ni se publicó API.

Orden de rollout: migración en staging, API Learning, comprobar consumidores
anteriores, después Hub que negocia por cabecera `X-Soflia-Studio-Participation: 1`. Sin negociación, el servicio
proyecta exactamente los campos del snapshot anterior; nuevos comandos requieren
negociación. El contrato conserva la unión Meeting/Video ya consumida por Hub,
sin activar un proveedor adicional ni cambiar credenciales. Probar dos cuentas
reales antes de generalizar. Para rollback de funcionalidad, poner intervalo 0 y
revertir UI/API coordinadamente; conservar estado y función mientras exista Hub
nuevo. No hacer DROP. Restaurar función anterior solo después de retirar los
comandos nuevos; los datos no requieren borrado.


Validación local de este cambio: 21 archivos / 133 pruebas de live aprobados;
SQL de participación aplicado dos veces en PGlite con concurrencia, deduplicación,
roles y timestamp sellado por base de datos. Tipos estrictos del contrato y dominio
aprobados. El typecheck global mantiene errores de módulos/configuración ajenos
al cambio y ESLint no encuentra @typescript-eslint/recommended; no se modificó
su baseline. El reporte completo del consumidor está en Hub, cambio OpenSpec
redesign-participant-studio, reports/reactions-and-chat-interval.md. El ejemplo
loopback no acredita Realtime Supabase ni una reunión Zoom real.


Corrección de ingreso con API anterior: Hub ya no agrega participation_version al
JSON, porque el contrato anterior es estricto. La cabecera nueva se ignora en el
servidor anterior y se interpreta en el nuevo. La respuesta moderna confirma
snapshot.participation_version=1; sin confirmación Hub oculta comandos nuevos y
conserva aula/chat/medios anteriores. El parámetro JSON opcional queda aceptado
solo para consumidores intermedios. La cabecera no autoriza ninguna operación:
se siguen verificando bearer, organización, membresía y rol en el servidor.

## Preparación y participación coordinadas

La continuación del 3 de noviembre de 2026 añade reacciones y cadencia transaccionales, negociación de respuesta legacy y entrega firmada de preparación desde Engine. El contrato, autorización, límites y migración están en [preparación de sesiones](live-engine-preparation.md). La firma del servidor no sustituye membresía, permiso docente ni comprobación de curso en SofLIA Academy.

## Salas por actividad

La ampliación agrega `open_rooms`, `assign_room` y
`rename_room`, exclusivos de instructor. `room_activity` conserva el ID de práctica,
el modo y valor efectivos y la fecha de apertura. El cierre elimina asignaciones y
devuelve presencias al principal, conservando entregas y prácticas. La operación de
apertura excluye instructores, bloqueos y leases vencidos; la reasignación mantiene
un solo destino por participante. No se modifica una práctica vinculada mientras
sus salas sigan abiertas. No requiere nuevas tablas, políticas ni migraciones:
usa el commit administrativo, CAS y deduplicación existentes.

Hub negocia `X-Soflia-Studio-Rooms: 1`; solo entonces Learning anuncia
`rooms_version: 1`, conserva `room_activity` y los metadatos `collaboration`, y
proyecta los integrantes de los equipos asignados al actor. La proyección anterior
continúa retirando IDs ajenos y todos los campos nuevos. La negociación de salas
y la de participación son independientes. Las pruebas están en
[studio-rooms.test.ts](../../apps/web/src/features/live/__tests__/studio-rooms.test.ts)
y [la ruta HTTP](../../apps/web/src/features/live/__tests__/studio-participation-route.test.ts).

Publicar Learning antes de Hub. La recepción de la propuesta de Architect está
preparada; la autoría del productor todavía debe adoptar el campo opcional.
Un rollback a servidor strict anterior exige conservar el lector ampliado o retirar
antes los campos nuevos del estado persistido. El cambio se preparó en worktrees
`codex/develop-session-rooms` de ambos repositorios; no se desplegó ni se ejecutaron
operaciones contra sesiones reales.

## Tutor SofLIA

El cliente activa el tutor con `X-Soflia-Studio-Tutor: 1`. La respuesta privada
se entrega únicamente a quien consulta. Las respuestas públicas se vinculan
al mensaje original y aparecen solo para quienes pueden leer ese mensaje.
El servidor exige política y consentimiento de IA vigentes, y limita el
contexto del chat a la sala actual y a autores que dieron su consentimiento.

Para activar las respuestas públicas debe existir la migración
[del tutor](../../supabase/migrations/20261119190000_live_studio_tutor.sql).
Es aditiva y aplica después del aula y sus tablas de política y revisiones.
El chat sigue disponible si la tabla todavía no existe. Para revertir, dejar
de ofrecer el tutor y conservar los turnos guardados.

El instructor habilita a SofLIA en el chat grupal con `moderation.soflia`
(comando `moderation` con `soflia` opcional; si se omite se conserva el valor).
Sin el ajuste, solo el instructor puede mencionarla en público; el tutor
individual no depende de él. Se revalida tras la generación y no requiere
migración: la función SQL del turno solo la invoca el servidor. El campo solo
se proyecta a clientes que envían `X-Soflia-Studio-Tutor-Settings: 1`, porque
Hub anteriores validan `moderation` de forma estricta.

El tutor individual recibe además el curso de la sesión (título, descripción y
hasta 40 lecciones) y, si existe preparación, solo su orientación: objetivo,
duración y prácticas de cada bloque. Nunca recibe guion, notas del ponente,
criterios ni claves. Hub puede agregar a la consulta una descripción automática
de la transmisión tras `[Transmisión actual — descripción automática]`; el
servidor la separa y la trata como dato no confiable.

`POST /api/auth/live/notes` (contrato v2) da a Hub el libro de apuntes del curso
de la sesión reutilizando sus servicios: `context` (curso, lecciones y
`notebook_url`), `list` (filtros de lección, texto y etiqueta), `get` (HTML saneado
y estado del enriquecimiento), `create` (`content_html` o `text`), `update`,
`delete` y `assist` (asistente SofLIA del cuaderno: resumen, explicación,
preguntas de estudio o mejora de redacción). El curso siempre es el de la sesión
y la ruta exige bearer, membresía y asistencia ([contrato](../../apps/web/src/features/live/live-notes.contract.ts)).
Quien puede asistir (audiencia de curso, organización o seleccionada, o el
instructor) guarda apuntes aunque no esté inscrito: la nota queda sin
`enrollment_id` y nunca se crea una inscripción, que concedería el curso. El
cuerpo admite 128 KiB y `assist` usa el presupuesto de generación con IA.

## QA local de privacidad · 11 dic 2026

La proyección de participante limita quizzes al activo sin clave y conserva solo
respuestas/entregas propias. Notas, guía, preparación, hash y acuse son privados.
Los documentos publicados contienen solo participant_sections; el contrato
rechaza sus tipos exclusivos del instructor. Añadir archivos al material del
grupo los publica; los archivos staged no se incluyen.

Tras firmar assets se revalidan membresía, organización, rol y bloqueo; una
revisión de publicación cambiada produce 409. La ficha revalida tras consultar
el acuse. Rutas reales con Auth/Storage simulados y PostgreSQL PGlite cubren dos
tenants, publicación/retiro y revocación. Sin migración nueva ni despliegue.
Las URLs ya autorizadas duran hasta 15 minutos; no se revocan descargas previas.
El QA con perfiles y cuentas reales sigue pendiente.

## Alcance del P2 de reproducción · 11 dic 2026

El reproductor de lecciones de Academy es independiente del SDK audiovisual del
estudio. Su estado se reinicia al cambiar proveedor o identificador, y la
activación de un embebido pertenece a la fuente exacta. La prueba de navegador
reproduce un MP4 sintético de dos segundos con el componente nativo real y
simula las respuestas de YouTube/Vimeo. La ruta privada de medios tiene cobertura
de Auth/Storage simulados: actor desde sesión, denegación antes de firma,
redirección sin caché y URL de 300 segundos. No demuestra acceso a Storage real ni
reproducción de los cuatro videos del taller. No interviene en el webhook Zoom.

## Quizzes mixtos

El comando `quiz` admite el formato histórico y colecciones ordenadas de hasta 20 preguntas identificadas por UUID. Hub negocia `X-Soflia-Studio-Quiz: 1`. El servidor omite las colecciones y sus respuestas para clientes anteriores. En `answer_quiz`, la clave de unicidad es sesión, quiz, pregunta y usuario autenticado. El estado JSONB se escribe mediante `live_studio_commit` con el control de revisión habitual. Un quiz activo o con respuestas queda protegido contra reemplazos.

El informe de sesión utiliza la misma fuente privada y su retención. Agrupa por quiz y pregunta, excluye preguntas abiertas del cálculo de aciertos y aplica el umbral de anonimato antes de mostrar texto filtrado. Los comentarios abiertos no forman parte del contexto de análisis automático.
