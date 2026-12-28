// POST /api/chat-lead -> consulta recogida por el asistente de la web.
// Manda nombre, contacto y la conversación al flujo de n8n "My Selection Travel · Consultas del
// chatbot", que saca un resumen breve, lo guarda en la hoja de solicitudes y avisa al equipo.
// Fuera de producción (vistas previas de Vercel) se marca como prueba: solo llega un email a
// julen@monje.io y no se escribe en la hoja.
// Variables: CHAT_LEAD_WEBHOOK_URL y CHAT_WEBHOOK_KEY (la misma clave que el chat).

import { enHorario } from '../lib/chat-prompt.js';
import { origenPermitido } from './chat.js';

const ips = new Map();
const MAX_IP_HORA = 10;

async function planB(p) {
  const url = process.env.LEAD_WEBHOOK_URL;
  const key = process.env.LEAD_WEBHOOK_KEY;
  if (!url || !key) return false;
  try {
    const datos = { Nombre: p.nombre, Email: p.email, 'Teléfono': p.telefono, 'Mejor momento para llamar': p.franja, 'Tipo de consulta': p.tipo, 'Conversación': p.conversacion.slice(0, 1900) };
    Object.keys(datos).forEach(k => { if (!datos[k]) delete datos[k]; });
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-mst-key': key }, body: JSON.stringify({ tipo: p.tipo === 'problema' ? 'PRIORITARIO · Chat web' : 'Chat web', pagina: p.pagina, datos }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.ok) { console.warn('[chat-lead] consulta enviada por el plan B'); return true; }
  } catch (e) { console.error('[chat-lead] plan B', e.message); }
  return false;
}

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });

  if (!origenPermitido(req)) return res.status(403).json({ error: 'Origen no permitido' });

  const url = process.env.CHAT_LEAD_WEBHOOK_URL;
  const key = process.env.CHAT_WEBHOOK_KEY;
  if (!url || !key) return res.status(503).json({ error: 'Formulario sin configurar' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  if (!body || typeof body !== 'object') return res.status(400).json({ error: 'Datos no válidos' });

  // Trampa para bots: campo oculto que una persona nunca rellena.
  if (body.hp) return res.status(200).json({ ok: true });

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';
  const ahora = Date.now(); const e = ips.get(ip);
  if (!e || ahora - e.t > 3600e3) ips.set(ip, { t: ahora, n: 1 }); else if (++e.n > MAX_IP_HORA) return res.status(429).json({ error: 'Demasiadas solicitudes' });

  const txt = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, n);
  const nombre = txt(body.nombre, 80);
  const email = txt(body.email, 120).toLowerCase();
  const telefono = txt(body.telefono, 25);
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
  const telOk = telefono.replace(/\D/g, '').length >= 9;
  if (!nombre) return res.status(400).json({ error: 'Falta el nombre' });
  if (!emailOk && !telOk) return res.status(400).json({ error: 'Falta un email o un teléfono válido' });
  if (body.consentimiento !== true) return res.status(400).json({ error: 'Falta el consentimiento' });

  const historial = (Array.isArray(body.historial) ? body.historial : [])
    .filter(m => m && (m.r === 'u' || m.r === 'b') && typeof m.t === 'string').slice(-30);
  const conversacion = historial.map(m => (m.r === 'u' ? 'Cliente: ' : 'Asistente: ') + m.t.slice(0, 1500)).join('\n').slice(0, 20000);

  const payload = {
    tipo: ['viaje', 'duda', 'problema'].includes(body.tipo) ? body.tipo : 'viaje',
    nombre,
    email: emailOk ? email : '',
    telefono: telOk ? telefono : '',
    franja: ['Por la mañana', 'Por la tarde', 'Morning', 'Afternoon'].includes(body.franja) ? body.franja : '',
    idioma: body.idioma === 'en' ? 'en' : 'es',
    pagina: txt(body.pagina, 300),
    conversacion,
    fuera_de_horario: !enHorario(),
    prueba: process.env.VERCEL_ENV !== 'production',
  };

  try {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 20000);
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-mst-key': key }, body: JSON.stringify(payload), signal: ac.signal });
    clearTimeout(t);
    if (!r.ok) throw new Error(`n8n respondió ${r.status}`);
    const j = await r.json().catch(() => ({}));
    if (!j.ok) throw new Error('n8n no confirmó la consulta');
    return res.status(200).json({ ok: true, prueba: payload.prueba, fueraDeHorario: payload.fuera_de_horario });
  } catch (err) {
    console.error('[chat-lead]', err.message);
    // Plan B: si falla el flujo del chat, la consulta entra por el flujo de los formularios de la web
    // (misma hoja y mismo email a la agencia), sin resumen automático pero sin perderla.
    if (!payload.prueba && await planB(payload)) return res.status(200).json({ ok: true, prueba: false, fueraDeHorario: payload.fuera_de_horario });
    return res.status(502).json({ error: 'No se pudo enviar' });
  }
}
