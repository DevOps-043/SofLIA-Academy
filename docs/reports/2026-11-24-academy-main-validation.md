# Integración de preparación de sesiones y dependencias

Preparación: 24 de noviembre de 2026. Verificación continuada: 25 de noviembre de 2026.

## Alcance

Integrar `codex/live-session-preparation` en `main`, conservando el panel y los
calendarios de instructor de `957539b54`. La simulación con `git merge-tree`
no encontró conflictos. La integración local quedó en `aedc784b1`.

Se actualiza la expectativa de la ruta de participación para comprobar los seis
argumentos de `executeStudio`: los clientes sin negociación de preparación y
documentos conservan ambas ampliaciones desactivadas. No se eliminan aserciones
de autenticación ni se cambian los controles de acceso.

## Dependencias

Se actualizan dependencias directas dentro de sus versiones mayores existentes:
Next.js, Axios, Nodemailer, Sharp, DOMPurify, Vitest, Vite y Morgan, junto con
dependencias transitivas. Las extensiones de Tiptap se alinean en 3.35.0 porque requieren la
misma versión exacta del núcleo. No se utiliza `--force` ni `--legacy-peer-deps`.
El único salto mayor detectado en una ubicación transitiva es minimatch 10 → 11:
el parser typescript-estree 8.74.0 declara `^11.0.1` e instala 11.0.9. ESLint
pasa con esa resolución. Todos los paquetes remotos del lockfile usan registry.npmjs.org.

La auditoría inicial de producción reportó 58 avisos, incluidos dos críticos.
La actualización elimina los críticos. Las migraciones mayores de Zod,
zod-to-openapi, Nodemailer e i18next quedan fuera de esta entrega y requieren
revisión de contratos y pruebas propias. La auditoría completa final reporta
cuatro avisos: tres altos y uno moderado, sin críticos. Corresponden a esas
cuatro dependencias; no se afirma que el repositorio esté libre de vulnerabilidades.

## Verificación del 25 de noviembre

Entorno: Node 24.19.0, npm 11.19.0. CI utiliza Node 22; no se declara probado
localmente ese runtime ni un despliegue real.

| Comprobación | Resultado |
| --- | --- |
| `npm ci --offline --ignore-scripts --no-audit --no-fund` | Pasó: 1439 paquetes desde caché |
| Pruebas de web: live, instructor, ruta studio y sanitización, `--maxWorkers=2` | 41 archivos, 241 pruebas aprobadas |
| `npm run test -w apps/api -- --maxWorkers=1` | 21 archivos, 85 pruebas aprobadas |
| `npm run check:server-runtime -w apps/web` | Pasó con require(ESM) deshabilitado |
| `npm run type-check -w apps/api` | Pasó |
| Tipos core de web | Pasó |
| Tipos app de web, heap de 4096 MiB | 301 errores; main temporal reproduce 302 |
| Tipos features de web, heap de 4096 MiB | 7 errores idénticos en main temporal |
| ESLint sobre studio-participation-route.test.ts | Pasó |
| Auditoría completa y de producción del lockfile | 4 avisos: 3 altos, 1 moderado, 0 críticos |
| Marcadores de merge y `git diff --check` | Pasaron |

La comparación exporta origin/main a una carpeta temporal y usa las mismas
dependencias instaladas y tipos de rutas generados. No modifica la rama activa.
Hay cero diagnósticos nuevos en app y ninguna diferencia en features. La
integración corrige un error de main en live-engine-preparation: devolver
Response donde el handler exige NextResponse.

Esta comparación aísla el cambio de código del merge; **no** compara con una
instalación de las versiones antiguas del lockfile. No demuestra ausencia de
regresiones por dependencias ni convierte la compilación general en exitosa.
CI mantiene app y features como comprobaciones no bloqueantes; core es obligatorio.
El primer intento de app agotó el heap de 2 GiB; la repetición con 4 GiB
permitió obtener y comparar los diagnósticos reales.

La revisión adversarial comprobó los límites de entrega, rechazo de acceso no
autenticado, publicación por audiencia, conservación del trabajo de participantes
y negociación de clientes anteriores mediante las pruebas existentes. No se
relajan esquemas, permisos ni aserciones para hacer pasar las pruebas.

Las instalaciones fallaron por `ECONNRESET` y `ETIMEDOUT`; Windows también
reportó `EPERM` al limpiar algunas carpetas. El intento directo de ejecutar
Vitest no llegó a las pruebas por ausencia del binding de Rolldown. TypeScript
no pudo comprobar tipos por falta de archivos estándar de su instalación.
Estos resultados no son fallos funcionales demostrados de la integración.
Se conserva el lockfile y se recuperan de forma dirigida los paquetes faltantes
en la caché antes de repetir la instalación y las comprobaciones.

Durante el aislamiento de dependencias, `Move-Item` recorrió enlaces de
workspaces y desplazó sus contenidos al respaldo. Se restauraron los cuatro
directorios mediante `System.IO.Directory.Move`, sin checkout ni sobreescritura.
Git volvió a mostrar exactamente los cinco archivos modificados esperados,
sin eliminaciones; los directorios residuales también se conservaron.
Los siguientes aislamientos usaron renombrados atómicos de .NET, no movimientos
recursivos de PowerShell. La instalación completa terminó antes de ejecutar las
326 pruebas aprobadas. La descarga reanudada de Next.js se verificó con el
SHA-512 del lockfile antes de incorporarla a la caché. Los dos enlaces de la
comparación temporal se retiraron explícitamente sin borrar sus destinos.

## Publicación y recuperación

Destino autorizado: `main` de SofLIA-Learning, conservando el panel y calendarios
de instructor. No se han aplicado migraciones ni cambiado secretos remotos.
La entrega real Architect → Academy → Hub requiere un piloto desplegado; las
pruebas locales no confirman por sí solas la corrección del mensaje de entrega.
No se ejecutó un build de producción ni una validación visual del editor.

Si fuera necesario recuperar el comportamiento anterior, revertir los commits
funcionales y de dependencias mediante commits nuevos y coordinar el despliegue
con los consumidores del contrato. Conservar los cambios de instructor de
957539b54; no reescribir el historial ni revertir un merge eligiendo un padre
sin revisar su diff.
