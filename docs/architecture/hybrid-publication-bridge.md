# Recepción de talleres híbridos

Estado: recepción privada v2 disponible. Aprobación transaccional implementada
para validación local. La emisión, el acceso de alumnos y la programación
dependen de la activación posterior.

Traspaso detallado al siguiente chat: en el repositorio courseforge,
`openspec/changes/implement-hybrid-publication-bridge/reports/continuation.md`.
Incluye ramas, cambios sin commit, archivos previos que preservar, pruebas y la
siguiente unidad de implementación. Consultarlo antes de mover o restaurar archivos.

La fuente del contrato portable vive en courseforge, dominio publication/contracts.
La copia en `apps/web/src/lib/course-import/contracts/hybrid-publication-route.ts`
y la fixture se sincronizan con `scripts/sync-hybrid-publication-contract.mjs`
del emisor. Se prueba contra Zod 3 en Academy y Zod 4 en Architect; no se añaden
dependencias ni imports de archivos fuera del repositorio.

Recepción, aprobación, preview y mutaciones legacy rechazan versiones desconocidas
y metadatos híbridos que no pueden conservar. Un v2 con recorrido válido tampoco
entra al importador posicional: requiere la futura aprobación atómica. Estos
rechazos ocurren antes de modificar cursos, módulos, lecciones o confirmaciones.
El cron puede marcar el inbox como error, sin copiar contenido a staging.

La [migración de almacenamiento](../../supabase/migrations/20261126120000_hybrid_publication_storage.sql)
agrega el vínculo de organizaciones, artefactos, revisiones y decisiones
privadas en SofLIA. No requiere backfill. Los snapshots conservan preparaciones
con notas, respuestas y archivos referenciados que quedan reservados al servidor.
El [endpoint interno](../../apps/web/src/app/api/internal/jobs/hybrid-publication/route.ts)
acepta solicitudes firmadas de Architect. Usa los encabezados
`X-Soflia-Timestamp` y `X-Soflia-Signature`. El timestamp es Unix en
milisegundos con tolerancia de cinco minutos. La firma es `v2=<hex>` con
HMAC-SHA256 y la clave existente `COURSEFORGE_API_KEY`, sobre el prefijo
`hybrid-publication:v2:<timestamp>:` seguido por los bytes originales del JSON.
El actor firmado se comprueba contra la membresía de Academy dentro de cada RPC.

El intercambio HTTP incluye la consulta firmada de capacidad y las operaciones
de custodia y recepción:

| Operación | Entrada además de `type` | Resultado |
| --- | --- | --- |
| `capabilities` | `actor_id`, `organization_id` de Courseforge, `organization_slug`, `instructor_email` | `version: '2.0'` e `instructor_id` cuando la aprobación y los permisos están disponibles |
| `reserve_asset` | `actor_id`, `source`, `asset` | `RESERVED` y URL de carga acotada, o `VERIFIED` ante reintento ya confirmado |
| `confirm_asset` | Los mismos campos de la reserva | `VERIFIED` tras comprobar bytes, SHA-256, formato real y antimalware para PDF/Office |
| `receive` | `actor_id`, `publication` | `publication_id`, `revision` y estado de la recepción inmutable |
| `status` | `actor_id`, `source` | Estado actual del mismo UUID y revisión, sin repetir la recepción |

La [migración de archivos](../../supabase/migrations/20261126120500_hybrid_publication_assets.sql)
reserva cupo por publicación y restringe el bucket privado a archivos PDF, Office,
imágenes PNG/JPEG/WebP/GIF y video MP4/WebM. La URL firmada solo permite la carga
en cuarentena. Academy verifica los bytes y registra la custodia de una copia
privada sin sobrescritura. El
[RPC de recepción](../../supabase/migrations/20261126121000_receive_hybrid_publication.sql)
devuelve 409 si falta una custodia coincidente. `RECEIVED` confirma recepción
privada. El inbox legacy y la publicación de cursos son flujos separados.

Los reintentos idénticos recuperan la reserva o confirmación vigente. Si la
cuarentena contiene bytes distintos, el receptor devuelve 422. El envío puede
usar un nuevo ID de publicación para ese intento mientras la revisión todavía
no se haya recibido. Si el escaneo antimalware para documentos está indisponible,
se devuelve 503 y se puede reintentar la confirmación cuando se restablezca.

