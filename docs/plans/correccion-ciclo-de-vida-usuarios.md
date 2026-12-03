# Plan de corrección del ciclo de vida de usuarios

Estado · 2 de diciembre de 2026

Estado de implementación local. Se aplicó primero la contención y los handlers ahora usan la expulsión transaccional. La solicitud de ingreso y su revisión usan RPC restringidos a servicio. Aplicar las [migraciones de ingreso](../../supabase/migrations/20261202120000_transactional_organization_join_requests.sql), [expulsión](../../supabase/migrations/20261202121000_remove_organization_membership.sql) y [baja](../../supabase/migrations/20261202122000_guarded_account_erasure.sql) en orden durante un despliegue coordinado. Mantener pausados el trabajo de privacidad y la baja administrativa durante el cambio de versión. Reactivarlos después de retirar las instancias que conserven el borrado manual anterior y verificar el contrato de migración. Comprobar con sesiones existentes que la expulsión corta el acceso organizacional en los consumidores.

Este plan parte de la [auditoría y el protocolo de Learning](../operations/ciclo-de-vida-de-usuarios.md). Academy es responsable de la identidad compartida. Los cambios deben preservar el aislamiento entre empresas y comprobar el acceso desde Academy, el Hub de escritorio y Project Hub. La entrega puede dividirse en tres cambios implementables después de la contención.

La integración local sobre main en 20f421ae5 pasó 48 pruebas focalizadas de membresías, privacidad, SSO y Live. La verificación adicional ejecutó la migración real del tutor de main en la base aislada. Confirmó que una respuesta publicada conserva su historial y deja la baja pendiente hasta definir la desvinculación. El entorno desplegado y sus sesiones vigentes deben validarse por separado.

## Contratos que guían la implementación

| Acción | Quién la ejecuta | Resultado esperado |
| --- | --- | --- |
| Solicitar ingreso | Usuario autenticado y elegible | Solicitud pendiente para la empresa indicada por slug. El acceso empieza tras la aprobación. |
| Aprobar o rechazar | Administrador o propietario activo de la empresa | Transición auditada. Aprobar crea o activa la membresía correspondiente y actualiza cualquier proyección de rol en la misma transacción. |
| Expulsar | Administrador de plataforma autorizado desde el panel maestro, en cualquier empresa. Administrador o propietario activo de empresa, solo en su propia empresa. | Cesa el acceso al tenant y se retiran sus asignaciones operativas. Se conservan la cuenta, las otras empresas y el historial según la política de retención. |
| Desactivar | Administrador de plataforma autorizado | La cuenta queda inhabilitada de forma reversible según el contrato de administración. |
| Eliminar globalmente | Administrador de plataforma autorizado o proceso de privacidad tras una solicitud válida | La identidad se da de baja y sus datos se eliminan, anonimizan, conservan o reasignan según la política aprobada. |

Mantener los endpoints usados por clientes actuales y corregir internamente sus contratos. Mantener la desactivación lógica de Express como acción diferenciada. La compatibilidad deberá verificarse con sus consumidores antes de cambiar respuestas, nombres de acciones o semántica pública.

## 0. Contener y delimitar el incidente

La contención local inicial devolvía 503 en las dos rutas del panel de empresa. Puede recuperarse si hace falta durante el despliegue. Las pruebas de los handlers comprueban que el servicio de borrado global nunca se invoca. Quedan pendientes el despliegue y la revisión de registros del entorno afectado.

**Primera entrega.** En las dos rutas DELETE del panel de empresa, bloquear del lado servidor el flujo que alcanza el borrado global. Ocultar o deshabilitar la acción correspondiente en la UI y mostrar un mensaje temporal. Mantener la operación bloqueada hasta que exista una expulsión segura. Probar que los handlers bloqueados no hacen escrituras, incluso si se invocan directamente.

**Evidencia de operaciones.** Con acceso de solo lectura autorizado, identificar revisión desplegada, permisos efectivos, restricciones y actividad reciente de los endpoints. Correlacionar fallos con membresías y datos relacionados, incluidas otras empresas, y cuantificar posibles estados parciales. Si se detecta pérdida, evaluar respaldos por caso en un entorno aislado antes de proponer una recuperación selectiva. Cualquier restauración o modificación en producción requiere aprobación.

## 1. Implementar la expulsión por empresa

