# Volver a impartir una sesión finalizada

## Contrato acordado

Crear una nueva aula desde la ficha de una sesión finalizada, con fecha futura
y confirmación explícita. Conservar el aula histórica sin modificarla. Copiar la
preparación que está guardada en esa aula, incluso si la plantilla de origen
evolucionó: escenas, materiales, quizzes, prácticas y notas privadas. Los archivos
deben tener objetos independientes bajo el identificador nuevo.

No copiar asistencia, respuestas, entregas, chat, consentimientos, salas,
grabaciones, invitaciones ni publicaciones de documentos. Tras integrar la gestión
de participantes de main, se conserva atómicamente la configuración de acceso
de la sesión original, sin ampliar una selección a todos los alumnos del curso.

El actor debe poder gestionar la sesión histórica y ser el instructor actual del
curso activo. Revalidar membresía, tenant, autoría, estado y revisión bajo bloqueo
al finalizar. La operación usa Video SDK y una clave idempotente por solicitud;
los reintentos conservan esa clave y fecha. No reabrir estados terminales.

## Implementación

- [x] Migración SOFIA/Academy incremental y reejecutable con copia atómica del
  contenido y vínculo de procedencia, restringida a service_role.
- [x] API autorizada, copia de archivos y finalización con el mecanismo existente
  de programación, reconciliación y compensación de Video SDK.
- [x] Acción «Volver a impartir» en la ficha, fecha local, confirmación, error,
  reintento con la misma clave y enlace al aula nueva.
- [x] Regresiones SQL, servidor y UI; revisión final y evidencia.

Estado: implementado e integrado con main `91d5d7d42`. Regresión de integración:
460 pruebas en 63 archivos aprobadas.
[Evidencia y límites](../reports/repeat-live-session/verification.md).

## Entrega

Aplicar la migración antes de publicar Academy. No requiere cambiar IPC o el
runtime de Hub: la nueva sesión entra por el catálogo y estudio existentes.
La autorización posterior cubre commits, integración de main y push al repositorio.
La migración remota y los cambios de datos reales siguen fuera del alcance.
