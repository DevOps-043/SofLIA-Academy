# SofLIA · Identidad 3D y acceso

Referencia para Academy, Architect y Hub. La implementación de referencia vive en `apps/web`. Las rutas de código que siguen parten de esa carpeta.

## Familia de producto

| Checkup | Architect | Academy | Hub |
| --- | --- | --- | --- |
| ![Cinta de verificación](../apps/web/public/products/checkup.png) | ![Capas de diseño](../apps/web/public/products/architect.png) | ![Red de SofLIA](../apps/web/public/products/academy.png) | ![Nudo de Hub](../apps/web/public/products/hub.png) |
| Diagnóstico y priorización | Diseño del trabajo | Desarrollo de capacidades | Operación con IA |
| Una cinta traza una marca de verificación para señalar la prioridad del diagnóstico. | Tres marcos separados representan los hallazgos, las responsabilidades y los recursos. | La red de SofLIA representa capacidades que se conectan en la práctica. | La cinta continua representa la coordinación entre personas y agentes. |

Las funciones proceden del apartado 07 de Plataforma de Marca 2.0 y del vocabulario de Plataforma de Comunicación. Las formas son interpretaciones visuales. En la interfaz se usa **Academy** para el componente de aprendizaje.

El archivo institucional [Logo.png](../apps/web/public/Logo.png) conserva su proporción y se usa en la navegación. La portada de SofLIA y el acceso general de Academy usan directamente [soflia3d.web.glb](../apps/web/public/soflia3d.web.glb) con sus texturas originales. Las organizaciones mantienen su logo y su paleta de acceso mediante `OrganizationAuthLayout`. El nudo que ocupaba la portada identifica ahora a Hub.

## Integración en otra aplicación

1. Para una imagen pequeña usa el PNG transparente de 256 × 256 de `public/products`. Para una imagen grande usa el WebP de 1200 × 1200 de esa carpeta. El WebP original de Hub se conserva en `public/evolution-glass.webp`. Usa proporción 1:1 y ajuste `contain`. El nombre del producto debe acompañar al icono.
2. Para WebGL reutiliza `Sculpture.tsx`, `evolutionGlass.ts`, `productGlass.ts`, `academyModel.ts`, `logo-stage/ecosystem-tools.config.ts` y las reglas de `Evolution.module.css` de `src/features/landing/components/home`. Requieren React, Motion, OGL y Three.js. Copia el GLB a la raíz pública para cargarlo con GLTFLoader y MeshoptDecoder. Comprueba que /soflia3d.web.glb se sirva directamente como model/gltf-binary sin redirecciones. En Academy esta ruta estática está declarada en src/middleware.ts. El modo `inline` necesita un contenedor con altura definida. El componente es decorativo y el texto del producto se declara aparte.
3. Importa `Mark` desde `PublicLayout.tsx` si ya compartes el entorno Next.js. Sin producto muestra la marca institucional. Para otro entorno usa los recursos estáticos directamente.

```tsx
import { Sculpture } from '@/features/landing/components/home/Sculpture'
import { Mark } from '@/features/landing/components/home/PublicLayout'

<div style={{ height: 220, display: 'grid', placeItems: 'center' }}>
  <Sculpture inline product="Architect" />
</div>
<Mark product="Hub" size={44} />
```

`product` admite `Checkup`, `Architect`, `Academy` y `Hub`. El visor monta una sola geometría por escena y detiene el dibujo al salir del área visible. Con movimiento reducido o sin WebGL2 utiliza el WebP. Conserva ese recurso al integrar la escena. El selector en `SofliaHome.tsx` muestra una sola escena para los cuatro productos. La página de descarga usa `PulseHubHero.tsx`.

### Regeneración local

Desde la raíz del repositorio, con las dependencias del monorepo instaladas, Node, Sharp, esbuild, Playwright y Chrome disponibles, ejecuta en PowerShell

```powershell
Set-Location apps/web
$env:CHROME_CHANNEL = 'chrome'
node scripts/render-products.mjs
```

El exportador renderiza el GLB original de SofLIA para Academy. Para Hub conserva el WebP previo y deriva el icono compacto del mismo. Las mallas y materiales están en `productGlass.ts`. Architect conserva sus tres marcos originales y oscurece los tonos medios del cristal en `architectFragment`. Checkup une dos trazos rectos mediante un arco tangente y redondea los extremos para que se distinga en tamaños pequeños. Al modificar la geometría, ejecuta `productGlass.test.ts` y regenera los recursos antes de distribuirlos.

