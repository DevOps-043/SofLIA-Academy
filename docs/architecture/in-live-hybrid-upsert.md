# Guardado del estudio híbrido

La [migración de Learning](../../supabase/migrations/20261213011855_hybrid_preparation_after_insert.sql) se aplica después de la de acuse de preparación del 11 de diciembre. Se registró en Supabase con la versión 20261213011855.

## Incidencia del 12 de diciembre de 2026

Los registros mostraron 55 errores HYBRID_PREPARATION_INVALID en live_studio_commit. El trigger BEFORE INSERT exigía revisión 1 antes de que ON CONFLICT pudiera actualizar una fila existente. Learning devolvía un error de guardado y el Hub podía mostrar un aviso de conexión.

El trigger AFTER INSERT valida únicamente inserciones efectivas dentro de la misma transacción. Si la plantilla es inválida se revierte la creación completa. Las actualizaciones conservan el acuse original y siguen sujetas a los controles del RPC. No cambian permisos, RLS ni datos históricos.

## Verificación y reversión

La [prueba de regresión](../../apps/web/src/lib/course-import/__tests__/hybrid-publication-decision.test.ts) reprodujo el rechazo al escribir la revisión 2 con UPSERT en PGlite. Tras el cambio pasaron 41 pruebas de publicación y programación híbrida en cuatro archivos y ESLint del archivo modificado. En Learning se verificó el trigger activo con pg_get_triggerdef y se comprobó que la sesión finalizada conservaba revisión 1 y acuse. No se reabrió la sesión ni se repitieron comandos rechazados.

Para revertir con autorización, aplicar una nueva migración con la misma definición cambiando AFTER por BEFORE. Esto volvería a bloquear las ediciones de sesiones híbridas.