Antes de aplicar, el [preflight](../../supabase/scripts/hybrid-publication-preflight.sql)
reconcilia el esquema real, las restricciones de orden y las referencias
académicas. Las tres migraciones se ejecutan en orden numérico. El vínculo de
organizaciones se provisiona solo después de verificar ambos IDs y su ciclo de
vida. Sus claves foráneas impiden eliminar organizaciones o cursos vinculados
dejando revisiones huérfanas. Los IDs de auditoría del actor se desvinculan si se
elimina su cuenta. En un rollback de aplicación, se retira el llamador y se
conservan revisiones y decisiones.

El alcance tenant del catálogo empresarial y las asignaciones también cubre las
rutas con cliente privilegiado. El registro privado se puede probar de forma
independiente. El cron, la aprobación legacy y el
UPSERT directo rechazan destinos protegidos por v2. Antes de activar se
requiere probar el bucket y los enlaces firmados contra un Storage autorizado,
confirmar los límites HTTP del hosting y conciliar las cuarentenas por estado
y caducidad. El piloto acredita el acceso real a los archivos y al aula.

La [migración de ámbito del curso](../../supabase/migrations/20261127120000_hybrid_course_tenant_scope.sql)
debe aplicarse antes de desplegar los lectores que usan
`courses.hybrid_organization_id`. Los cursos anteriores conservan ámbito global
mediante `NULL`. La futura aprobación debe crear el curso con su organización y
vincularlo al artefacto dentro de la misma transacción. La clave foránea compuesta
impide vincular un curso global o de otra organización. Un vínculo previo sin
ámbito hace fallar la migración y requiere reconciliación explícita. RLS y el catálogo de Hub
verifican el ámbito. Las asignaciones, inscripciones, adquisiciones y sesiones
tienen guardas de escritura también para el cliente privilegiado. Mientras haya
cursos híbridos vinculados, una reversión debe conservar la columna, las
funciones y los filtros de los lectores desplegados.

La [migración de aprobación](../../supabase/migrations/20261128120000_approve_hybrid_publication.sql)
requiere las cuatro migraciones anteriores. El [endpoint de decisión](../../apps/web/src/app/api/%5BorgSlug%5D/business/hybrid-publications/%5BpublicationId%5D/decision/route.ts)
recibe `POST` JSON con `decision: APPROVED | REJECTED`. La sesión aporta la
identidad del revisor. Se exige membresía activa de administrador o propietario
en la misma organización en HTTP y dentro de la transacción. El rechazo es
terminal y no crea curso. La aprobación revalida al instructor, toma el mismo
bloqueo que la recepción y rechaza revisiones obsoletas o colisiones de slug.
Un reintento con la misma decisión recupera el resultado registrado.

Si la decisión devuelve 503 y PostgreSQL registra el error 42883 en
`trigger_update_lesson_time_on_lesson_change()`, revisar la definición de ese
trigger y la existencia de `public.update_lesson_time_estimate(uuid)` en Learning.
La [migración correctiva](../../supabase/migrations/20261202220014_qualify_lesson_time_estimate_trigger.sql)
califica las referencias de siete funciones de estimación y duración de
lecciones, actividades y materiales. Así funcionan con el `search_path` vacío
de la aprobación y conservan sus permisos, atributos y cálculos.

Antes de aplicar la migración, guardar las definiciones de las funciones
obtenidas con `pg_get_functiondef` como respaldo operativo privado. Si se
requiere revertir el cambio, restaurar las definiciones tras comprobar que
corresponden a la versión anterior a la corrección. Después de aplicarla,
verificar las definiciones y reintentar la decisión desde Academy.

El 2 de diciembre de 2026 se aplicó y verificó la versión `20261202220014` en
Learning. Pasaron 20 pruebas de regresión y cuatro ensayos de aprobación,
revisión, activación y programación en PGlite con las definiciones observadas
en producción y datos sintéticos. La proyección de roles en Hub para el taller
real se verifica después de que Academy programe la sesión.

