# Web de My Selection Travel (myselectiontravel.com)

Web en producción. Todo lo que llega a `main` se publica solo en myselectiontravel.com en 1-2 minutos (Vercel).

## Quién toca qué
- **Alina (diseño)**: textos de diseño, imágenes, estilos, maquetación y rutas/mapas de los viajes. Puede publicar sola.
- **Julen**: conexión con Nego, formularios, redirecciones y configuración.

## Cómo publicar un cambio (para Alina)
1. Haz el cambio en una rama nueva (por ejemplo `alina/fotos-japon`) y súbela.
2. Vercel crea una vista previa de esa rama. Ábrela (proyecto `myselectiontravel-web` en Vercel, pestaña Deployments) y revisa la página que has cambiado y la portada.
3. Si se ve bien, pasa la rama a `main` (merge) y súbela. No hace falta abrir pull request ni pedir permiso a nadie.
4. A los 2 minutos, comprueba myselectiontravel.com.
5. Si algo se ha roto: en Vercel > Deployments, en el despliegue anterior, "Instant Rollback". Y avisa a Julen.

## Qué puede publicar Alina sin preguntar
Todo `index.html` y `data.json` (diseño, textos, imágenes, rutas y mapas, y también cómo se asignan los viajes de Nego a países/regiones en `negoMerge`, `NEGO_ALIAS`, `NEGO_FIX`), siempre que pase las comprobaciones de abajo. Después de publicar, deja un mensaje en ClickUp a Julen con qué has cambiado (aviso, no permiso).

## Lo único que no se toca sin Julen
- `api/`, `lib/`, `middleware.js`, `vercel.json`, `package.json`: la descarga de Nego, el envío de formularios, las redirecciones de la web antigua y el 404 de los viajes que ya no existen.
- En `index.html`, la función `lead(` (envío de formularios).
- En `index.html`, el bloque entre `<!-- chatbot:inicio -->` y `<!-- chatbot:fin -->` (asistente de chat). Sus instrucciones y datos de la agencia están en `lib/chat-prompt.js`. Cómo funciona y cómo se publica: `CHATBOT.md`.
- Los viajes (precios, días, itinerarios) **no se editan a mano**: vienen de Nego cada noche. Si un dato de un viaje está mal, se corrige en Nego.

## Si tocas cómo se asignan los viajes a países (negoMerge)
Antes de pasar a main, saca la lista de viajes que cambian de país respecto a producción y comprueba que solo cambian los que querías. Ponla en el mensaje a Julen.

## Antes de pasar a main
- Abre la consola del navegador en la vista previa: sin errores en rojo.
- Prueba la portada, un país (`/destinos/japon/`) y un viaje (`/viajes/...`).
- No borres ni cambies las rutas (URLs) de las páginas: hay redirecciones de la web antigua que dependen de ellas.