### Suavizado de Checkup y Architect · 22 de diciembre de 2026

En la sección Ecosistema, los bordes diagonales y los reflejos estrechos mostraban escalones al reducir los modelos. Para estos dos productos, `mountGlass` duplica la resolución de cada eje después de aplicar la densidad de pantalla, con un máximo de 1400 px por eje en la web. En `productGlass.ts`, la función GLSL `highlight` integra la luz sobre el ancho del píxel estimado con `fwidth`. Así los reflejos mantienen su continuidad durante el movimiento. Se conservan las geometrías, la paleta y la animación.

Desde `apps/web`, con Chrome configurado como arriba, ejecuta `node scripts/render-products.mjs Checkup Architect` para regenerar únicamente estos dos productos. La captura de 2400 × 2400 px se reduce a WebP de 1200 × 1200 para la escena estática y a PNG transparente de 256 × 256 para la lista. Sin argumentos se regeneran los cuatro productos.

Para verificar el resultado, compara ambos modelos a 238 px de ancho con densidades 1× y 2×. Revisa los bordes interiores de los tres marcos de Architect y la curva de Checkup. Activa la preferencia de movimiento reducido para comprobar los WebP. Confirma que los archivos de Hub y Academy siguen intactos.

## Tarjetas y controles

- `src/app/auth/AuthShell.tsx` y `AuthPage.module.css` contienen la composición, las tipografías de portada y la superficie de cristal. La luz sigue el borde más próximo al puntero con `--glint` y `--glint-y`. Mantén la máscara de un píxel y evita capturar eventos en el borde.
- `src/features/auth/components/AccessIcons.ts` contiene pictogramas de dos tonos con `currentColor`. `AccessSeal.tsx` dibuja la huella y el perfil. La huella es decorativa, sin autenticación biométrica. Los botones de Google y Microsoft conservan sus proveedores originales.
- `OrganizationAuth/organization-register-form` agrupa `OrganizationRegisterDatePicker`, `OrganizationRegisterDropdown` y `RegisterControls.module.css`. El calendario permite elegir año, mes y día, abrir arriba o abajo y limpiar la fecha. Usa la fecha local en formato YYYY-MM-DD, el límite del formulario y los textos de i18next. El selector Radix admite teclado, Escape y posicionamiento automático. Pasa la paleta explícita al portal cuando haya personalización.
- Para Academy conecta los campos con React Hook Form como en `RegisterDemographicsFields.tsx` y `RegisterPhoneField.tsx`. Conserva los valores internos de género, código de país y fecha. En otras aplicaciones adapta el enlace con sus propios formularios y servicios de identidad.

## Comprobación antes de publicar

- Revisa la portada, las cuatro selecciones de Ecosistema, la descarga y las imágenes estáticas con movimiento reducido.
- Comprueba los dos temas, 390 px y escritorio, acceso por teclado, el brillo del borde y la legibilidad del texto con un logo de organización.
- Verifica fecha límite, limpieza, cambio de país, género y preservación de datos al cambiar el tema. Ejecuta las pruebas de `RegisterForm`, `OrganizationAuth`, `ResetPasswordForm` y `src/app/downloads/__tests__`.

## Descargas de Hub

En `src/app/downloads/components/hub`, PlatformLogo reúne los trazados de Windows 11, Apple y Linux (Tux) de Simple Icons 11.15.0. HubIcon combina un trazo de contraste con un segundo tono de la marca. El botón de descarga comparte NavigationIcon con el menú de la portada. El historial de versiones usa Radix Dialog con foco contenido y devuelve el foco al botón de apertura. El turquesa identifica el estado activo y los textos de versión usan el color principal del tema.

## Paneles de Academy

El panel de organización y el espacio de instructores comparten [AcademyGlass](../apps/web/src/core/components/panel/AcademyGlass.module.css) y [AcademyWave](../apps/web/src/core/components/panel/AcademyWave.tsx). Se aplican a navegación, dashboard, usuarios, estructura, cursos, rutas, reportes, analítica, revisiones, configuración e In Live. El tema aporta colores y el borde sigue el puntero mediante trackGlass. Respetar el movimiento reducido y mantener los controles accesibles por teclado.

