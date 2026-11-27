# Recepción de talleres híbridos

Estado: recepción privada HTTP y persistencia v2 locales. Aprobación y emisión
deshabilitadas.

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
privadas en SOFIA. No requiere backfill. Los snapshots conservan preparaciones
con notas, respuestas y archivos referenciados que quedan reservados al servidor.
El [endpoint interno](../../apps/web/src/app/api/internal/jobs/hybrid-publication/route.ts)
acepta solicitudes firmadas de Architect. Usa los encabezados
`X-Soflia-Timestamp` y `X-Soflia-Signature`. El timestamp es Unix en
milisegundos con tolerancia de cinco minutos. La firma es `v2=<hex>` con
HMAC-SHA256 y la clave existente `COURSEFORGE_API_KEY`, sobre el prefijo
`hybrid-publication:v2:<timestamp>:` seguido por los bytes originales del JSON.
El actor firmado se comprueba contra la membresía de Academy dentro de cada RPC.

El intercambio HTTP usa tres operaciones:

| Operación | Entrada además de `type` | Resultado |
| --- | --- | --- |
| `reserve_asset` | `actor_id`, `source`, `asset` | `RESERVED` y URL de carga acotada, o `VERIFIED` ante reintento ya confirmado |
| `confirm_asset` | Los mismos campos de la reserva | `VERIFIED` tras comprobar bytes, SHA-256, formato real y antimalware para PDF/Office |
| `receive` | `actor_id`, `publication` | `publication_id`, `revision` y estado de la recepción inmutable |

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

El alcance tenant del catálogo empresarial y las asignaciones debe cubrir las
rutas con cliente privilegiado antes de aprobar cursos v2. El registro privado
se puede probar de forma independiente. El cron, la aprobación legacy y el
UPSERT directo rechazan destinos protegidos por v2. Antes de activar se
requiere probar el bucket y los enlaces firmados contra un Storage autorizado,
confirmar los límites HTTP del hosting y definir la depuración de cuarentenas
abandonadas. Quedan pendientes la aprobación, la programación y el emisor.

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

Pruebas locales: `npm run test -w apps/web -- --maxWorkers=1 --pool=threads`
con los archivos `hybrid-publication-route.test.ts`, `hybrid-compatibility.test.ts`
y `hybrid-approval-guard.test.ts`. `hybrid-publication-storage.test.ts` ejecuta
las migraciones en PostgreSQL local con PGlite. Comprueba reintentos, revisiones
obsoletas, aislamiento de roles y rollback de una recepción en conflicto.