Los IDs activos se conservan durante cambios de orden o de módulo. Las filas
retiradas siguen asociadas al progreso y a las respuestas anteriores. El
recorrido y las plantillas aprobadas permanecen en el snapshot privado de la
revisión. Aprobar crea un curso reservado e inactivo, con módulos y lecciones
sin publicar. Mientras esté reservado, los triggers también impiden
programar sesiones, asignar, adquirir e inscribir. La activación requiere
habilitar las lecturas de contenido vigente y las URLs privadas autorizadas.
Para revertir el llamador, conservar las filas,
referencias y decisiones, y retirar el acceso al endpoint.

Pruebas locales: `npm run test -w apps/web -- --maxWorkers=1 --pool=threads`
con los archivos `hybrid-publication-route.test.ts`, `hybrid-compatibility.test.ts`
y `hybrid-approval-guard.test.ts`. `hybrid-publication-storage.test.ts` ejecuta
las migraciones en PostgreSQL local con PGlite. Comprueba reintentos, revisiones
obsoletas, aislamiento de roles y rollback de una recepción en conflicto.
`hybrid-publication-decision.test.ts` ejecuta la nueva migración en PGlite y
verifica aprobación, rechazo, rollback y conservación de identidad, avance y
respuestas bajo índices de orden únicos inmediatos.

La [migración de capacidad](../../supabase/migrations/20261128121000_hybrid_publication_capabilities.sql)
debe aplicarse después de la de aprobación. La capacidad se anuncia con la
bandera de Academy habilitada y las funciones de estado, revisión,
programación, activación y medios instaladas. El servidor resuelve el correo en
la organización vinculada y devuelve solo el UUID del instructor habilitado.
La consulta no crea publicaciones ni escribe en Storage.

La [verificación de disponibilidad](../../supabase/migrations/20261128130000_verify_hybrid_publication_readiness.sql)
extiende esa consulta. Comprueba las funciones del receptor y su custodia,
los permisos efectivos y los límites de los dos buckets privados. Ante un
esquema parcial o permisos de ejecución de navegador, el anuncio devuelve
`HYBRID_PUBLICATION_UNAVAILABLE`. Validar el catálogo con
[`hybrid-publication-preflight.sql`](../../supabase/scripts/hybrid-publication-preflight.sql)
antes de habilitar el emisor.

La [migración de videos grandes](../../supabase/migrations/20261128150000_hybrid_publication_large_videos.sql)
amplía a 256 MiB el límite de los videos asíncronos y a 1 GiB la cuota por
publicación. El bucket sigue siendo privado. Los adjuntos y el aula conservan
25 MiB por archivo. Courseforge carga el original por partes firmadas en Storage.
Academy verifica el contenido en flujo, copia desde cuarentena y solo después
registra la custodia. Antes de habilitar el envío, comprobar el límite global
de Storage y una transferencia real en el entorno autorizado.

El [RPC de estado](../../supabase/migrations/20261128122000_read_hybrid_publication_status.sql)
se instala después del receptor y aprobación. Autoriza el tenant y el revisor
antes de consultar el UUID, artefacto y revisión exactos. Devuelve 404 con
`HYBRID_PUBLICATION_NOT_FOUND` si la recepción aún no existe.

La [programación](../../supabase/migrations/20261128124000_hybrid_review_and_schedule.sql)
reutiliza Video SDK. El instructor del curso elige una fecha futura y la
duración proviene de la plantilla. La transacción verifica la revisión aprobada
vigente y vincula el aula, la preparación y los adjuntos verificados. La
relación entre la plantilla, su revisión y cada edición preserva las aulas
entre revisiones. La información evaluativa y las notas se proyectan al instructor.
Cada documento compartido expone únicamente sus secciones de participante.

Cuando una plantilla histórica conserva un título de más de 160 caracteres, el
formulario pide al instructor un título de aula válido. Academy guarda ese
título en la sesión que aparece en Hub y lo incluye en la misma solicitud de
programación al reintentar. La plantilla aprobada conserva su título original.

La [activación](../../supabase/migrations/20261128125000_activate_hybrid_publication.sql)
publica el curso y el currículo vigente en una transacción. La asignación
continúa por las rutas empresariales. Cada solicitud al lector de archivos
requiere una membresía activa con acceso al curso o ser su instructor.
La URL de lectura se firma por cinco minutos y la API responde sin caché.
Para pausar el rollout, deshabilitar primero el emisor. Al apagar
`ACADEMY_HYBRID_PUBLICATION_ENABLED`, Academy detiene nuevas recepciones,
reservas, decisiones y programaciones. La reconciliación de estado y los
lectores de cursos activados siguen disponibles. Conservar las migraciones
y la auditoría.

