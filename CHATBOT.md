# Asistente de chat de myselectiontravel.com

Chat con IA que atiende a los visitantes como una agente de viajes, recomienda viajes del catálogo de Nego y pasa la consulta al equipo ya resumida. Hecho según el briefing de Tea y Alex (diciembre de 2026). Lo lleva Julen.

## Cómo funciona

1. El visitante escribe en el chat (bloque `chatbot:inicio` / `chatbot:fin` de `index.html`). La conversación se guarda solo en su navegador durante la sesión.
2. `api/chat.js` busca en el catálogo los viajes que encajan (`lib/chat-kb.js`), monta las instrucciones (`lib/chat-prompt.js`) y lo manda todo a n8n.
3. n8n, flujo **My Selection Travel · Chatbot web**: pide la respuesta a Gemini 3.5 Flash-Lite (rápido). Si falla o no tiene cupo, contesta Gemini 3.6 Flash. Con la facturación activada se puede poner 3.6 Flash de principal (responde algo mejor; en el plan gratuito tarda 10-15 s).
   Los viajes que recomienda salen también como tarjetas con foto, días y precio «desde».
4. Cuando hay interés, el bot saca un formulario (nombre + email o teléfono, franja para llamar opcional + casilla de privacidad). `api/chat-lead.js` lo envía al flujo **My Selection Travel · Consultas del chatbot**. Ese flujo saca un resumen de una línea, lo guarda en la hoja «Solicitudes web» y manda un email a info@ (PRIORITARIO si es un cliente con un problema).
5. Si algo falla, el flujo **My Selection Travel · Avisos de error del chatbot** avisa a julen@monje.io. Si falla la entrega del chat, la consulta entra por el flujo de los formularios de la web para no perderla.

En las vistas previas de Vercel todo es **modo prueba**: las consultas solo llegan a julen@monje.io y no se escriben en la hoja.

## Dónde se cambia cada cosa

| Qué | Dónde |
|---|---|
| Tono, reglas y datos de la agencia (horario, teléfono, dirección) | `lib/chat-prompt.js` |
| Festivos en los que la oficina está cerrada | `lib/chat-prompt.js` (`FIJOS`) |
| Temas sin país (playa, safari, nieve…) y cómo se buscan viajes | `lib/chat-kb.js` |
| Textos y aspecto del chat | `index.html`, bloque `chatbot:inicio` |
| Modelo de IA | n8n, nodo «Llamar a Gemini» (nombre del modelo en la URL) |
| A quién llega la consulta y cómo es el email | n8n, flujo «Consultas del chatbot», nodo «Montar consulta» |
| Dar o no precios «desde» | Variable `CHAT_PRECIOS` en Vercel (`0` = sin precios) |

Después de cambiar algo, lanzar `npm run chat:test` (ver el propio script para usarlo contra la vista previa).

## Para publicar (cuando Alex dé el OK)

Ya están hechas las variables de Producción en Vercel y el flujo de n8n con su nombre definitivo. Queda:

1. **Facturación de Gemini** activada en Google AI Studio, en el proyecto de la clave que usa n8n (credencial «Google Gemini(PaLM) Api account»), con una alerta de presupuesto de 5 € al mes.
2. **Revisión legal** del apartado «Asistente de chat con inteligencia artificial» de la política de privacidad (en `data.json`).
3. Pasar la rama `julen/chatbot-demo` a `main`.
4. Avisar a la agencia y hacer una consulta real de prueba en myselectiontravel.com: tiene que llegar a info@ y aparecer en la hoja.
5. En n8n, flujo «Chatbot web»: dejar de guardar las ejecuciones correctas (ajustes del flujo, «Save successful production executions» = No), para no acumular conversaciones.
6. En GA4, marcar `generate_lead` (form_type `chatbot_*`) como evento clave.
7. En Vercel, Settings › Deployment Protection, borrar la clave «Demo chatbot…» que se usó para el enlace de la demo.

## Coste

Con unas 5 conversaciones al mes, el coste de Gemini es de céntimos (menos de 1 € al mes). Precios de Google en diciembre de 2026: Gemini 3.6 Flash a 0,75 $ / 3,75 $ por millón de tokens hasta el 31/12/2026 y 1,50 $ / 7,50 $ desde el 1/1/2027.

## Analítica (solo si el visitante acepta las cookies)

`chat_open`, `chat_message`, `chat_quick_reply`, `chat_trip_click`, `chat_teaser_view`, `chat_teaser_click`, `chat_form_view`, `chat_reset` y `generate_lead` con `form_type` `chatbot_viaje`, `chatbot_duda` o `chatbot_problema`.