- Crear una transición de membresía compartida por las dos rutas del panel de empresa y el panel maestro. Resolver el tenant y verificar en el servidor que el actor tenga el permiso de administración de plataforma o sea administrador o propietario activo del tenant. La autorización de plataforma proviene del rol y el permiso de la cuenta. Usar acceso privilegiado acotado a la operación y conservar RLS.
- Registrar la salida y retirar accesos operativos de esa empresa en una transacción. Clasificar vínculos a zonas, regiones, nodos, equipos, cursos y rutas, así como responsables que requieran reasignación. Proteger al último propietario activo con una operación que serialice remociones, cambios de rol y suspensiones que puedan infringir la misma regla.
- Hacer la transición idempotente con autorización en cada solicitud. Si una invitación emitida antes de la expulsión aún puede reactivar al usuario, invalidarla para ese destinatario o comprobar su vigencia contra la salida. Una invitación posterior seguirá la política de reingreso.
- **Aceptación.** Probar con un usuario de dos empresas y acceso ya iniciado. La expulsión corta permisos del tenant objetivo desde esa sesión, conserva el otro tenant y la identidad, y deja historial verificable. Probar administrador de plataforma, administrador de empresa, propietario de empresa, miembro sin permiso y actor de otro tenant. Cubrir último propietario, concurrencia entre dos propietarios, reintento y fallo inducido antes de confirmar la transacción.

## 2. Reparar el ingreso por slug

- Normalizar el slug y buscar coincidencia exacta en servidor con privilegio mínimo. Devolver solo el resultado necesario. Mantener el conjunto de organizaciones y sus datos comerciales bajo RLS. Distinguir internamente empresa no encontrada de fallo de consulta, con límites a consultas repetidas.
- Unificar ambas rutas de aprobación en una transición transaccional. Bloquear o actualizar condicionalmente la solicitud pendiente, crear o activar la membresía y aplicar la regla de rol en la misma transacción. El acceso al tenant se decide por la membresía efectiva. Mantener la actualización del rol global solo donde esté justificada por compatibilidad con consumidores existentes.
- Propuesta de estado para validación de producto. Mantener una solicitud pendiente por usuario, coherente con el flujo actual. Una membresía activa produce un resultado estable. Tras una expulsión, el reingreso requiere una nueva autorización y conserva el historial previo. La suspensión requiere revisión explícita. Imponer concurrencia y unicidad en la base después de detectar y resolver duplicados históricos con una regla acordada.
- **Aceptación.** Probar un usuario sin membresía con slug válido, inválido e inactivo. Añadir solicitud simultánea, aprobación repetida, administrador de otro tenant, expulsión seguida de reingreso, suspensión y revocación del permiso del actor. Probar además que un fallo entre pasos deja la solicitud pendiente y la membresía ausente.

## 3. Corregir la baja global y el proceso de privacidad

El directorio administrativo y su búsqueda consultan perfiles vigentes en `public.users` y sirven respuestas sin caché HTTP. Al completar la baja, se retira el perfil y la constancia queda en `privacy_deletion_requests`, fuera del listado y de sus totales. Una solicitud todavía en curso devuelve 202, incluso si ya se retiró el perfil. Una repetición con perfil ausente y constancia completada devuelve 200. La búsqueda de esa constancia compara la huella HMAC, porque el procesador retira el UUID original. Si la huella deja de coincidir tras una rotación del secreto, la respuesta para ese historial pasa a 404. El panel vuelve a consultar el directorio después de cualquiera de esas respuestas.

El panel web responde con 202 y deja la baja en la misma cola que usa privacidad. El procesador retira solo relaciones clasificadas, conserva los eventos de grabación, los desbloqueos concedidos y las reservas finalizadas con el actor desvinculado, exige reasignar los instructores y verifica la ausencia de la cuenta en Supabase Auth antes de completar la solicitud. Utiliza espera progresiva tras un fallo. Las referencias sin tratamiento detienen toda la limpieza relacional. La desactivación de Express conserva su contrato. Quedan por clasificar y verificar las referencias a asistencia, evaluaciones, certificados, otros historiales académicos, auditoría y Storage con el catálogo del entorno de pruebas.