[PanelHero](../apps/web/src/features/instructor/workspace/PanelHero.tsx) reúne el encabezado y las acciones. [In Live](../apps/web/src/features/live/in-live/InstructorInLivePage.tsx) conserva las pestañas de administración, los filtros, el acceso a Hub y la programación. Antes de publicar, probar sesiones y acceso de instructores con ambos perfiles, búsqueda, vista de lista, apertura y cierre del diálogo y calendario. Revisar el ancho disponible con barra lateral y a 320, 390 y 1024 px.

## Entrega del logo de Hub

La fuente de escritorio es [el render transparente de 1100 px](../apps/web/public/evolution-glass.webp). El script [render-products](../apps/web/scripts/render-products.mjs) genera la [miniatura del ecosistema](../apps/web/public/products/hub.png). En SofLIA-HUB se usa el mismo recorte a 1024 px en public/assets/Icono.png. Seguir docs/operations/identidad-hub.md en ese proyecto al renovar los recursos de instalación. Academy conserva su símbolo institucional y las organizaciones conservan sus propias marcas.

## Academy · segunda etapa de interfaces

El componente [AcademyPageHero](../apps/web/src/core/components/panel/AcademyPageHero.tsx) reúne los encabezados de perfil, certificados, analítica personal y apuntes. Conserva la paleta de organización, la onda decorativa y el brillo que sigue al puntero. El movimiento se reduce según la preferencia del dispositivo. [AcademyStatus](../apps/web/src/core/components/panel/AcademyStatus.module.css) define la presentación de los estados de acceso y cursos no disponibles.

| Área | Cambio visible | Comprobación funcional |
| --- | --- | --- |
| Perfil | Barra flotante, foto, indicadores, pestañas y panel de datos personales y seguridad | Revisar cambios de contraseña y restricciones de cuentas externas |
| Certificados | Galería, estado vacío, detalle y verificación | Conservar el documento, la impresión y la descarga de PDF |
| Analítica personal | Encabezado, indicadores, selector de periodo y secciones de gráficas | Comprobar la vista independiente y la vista incrustada |
| Cuaderno | Búsqueda, filtros, árbol y tarjetas de notas | Abrir una nota, filtrar por curso y volver al listado |
| Editor | Barra de navegación, hoja de lectura y paneles auxiliares | Mantener el área de escritura y el guardado sin animación |
| Aula | Cabecera, progreso, pestañas de lección, menú lateral y controles móviles | Verificar lecciones anterior y siguiente, apuntes, material y modo de efectos reducidos |
| Acceso | Suspensión, curso no disponible, acceso restringido y prerrequisitos de ruta | Respetar el rol y la identidad de cada organización al cambiar de espacio |

### Retirada del panel de suscripciones

Se retiraron el resumen de plan, el selector mensual y anual, las tarjetas, la comparación, los diálogos comerciales y la lógica exclusiva del panel. La [ruta antigua](../apps/web/src/app/%5BorgSlug%5D/business-panel/subscription/plans/page.tsx) redirige a la configuración de la misma organización. El glosario y los metadatos de SofLIA dejan de ofrecer esas acciones. Se conservan la página comercial pública, los registros de suscripción, las API y los controles de acceso por plan. No se requiere migración de datos.

### Correcciones de pruebas y validación

- Las cuatro pruebas de cuestionarios usan el contexto de curso y lección y esperan la calificación del servidor simulado. Cubren aprobación, retroalimentación, respuesta incorrecta y temporizador móvil. El envío se comprueba sin incluir la clave de respuestas.
- La actividad interactiva comprueba el mensaje y contexto enviados al chat. Una prueba separada valida la persistencia mediante el servicio de evaluación simulado.
- La prueba de diálogo oscuro comprueba las variables CSS del campo compartido, además del color de texto y del cursor.
- Vitest resuelve los alias específicos antes del alias general. Se retiró un archivo vacío de navegación. La cobertura se mantiene en los tres archivos de avance, bloqueo de video y atajos.
- Dos casos comprueban la redirección del panel retirado con organizaciones distintas.

Desde apps/web, ejecutar Vitest con los filtros src/features/notebook, src/features/profile, src/features/certificates, src/features/business-panel, src/features/courses, src/app/courses y legacy-page.test.ts. En Node 26 se utilizó NODE_OPTIONS=--no-experimental-webstorage para que jsdom gestione el almacenamiento local. En la rama de publicación pasaron las 684 pruebas de las seis áreas y las dos pruebas adicionales de redirección. Las comprobaciones de interfaz utilizaron datos simulados y anchuras de 320, 390, 1024 y 1360 px. La comprobación global de TypeScript conserva errores fuera de los archivos modificados.
