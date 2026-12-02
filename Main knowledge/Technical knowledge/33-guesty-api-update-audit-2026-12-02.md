# Auditoría de actualización Open API de Guesty

Fecha: 2 de diciembre de 2026. Alcance: integración Instagram instalada, código de referencia local del call center y SDK/MCP instalado. El correo proporcionado por el propietario motiva esta revisión; no constituye una instrucción para activar cobros o modificar reservas.

## Resultado operativo

No se identificó una dependencia de las funciones retiradas en el flujo activo de Instagram. No fue necesario cambiar ni reiniciar el worker. Se verificó que los cuatro módulos auditados coinciden con sus copias en ejecución: `lib/guesty.mjs`, `lib/quotes.mjs`, `lib/concierge-tools.mjs` y `lib/alternative-dates.mjs`.

| Función actual | Uso comprobado | Resultado |
| --- | --- | --- |
| Catálogo, datos y reglas seguras | GET /listings y /listings/{id}, con selección de campos | No depende de reservation.money ni channelCommission |
| Disponibilidad y fechas alternativas | Listados filtrados y calendario minificado availability-pricing | No usa el exportador iCal |
| Cotizaciones | POST /quotes?applyGuestFacingMerges=true | Ruta vigente; mantiene calendar, terms y blocks sin bypass |
| Importes | rates.ratePlans[].money.money en respuesta de cotización | No confundir con reservation.money de endpoints de reserva retirados |
| Reservas existentes, folios y pagos | No expuestos como herramientas del bot comercial | Sin dependencia activa que migrar |
| Booking website | Enlaces al sitio público con fechas/huéspedes | No se modifica el checkout por este aviso |

La [referencia de cotizaciones](https://open-api-docs.guesty.com/reference/quotesopenapicontroller_create) confirma `/quotes` y recomienda `applyGuestFacingMerges`, ya usado. No sustituir este cálculo por folios de otras reservas: una cotización corresponde a la villa, las fechas y los huéspedes de la solicitud actual.

## Dependencias antiguas detectadas fuera del worker

- `reference/glamhomes/apps/voice-agent/guesty_client.py`: `list_reservations`, `get_reservation` y `reservation_by_code` utilizan `/reservations`.
- `reference/glamhomes/apps/voice-agent/server.py`: `guesty_reservations` utiliza `/reservations`; existen funciones dependientes de esa respuesta.
- SDK `@guestyorg/sdk` instalado, versión fijada 0.2.0-alpha.5: expone operaciones legacy junto a operaciones nuevas. El worker Instagram instancia directamente `GuestyClient`; no llama al MCP para cada respuesta.

No se modificó esta copia histórica ni se actualizó el SDK sin validar compatibilidad. La revisión no confirma el estado del call center que pudiera ejecutarse en otra máquina. Antes de reutilizar esas funciones, migrar búsqueda a `/reservations-v3/search` y consulta por IDs a `/reservations-v3`; adaptar filtros, referencias a huéspedes y respuestas, no hacer solo un reemplazo de texto. Véase la [guía de migración](https://open-api-docs.guesty.com/docs/reservation-migration).

## Mejoras futuras con utilidad para Glam Homes

1. **Atención posterior a la reserva:** lectura de folio e invoice items para explicar cargos de una reserva identificada y autorizada. Implementar una salida limitada a información del huésped; no exponer comisiones, ingresos del propietario ni datos de otras reservas. No está activado.
2. **Actualización por eventos:** al incorporar reservas existentes, usar eventos v2 y recuperar el estado actualizado. Los eventos de folio y pagos son flujos separados. No hay suscripciones nuevas creadas por esta revisión.
3. **Pagos:** mantener el checkout del sitio como experiencia actual. Los nuevos endpoints no implican que el concierge deba cobrar, reembolsar ni recopilar tarjetas por Instagram.

Para folios, usar `fields`, lotes de hasta 200 IDs y comprobar `notFound` incluso con HTTP 200. No interpretar ausencia de registro como saldo cero. Conservar moneda y relación de cada resultado con su reserva. Fuente: [Guest Folio overview](https://open-api-docs.guesty.com/reference/guestfoliocontroller_getfoliooverview).

## Diferencias entre correo y documentación actual

- El correo escribe `settings-snapshots`; la [referencia del endpoint](https://open-api-docs.guesty.com/reference/getguestfoliosettingssnapshots) publica `/guest-folio/settings-snapshot`, en singular. Utilizar la ruta documentada al implementar.
- El correo deja algunas fechas de pagos pendientes; el [changelog del 19 de noviembre](https://open-api-docs.guesty.com/changelog/2026-11-19) indica el 1 de marzo de 2027 para los recursos legacy de pagos de huéspedes. Registrar esa fecha para planificar la migración y confirmar cada recurso antes de activarlo.
- Ese mismo changelog aclara que cambios en `totalPaymentFees` pueden requerir `reservation.payments.updated`; no depender exclusivamente de `guest-folio.updated`.

El aviso de comisiones v2, la tokenización mediante SDK y el cambio iCal a `200/null` quedan registrados como requisitos al incorporar esas funciones. Actualmente ninguna de ellas forma parte del bot.

## Evidencia y límites

- Consulta real de lectura `guesty.mjs check`: autenticación correcta y listado accesible.
- Health local del worker: HTTP 200.
- Seis pruebas existentes de Guesty y cotizaciones aprobadas: caché de token, paginación, alcance de endpoints, catálogo público, totales/moneda/vigencia y respeto del calendario.
- Sin consultas a folios privados, creación de reservas, cobros, cambios de comisiones ni mensajes a huéspedes. No se ejecutó una nueva cotización real ni una prueba de extremo a extremo de Instagram en esta auditoría.
- Pendientes futuros documentados; no se presentan como funciones publicadas.