La guía previa desde In Live y la reserva por plantilla anterior al proveedor
se describen en [Programar un taller híbrido desde In Live](in-live.md#programar-un-taller-híbrido-desde-in-live).
La migración aditiva `20261210140000` conserva vínculos históricos y permite
recuperar la solicitud original tras recargar. No aprueba ni activa entregas
automáticamente y no sustituye una sesión al cambiar de revisión u horario.

## Ediciones de una plantilla aprobada

Una plantilla vigente puede programarse en fechas distintas. Cada edición conserva
su propio ID de sesión, preparación, adjuntos y configuración de Video SDK. El
instructor asignado al curso activo puede programar una edición; los cambios de
instructor u horario de una edición existente siguen en In Live.

La reserva se confirma antes de copiar archivos o preparar el aula. Repetir la
solicitud recupera la misma edición, y otra solicitud no puede crear un duplicado
de una sesión activa con la misma plantilla y hora. Una reserva pendiente se
conserva para consulta o reintento antes de iniciar otra edición de la plantilla.

Aplicar la [migración de ediciones](../../supabase/migrations/20261212011025_reuse_hybrid_workshop.sql)
después de la de recibo de preparación y antes de desplegar Academy. La
migración admite reejecución y conserva vínculos, solicitudes y aulas.
Para revertir el código, pausar la programación y conservar el esquema
ampliado para que el historial siga disponible.

La verificación local de In Live y del receptor híbrido aprobó 391 pruebas.
Incluye migración y reejecución en PostgreSQL embebido, dos ediciones con
preparación independiente, recuperación por ID de solicitud y rechazo de
duplicados y accesos ajenos.
La comprobación de tipos de la aplicación conserva 228 diagnósticos
reproducidos en la base `f4558886`, con las mismas dependencias del lock.
La comparación no detectó diagnósticos nuevos en la rama.

## Portada de un taller

Architect puede enviar una portada opcional como URL pública de la miniatura
del propio artefacto. Academy comprueba que el receptor y la migración admiten
la portada antes de recibir la revisión. Al aprobar, la URL se guarda en
`courses.thumbnail_url` dentro de la misma transacción. El catálogo y el
detalle del instructor leen esa columna. Una revisión rechazada o sin portada
conserva la imagen vigente.

Aplica la [migración de portada](../../supabase/migrations/20261217120000_hybrid_publication_thumbnail.sql)
antes de desplegar el receptor de Academy. Después despliega Architect.

## Revisión del instructor y asignación de alumnos

En Talleres híbridos, el instructor de una publicación aprobada puede abrir el contenido y consultar alumnos, progreso y asistencia. La capacidad `canManageCourse` se obtiene de la autoría del curso en la organización actual. Un administrador sin autoría puede consultar la vista previa y acceder a la asignación desde el curso en el panel empresarial. Cada destino conserva su comprobación de autorización.

Los cursos propios publicados desde Architect, aprobados y activados, pueden asignarse a los usuarios de su organización sin compra ni suscripción comercial. La ficha empresarial indica el acceso como curso propio y las rutas de asignación individual y jerárquica aplican la misma regla. Para cursos comerciales siguen siendo necesarias la membresía y la adquisición. El ámbito de organización y los permisos de administración se comprueban antes de crear asignaciones.

Desde **Mis cursos**, abre la ficha o **Alumnos y progreso**. **Gestionar taller híbrido** selecciona la publicación aprobada que devuelve la guía de programación. **Asignar alumnos** abre la ficha del mismo curso en el panel empresarial y solo aparece si la guía confirma permisos de administración. El panel de destino comprueba de nuevo el acceso. La audiencia de una edición se gestiona desde su ficha en **In Live**.

La preparación destaca ficha de conducción, plan de sesión, guía del ponente y presentación cuando aplican. Una lista de tres pasos orienta la preparación. La guía del ponente abre su primera sección y permite desplegar el resto por separado, conservando los grupos de participantes y de facilitación. Los demás documentos se consultan en el grupo de apoyo. La programación muestra la zona del dispositivo y advierte al recargar con datos pendientes.
