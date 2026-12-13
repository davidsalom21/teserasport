// Envía al usuario un correo cuando su solicitud cambia de estado.
// La llama la app después de cada cambio; solo envía una vez por estado.
import { createClient } from 'npm:@supabase/supabase-js@2'

const URL = Deno.env.get('SUPABASE_URL')!
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const RESEND = Deno.env.get('RESEND_API_KEY')
const REMITENTE = Deno.env.get('AVISOS_REMITENTE') ?? 'TeseraSport <avisos@teserasport.com>'
const WEB = Deno.env.get('WEB_URL') ?? 'https://www.teserasport.com'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const euros = (n: number) => Number(n).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))

function mensaje(estado: string, s: any, centro: string) {
  const abono = `${s.productos.nombre} (${s.productos.temporalidad})`
  const motivo = s.motivo_correccion ? `<p style="background:#fdf0e1;padding:12px;border-radius:8px">${esc(s.motivo_correccion)}</p>` : ''
  switch (estado) {
    case 'enviada': return {
      asunto: 'Hemos recibido tu solicitud',
      cuerpo: `<p>Hemos recibido tu solicitud de <strong>${esc(abono)}</strong> por ${euros(s.precio)}.</p>
               <p>Recepción la revisará y te avisaremos por correo.</p>`,
    }
    case 'aprobada': return {
      asunto: 'Tu solicitud está aprobada',
      cuerpo: `<p>Tu solicitud de <strong>${esc(abono)}</strong> está aprobada.</p>
               <p>Pasa por recepción con tu DNI: pagas ${euros(s.precio)} con tarjeta o domiciliación y te damos la pulsera.</p>
               <p>La plaza queda reservada cuando se paga.</p>`,
    }
    case 'requiere_correccion': return {
      asunto: 'Tienes que corregir tu solicitud',
      cuerpo: `<p>Recepción ha revisado tu solicitud de <strong>${esc(abono)}</strong> y necesita que corrijas algo:</p>${motivo}
               <p>Entra en tu cuenta para corregirlo y reenviarla.</p>`,
    }
    case 'rechazada': return {
      asunto: 'Tu solicitud no se ha aprobado',
      cuerpo: `<p>Tu solicitud de <strong>${esc(abono)}</strong> no se ha aprobado.</p>${motivo}
               <p>Si tienes dudas, pregunta en recepción.</p>`,
    }
    default: return null
  }
}

const texto = (h: string) => h.replace(/<\/p>/g, '\n\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim()

function plantilla(nombre: string, cuerpo: string, centro: string) {
  return `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:520px;margin:auto;color:#0e3b43">
    <div style="background:#0e3b43;color:#fff;padding:16px 20px;border-radius:12px 12px 0 0;font-weight:700">TeseraSport</div>
    <div style="border:1px solid #e4e0d6;border-top:0;padding:20px;border-radius:0 0 12px 12px;line-height:1.5">
      <p>Hola, ${esc(nombre)}:</p>${cuerpo}
      <p><a href="${WEB}" style="display:inline-block;background:#0e3b43;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none">Ver mi solicitud</a></p>
      <p style="color:#7a8d90;font-size:13px">${esc(centro)}</p>
    </div></div>`
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const { solicitud_id } = await req.json()
    const usuario = createClient(URL, ANON, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
    const { data: { user } } = await usuario.auth.getUser()
    if (!user) return json({ error: 'Sin sesión' }, 401)

    const admin = createClient(URL, SERVICE)
    const { data: s } = await admin.from('solicitudes')
      .select('*, personas(*), productos(nombre, temporalidad), centros(nombre)').eq('id', solicitud_id).single()
    if (!s) return json({ error: 'No existe' }, 404)

    const { data: staff } = await admin.from('personal_centro').select('rol')
      .eq('user_id', user.id).eq('centro_id', s.centro_id).maybeSingle()
    if (!staff && s.personas.auth_user_id !== user.id) return json({ error: 'No autorizado' }, 403)

    if (s.aviso_estado === s.estado) return json({ enviado: false, motivo: 'ya avisado' })
    const m = mensaje(s.estado, s, s.centros.nombre)
    if (!m) return json({ enviado: false, motivo: 'estado sin aviso' })

    const p = s.personas
    const para = [p.email, p.resp_email].filter(Boolean)
    if (!para.length) return json({ enviado: false, motivo: 'sin correo' })
    if (!RESEND) return json({ enviado: false, motivo: 'falta RESEND_API_KEY' })

    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: REMITENTE, to: para, subject: m.asunto,
        html: plantilla(p.nombre, m.cuerpo, s.centros.nombre),
        // Versión solo texto: los filtros de correo desconfían de los mensajes que solo llevan HTML
        text: texto(`Hola, ${p.nombre}:\n\n${m.cuerpo}\n\nVer mi solicitud: ${WEB}\n\n${s.centros.nombre}`),
      }),
    })
    if (!r.ok) return json({ enviado: false, motivo: await r.text() }, 502)

    await admin.from('solicitudes').update({ aviso_estado: s.estado, aviso_at: new Date().toISOString() }).eq('id', s.id)
    return json({ enviado: true })
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
})