- Completar el inventario de claves foráneas, vínculos sin FK, Storage y sesiones. Priorizar Live Learning, grabaciones, autoría de desbloqueos y jerarquías organizacionales. Para cada relación decidir si se elimina, anonimiza, conserva con desvinculación o requiere reasignación. Cualquier dependencia nueva sin política debe fallar en CI.
- Reemplazar el fallback manual por una transición controlada. Persistir una operación idempotente por identidad, impedir nuevos accesos desde su estado de baja, y aplicar la parte relacional en una transacción. Ejecutar y verificar los pasos de Supabase Auth y de los consumidores mediante reintentos acotados y reconciliación. La cuenta ausente solo cuenta como paso completado si satisface la poscondición esperada. Si hay un bloqueo de negocio, registrar el paso, la causa y las condiciones de recuperación.
- Unificar el motor que ejecuta la baja administrativa web y la baja de privacidad, conservando sus reglas de inicio. Controlar la concurrencia entre trabajos y permitir reanudar tras un fallo. Revisar solicitudes históricas aprobadas sin membresía y bajas previas con perfil, Auth o sesiones inconsistentes antes de activar cualquier reconciliación automática.
- Verificar el perfil, Auth, los tickets emitidos y las sesiones de Academy, Hub de escritorio y Project Hub. Medir cuándo pierde acceso una sesión existente en cada consumidor. Si alguno depende de credenciales autocontenidas, acordar su revocación o un límite explícito de vigencia antes de declarar completada la baja.
- **Aceptación.** Probar una cuenta con dependencias Live y otra que tenga una función obligatoria. Simular fallo después de la transacción y antes de completar Auth, dos trabajadores intentando procesar la misma cuenta y un reintento posterior. Conservar el error real para soporte, con SQLSTATE y restricción cuando existan. La solicitud permanece pendiente mientras falte una poscondición y el reintento finaliza una sola vez.

### Dependencias nuevas de Studio en main

El tutor publicado de Studio vincula cada respuesta con el mensaje del aula por mensaje y usuario. Clasificación provisional bajo la política aprobada. Una reserva sin respuesta es un registro operativo. Una respuesta publicada es historial compartido y debe conservarse desvinculada del titular tras validar el contenido y el contrato de lectura del aula. Durante esa transición, una fila vinculada en live_studio_tutor_turns mantiene la baja pendiente por la clave foránea.

El estado JSON de Studio también puede conservar mensajes, miembros, respuestas, entregas, reacciones, asignaciones de salas y claves de moderación o participación. La [migración de protección de Studio](../../supabase/migrations/20261202221000_guard_account_erasure_studio_state.sql) detiene el borrado del perfil cuando encuentra un vínculo estructurado. El trabajo de privacidad conserva el detalle live_studio_state.state para diagnóstico interno. La migración requiere el esquema de Studio ya presente en Learning y complementa las tres migraciones iniciales. Para revertirla, retirar el disparador de public.users antes de retirar su función privada.

La desvinculación definitiva requiere integrar main y cubrir en una misma verificación el mensaje, la respuesta del tutor, el autor mostrado, el acceso de la sala y las escrituras concurrentes. Las referencias en texto libre y el almacenamiento externo se revisan con el catálogo y la política de retención del entorno.

## Decisiones pendientes y salida a producción

| Decisión | Recomendación inicial | Cuándo se necesita |
| --- | --- | --- |
| Expulsión de cargos privilegiados | Un administrador de empresa retira miembros ordinarios. Un propietario puede retirar administradores de su empresa. Solo la administración de plataforma puede retirar propietarios. Se exige transferir el rol del último propietario activo antes de retirarlo. | Validar en el entorno de pruebas. |
| Última empresa e identidad compartida | Conservar la cuenta de Academy y respetar el requisito vigente de membresía activa para nuevo SSO en los dos Hubs hasta acordar otro contrato. | Antes de validar expulsión y reingreso. |
| Historial y retención | Política aprobada. Conservar historial académico y de auditoría desvinculado, exigir reasignación de funciones obligatorias y eliminar los datos privados según su retención. | Antes de ejecutar bajas globales. |
| Sesiones de los consumidores | Acordar la ventana máxima de acceso residual con los responsables de cada aplicación y comprobarla con una sesión real del entorno de pruebas. | Antes de activar la baja global. |

Validar cada etapa en una base aislada con migraciones aplicadas y cuentas sintéticas. Añadir cobertura de permisos y concurrencia, corregir la prueba de privacidad cuyo doble de cliente carece de RPC y ejecutar regresiones con sesiones ya emitidas. Revisar métricas de errores, operaciones pendientes y bajas parciales antes de ampliar el despliegue. Si falla la expulsión nueva, volver a la contención. Si falla la baja global, pausar nuevas ejecuciones, reconciliar las que quedaron en curso y confirmar el estado antes de reanudarlas. Los borrados completados requieren un plan de recuperación validado por operación.
