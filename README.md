# Glam Homes Instagram Concierge

Concierge para Instagram con OpenAI Responses API, catálogo SQLite y Guesty Open API. Recibe webhooks oficiales de Meta y responde sin Codex ni automatización del navegador.

## Estado de esta publicación — 3 de diciembre de 2026

- Menú de respuestas rápidas, carruseles de hasta cinco recomendaciones iniciales y continuidad de búsquedas.
- Catálogo limitado a villas publicadas en el booking website, disponibilidad, fechas alternativas y cotizaciones.
- Memoria por conversación, datos de contacto reutilizables y reinicio individual para pruebas.
- Galerías por propiedad y video de inspiración cuando se solicita. Los medios privados se provisionan por separado.
- Escalamiento humano en la segunda solicitud explícita, captura de contacto y cola SMS con deduplicación y seguimiento por destinatario.
- Email preparado; requiere configuración SMTP. No se considera entregado un aviso sin evidencia del proveedor.
- Supervisor local macOS y recuperación del túnel. Esta instalación es un prototipo local, no un despliegue en la nube.

## Requisitos y configuración

Node.js 24 con SQLite integrado y pnpm para instalar las dependencias del MCP opcional. Configure las credenciales en un archivo privado a partir de .env.example; el repositorio no incluye secretos ni datos de conversaciones.

```sh
pnpm install --frozen-lockfile
cp .env.example .env
mkdir -p data logs .cache
node --test tests/*.test.mjs
node --env-file=.env guesty.mjs check
node --env-file=.env scripts/refresh-public-catalog.mjs
node --env-file=.env instagram-server.mjs
```

El envío permanece desactivado por defecto. Para una instalación nueva se necesitan una app Meta autorizada, token de Instagram, firma y verificación de webhooks, callback HTTPS y configuración de envío. No basta con clonar el repositorio para activar el robot.

Los ejemplos de configuración están en [templates](Main%20knowledge/Technical%20knowledge/templates). Complete destinatarios y credenciales solo localmente. SMS está limitado actualmente a destinos mexicanos. El helper de email admite HANDOFF_PYTHON para indicar la ruta de Python 3 instalada.

## Operación

```sh
node instagram-admin.mjs status
node instagram-admin.mjs pause
node instagram-admin.mjs resume
node --env-file=.env chat.mjs
```

El instalador macOS requiere datos, logs, .env y cloudflared ya provisionados; mueve datos al directorio Application Support y registra un LaunchAgent. Revisar el script antes de usarlo en otra máquina. El supervisor necesita la sesión local y acceso a internet.

Las bases SQLite, tokens, configuraciones reales de alertas, logs, medios y respaldos no se publican. Los documentos operativos internos tampoco forman parte de esta versión pública.

## Documentación

- [Arquitectura y operación](docs/architecture.md)
- [Conocimiento público de Glam Homes](Main%20knowledge/Glam%20homes%20public%20knowledge.md)
- [Auditoría de actualización Guesty Open API](Main%20knowledge/Technical%20knowledge/33-guesty-api-update-audit-2026-12-02.md)
- [Guía de Naomi e investigación de venta por mensaje](Main%20knowledge/Technical%20knowledge/35-naomi-sales-research-and-playbook.md)
- [Atención humana, SMS y canales de contacto](Main%20knowledge/Technical%20knowledge/34-human-handoff-and-guest-contact-policy.md)

Las cotizaciones usan POST /quotes; el aviso de retiro de reservation.money no equivale a retirar el esquema de cotizaciones. La integración no cobra tarjetas ni crea reservas automáticamente. El huésped completa la reserva mediante el enlace al booking website.
