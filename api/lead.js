// POST /api/lead -> reenvía las solicitudes de los formularios al flujo de n8n
// "My Selection Travel · Solicitudes de la web" (hoja de Google + email a la agencia).
// La URL del webhook y su clave van en variables de entorno: LEAD_WEBHOOK_URL y LEAD_WEBHOOK_KEY.

const MAX = 8000; // tamaño máximo de una solicitud, en caracteres

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });

  const url = process.env.LEAD_WEBHOOK_URL;
  const key = process.env.LEAD_WEBHOOK_KEY;
  if (!url || !key) return res.status(503).json({ error: 'Formulario sin configurar' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  if (!body || typeof body !== 'object') return res.status(400).json({ error: 'Datos no válidos' });

  // Trampa para bots: campo oculto que una persona nunca rellena.
  if (body.hp) return res.status(200).json({ ok: true });

  const datos = body.datos && typeof body.datos === 'object' ? body.datos : {};
  const clean = {};
  for (const [k, v] of Object.entries(datos).slice(0, 40)) {
    const kk = String(k).slice(0, 80).trim();
    const vv = String(v ?? '').slice(0, 2000).trim();
    if (kk && vv) clean[kk] = vv;
  }
  const tel = Object.entries(clean).find(([k]) => /tel[eé]fono|m[oó]vil/i.test(k));
  if (!tel || tel[1].replace(/\D/g, '').length < 9) return res.status(400).json({ error: 'Falta un teléfono válido' });

  const payload = {
    tipo: String(body.tipo || 'Consulta').slice(0, 60),
    pagina: String(body.pagina || '').slice(0, 300),
    datos: clean,
  };
  if (JSON.stringify(payload).length > MAX) return res.status(413).json({ error: 'Solicitud demasiado larga' });

  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-mst-key': key },
      body: JSON.stringify(payload),
    });
    if (!r.ok) throw new Error(`n8n respondió ${r.status}`);
    const j = await r.json().catch(() => ({}));
    if (!j.ok) throw new Error('n8n no confirmó la solicitud');
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('[lead]', e.message);
    return res.status(502).json({ error: 'No se pudo enviar' });
  }
}
