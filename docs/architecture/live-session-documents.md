# Documentos de sesión de Architect a Hub

Segunda entrega del 17 de noviembre de 2026. Implementación de Academy con pruebas locales; pendiente de verificar despliegue y piloto coordinado. Ver [reporte de integración y dependencias](../reports/2026-11-24-academy-main-validation.md), actualizado el 25 de noviembre.

Los materiales incorporan instrumentos de evaluación, contingencias, plantilla vacía de registro y aplicabilidad de ayudas de trabajo, refuerzo posterior y recuperación por ausencia. El paquete consolida 14 documentos. Parte de ellos deriva del contenido aprobado para conservar objetivos, tiempos, consignas, notas y referencias.

Academy recibe hasta 256 KiB de JSON en la ruta interna firmada live-engine-preparation. El resto de las solicitudes del aula mantiene 32 KiB. Los archivos multimedia grandes conservan su entrega posterior por almacenamiento privado.

Los documentos se guardan dentro de la preparación privada. El instructor publica o retira por identificador las secciones que el contrato clasifica para participantes. Las respuestas esperadas, notas y consignas reservadas permanecen fuera de la respuesta del participante. Una importación nueva elimina la publicación anterior y exige revisión.

X-Soflia-Studio-Documents: 1 negocia la ampliación. Sin esa cabecera, Academy omite los documentos del bloque de preparación y omite published_documents del snapshot. La cabecera de preparación de la primera entrega conserva sus bloques y notas con la forma anterior.

El estado privado conserva IDs de publicación y la API proyecta solo el contenido público publicado. Las tablas y los permisos de service_role existentes conservan la custodia del paquete. Las solicitudes públicas no eligen rol ni organización por su cuenta.

Publicar Academy antes de Architect y Hub. Evitar procesos backend anteriores cuando haya estado ampliado. La generación real y la captura de evidencias en un aula desplegada forman parte del piloto.
