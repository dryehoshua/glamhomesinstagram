# Atención humana, SMS doble y tono — 3 de diciembre de 2026

## Problema y corrección

La frase «Quiero comunicarme con un agente» no coincidía con el detector de atención humana. Aunque el huésped insistía, el contador seguía en cero y no se creaba una alerta. Se amplió el reconocimiento en español e inglés conservando las negativas explícitas.

La primera petición permite una sola respuesta útil; la segunda registra la solicitud y genera una alerta SMS para cada destinatario configurado. Después se solicitan únicamente los datos de contacto faltantes. Al recibir nombre y teléfono se envía una actualización vinculada a la misma solicitud. No se exigen detalles comerciales de eventos antes de registrar el escalamiento.

Una pausa de la conversación no borra solicitudes humanas pendientes.

Los datos compartidos como «Nombre, +código de país teléfono» se conservan también fuera de la etapa de captura. La tarjeta automática que Meta puede emitir inmediatamente después no genera una pregunta sobre imágenes, incluso si el flujo ya regresó a idle durante pruebas.

## Canales del huésped y del equipo

- No se indica al huésped que llame directamente a un miembro del equipo ni se publican teléfonos, WhatsApp o correos como sustituto de la solicitud interna.
- Se retiró el teléfono histórico del conocimiento activo y de la respuesta alternativa de handoff.
- Una validación final de texto y tarjetas bloquea datos de contacto externos; las alertas internas conservan el teléfono proporcionado por el huésped para devolverle la llamada.
- La configuración privada mantiene dos destinatarios mexicanos durante pruebas. No se modificaron webhooks ni otros programas del número emisor.
- La confirmación al huésped distingue solicitud registrada, aceptación del aviso y entrega. No se inventa un horario de atención. La entrega SMS no demuestra que una persona lo haya leído.
- Email sigue requiriendo SMTP; su falta de configuración no bloquea la cola SMS.

## Tono

Nota histórica: el tono de este despliegue usaba usted. La guía posterior de Naomi (documento 35) lo sustituye por tú. Se conserva y la identidad de concierge virtual. Se permite un emoji discreto ocasional en bienvenida o descubrimiento de villas. No se usa en reglas, quejas, pagos ni escalamiento. No se prometen excepciones a las reglas para eventos.

## Validación

146 pruebas automatizadas aprobadas. La regresión reproduce dos peticiones idénticas de agente, captura de contacto, alerta a dos destinatarios, actualización de contacto y supresión de la tarjeta automática. También verifica deduplicación y bloqueo de teléfonos/enlaces externos.

Prueba técnica autorizada por el propietario: Twilio confirmó delivered para ambos destinatarios. Se usó una cola de verificación separada y persistente para no alterar el historial de un huésped ni reenviar eventos anteriores. No se enviaron mensajes de prueba a Instagram.

Despliegue con respaldo consistente de SQLite y código, cierre ordenado y reinicio del worker. Salud local y pública HTTP 200, desafío de webhook correcto y archivos de runtime iguales a los revisados. La validación visual de la conversación completa queda para la siguiente prueba del cliente en Instagram.

Se reparó de forma puntual la memoria del caso reportado usando datos explícitos de esa misma conversación: contacto ya compartido y solicitudes humanas no detectadas. No se enviaron alertas retroactivas. Un nuevo pedido de atención podrá continuar sin volver a solicitar esos datos.
