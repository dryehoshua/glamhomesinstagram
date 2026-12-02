# Arquitectura y límites operativos

## Flujo

Meta entrega un webhook firmado a instagram-server.mjs. Inbox conserva el evento en SQLite antes de responder a Meta, deduplica por ID y ordena los mensajes por conversación. El worker combina rutas deterministas para navegación/atención humana con OpenAI para consultas comerciales. ConciergeTools limita los resultados a villas publicadas; GuestyClient consulta listados, calendarios y cotizaciones.

## Memoria y reinicio

Cada remitente tiene historia y contexto independientes: idioma, fechas, huéspedes, filtros, selección, medios enviados y contacto. Un reinicio administrativo borra esa memoria activa y establece resetAt para impedir que datos de contacto o eventos anteriores la reconstruyan. La función resetConversation debe ejecutarse tras cierre ordenado del worker y respaldo consistente. La auditoría y los IDs de eventos se conservan; no es una eliminación integral de datos.

## Entrega y atención humana

No reintentar automáticamente un envío con resultado incierto. La cola distingue generación, envío y confirmación. La segunda solicitud explícita de atención humana genera una alerta y recopila únicamente el nombre/teléfono faltante. El contacto se solicita con clave de país. SMS y email tienen estados independientes; aceptación del proveedor no equivale a lectura por el equipo. La configuración real y los destinatarios viven fuera del repositorio.

## Catálogo y seguridad de datos

La sincronización cruza inventario con el sitemap público y verifica las páginas. Los anuncios internos se excluyen. Las reglas extraídas de instrucciones de llegada pasan por una selección restrictiva: no se entregan códigos, accesos ni direcciones exactas. Las fotografías deben conservar asociación inequívoca con la villa; no se deducen políticas de imágenes.

## Operación local

El supervisor administra worker, túnel y protección contra suspensión. El túnel temporal puede cambiar de URL; su recuperación incluye el callback. El equipo local sigue siendo necesario para esta instalación. Los secretos, catálogos, eventos, medios, destinatarios, evidencia privada y backups no se sincronizan mediante Git.

## Validación

Ejecutar node --test tests/*.test.mjs. La suite utiliza fixtures y transporte simulado; una prueba automatizada no confirma renderizado de carruseles/video en Instagram móvil ni recepción humana de un SMS. Verificar por separado cuando se publique una función visual o una nueva configuración de entrega.
