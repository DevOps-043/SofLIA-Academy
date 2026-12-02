# Integración de Academy en main

2 de diciembre de 2026. Base de comparación `8d1fd08a`.

## Alcance

- Resolución de ocho conflictos de Studio. La negociación independiente de salas, tutor, documentos, preparación y participación conserva el contrato de los clientes anteriores.
- Programación de plantillas híbridas con títulos históricos largos mediante un título de aula validado. La revisión de las grabaciones privadas incorpora el ensayo ya registrado.
- Corrección de la validación de arranque con Zod 4, protección del acceso al límite distribuido desde módulos de servidor y aplicación del parche de `ws` de `d850e5fb`.

## Verificación

| Comprobación | Resultado |
| --- | --- |
| Vitest web en Node 22.23.5, suites Live, instructor, importación, autenticación, seguridad y límites | 415 pruebas en 70 archivos |
| Vitest API, TypeScript de API y arranque con configuración inválida | 85 pruebas en 21 archivos, tipos correctos y salida controlada 1 |
| TypeScript web contra `8d1fd08a` | `core` correcto. `app` y `features` conservan 228 y 309 diagnósticos respectivamente con el mismo contenido tras normalizar las ubicaciones. |
| Lint de los archivos modificados, guardia de conflictos y `git diff --check` | Correctos |
| Auditorías estrictas de validación de rutas y paginación | 591 rutas y 468 archivos examinados, cero infracciones |
| `npm audit --audit-level=high --omit=dev` | Correcto. Queda un aviso moderado preexistente de `i18next`. |
| `npm run build:packages` y `npm run build:web` | Correctos con configuración local de prueba. Next también completó la prueba de runtime del notebook y su sanitizador. |
| Solicitudes HTTP al build de producción local | La página de humo devolvió 200 y Studio sin sesión devolvió 401. |

El ensayo Architect → Academy → Hub usó un paquete firmado, PostgreSQL local y
simulaciones de Storage y Zoom. La sesión quedó bloqueada antes de asignar al
participante. Tras la asignación, el instructor pudo publicar ocho documentos:
Hub mostró quince secciones al participante y retiró el documento al revocar
su publicación. La preparación reservada siguió visible únicamente para el instructor.

En una base desechable, la migración del tutor se aplicó dos veces. Las pruebas
verificaron permisos de la RPC, consentimiento vigente, rechazo de una organización
ajena, deduplicación y sincronización de la revisión de Studio.

Gitleaks señaló un JWT simulado de la prueba de autenticación en un commit
anterior. La prueba construye ahora las partes del JWT dentro del fixture y
conserva la validación de las cabeceras y de la sesión.

## Puesta en marcha

La activación del tutor público requiere la
[migración del tutor](../../supabase/migrations/20261119190000_live_studio_tutor.sql)
y un piloto con dos cuentas autorizadas en producción. Para retirar la capacidad
se puede revertir el servicio y conservar la tabla aditiva con los turnos guardados.
