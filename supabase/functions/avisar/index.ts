// Envía al usuario un correo cuando su solicitud cambia de estado.
// La llama la app después de cada cambio; solo envía una vez por estado.
// Con { pendientes: true } (lo llama la tarea nocturna) envía los avisos de reservas caducadas y de la lista de espera.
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

const fecha = (f: string) => new Date(f + 'T12:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })
const dia = (f: string) => { const d = new Date(f + 'T12:00'); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10) }

function mensaje(estado: string, s: any, centro: string) {
  const motivo = s.motivo_correccion ? `<p style="background:#fdf0e1;padding:12px;border-radius:8px">${esc(s.motivo_correccion)}</p>` : ''
  const actual = s.abono ? `${s.abono.productos.nombre} (${s.abono.productos.temporalidad})` : ''
  const DIAS: Record<string, string> = { lunes: 'lunes', martes: 'martes', miercoles: 'miércoles', jueves: 'jueves', viernes: 'viernes', sabado: 'sábado' }
  const nuevo = (s.tipo === 'curso' || s.tipo === 'baja_curso') && s.grupo
    ? `curso ${s.grupo.nivel} (${(s.dias && s.dias.length ? s.dias : s.grupo.dias).map((d: string) => DIAS[d] || d).join(' y ')} a las ${s.grupo.hora_inicio.slice(0, 5)}) para ${s.personas.nombre}`
    : s.productos ? `${s.productos.nombre} (${s.productos.temporalidad})` : ''
  const ref = s.id.slice(0, 8).toUpperCase()
  const plazo = s.reserva_hasta
    ? `<p style="background:#e3f6f3;padding:12px;border-radius:8px">Tienes la plaza reservada <strong>hasta el ${fecha(s.reserva_hasta)}</strong>. Si no pasas antes, la solicitud se anulará y la plaza quedará libre.</p>`
    : ''

  if (estado === 'anulada') return ['baja', 'baja_curso'].includes(s.tipo) ? {
    asunto: 'Baja anulada',
    cuerpo: `<p>Se ha anulado la baja de <strong>${esc(s.tipo === 'baja' ? actual : nuevo)}</strong>. Todo sigue como antes: no tienes que hacer nada más.</p>`,
  } : {
    asunto: 'Solicitud anulada',
    cuerpo: `<p>Se ha anulado tu solicitud de <strong>${esc(nuevo)}</strong>.${s.tipo === 'curso' ? ' La plaza ha quedado libre.' : ''}</p>
             <p>Si ha sido un error, puedes volver a pedirla desde tu cuenta.</p>`,
  }

  if (estado === 'rechazada' && s.caducada) return {
    asunto: 'Solicitud anulada: no se ha pagado a tiempo',
    cuerpo: `<p>Tu solicitud de <strong>${esc(nuevo)}</strong> se ha anulado porque no se ha pagado ni recogido la pulsera antes del ${fecha(s.reserva_hasta)}.</p>
             <p>La plaza ha quedado libre. Si todavía te interesa, puedes volver a pedirla desde tu cuenta.</p>`,
  }

  if (s.tipo === 'baja') switch (estado) {
    case 'enviada': return {
      asunto: 'Hemos recibido tu petición de baja',
      cuerpo: `<p>Hemos recibido tu petición de baja de <strong>${esc(actual)}</strong>.</p>` + (s.fuera_plazo
        ? `<p>La has pedido después del día límite, así que recepción decidirá si se aplica a este periodo (terminaría el ${fecha(s.abono.fin_periodo)}) o al siguiente (el ${fecha(s.fecha_efecto)}).</p>`
        : `<p>Cuando recepción la confirme, tu abono terminará el <strong>${fecha(s.fecha_efecto)}</strong> y no se te cobrará nada más.</p>`),
    }
    case 'completada': return {
      asunto: 'Baja confirmada',
      cuerpo: `<p>Tu baja de <strong>${esc(actual)}</strong> está confirmada.</p>
               <p>Puedes seguir viniendo hasta el <strong>${fecha(s.fecha_efecto)}</strong>. Después no se te cobrará nada más.</p>
               <p style="color:#7a8d90;font-size:13px">Este correo sirve como resguardo de la baja. Referencia ${ref}, pedida el ${fecha(s.created_at.slice(0, 10))}.</p>`,
    }
  }

  if (s.tipo === 'baja_curso') switch (estado) {
    case 'enviada': return {
      asunto: 'Hemos recibido tu petición de baja del curso',
      cuerpo: `<p>Hemos recibido la baja del <strong>${esc(nuevo)}</strong>.</p>` + (s.fuera_plazo
        ? `<p>La has pedido después del día 15, así que recepción decidirá si termina este trimestre o el siguiente (el ${fecha(s.fecha_efecto)}).</p>`
        : `<p>Cuando recepción la confirme, el último día será el <strong>${fecha(s.fecha_efecto)}</strong> y no se cobrará el trimestre siguiente.</p>`),
    }
    case 'completada': return {
      asunto: 'Baja del curso confirmada',
      cuerpo: `<p>La baja del <strong>${esc(nuevo)}</strong> está confirmada. El último día es el <strong>${fecha(s.fecha_efecto)}</strong>.</p>
               <p style="color:#7a8d90;font-size:13px">Este correo sirve como resguardo de la baja. Referencia ${ref}, pedida el ${fecha(s.created_at.slice(0, 10))}.</p>`,
    }
  }

  if (s.tipo === 'cambio') switch (estado) {
    case 'enviada': return {
      asunto: 'Hemos recibido tu cambio de abono',
      cuerpo: `<p>Has pedido cambiar <strong>${esc(actual)}</strong> por <strong>${esc(nuevo)}</strong> (${euros(s.precio)}).</p>
               <p>Si recepción lo confirma, el nuevo abono empezará el ${fecha(dia(s.fecha_efecto))}.</p>`,
    }
    case 'completada': return {
      asunto: 'Cambio de abono confirmado',
      cuerpo: `<p>Desde el <strong>${fecha(dia(s.fecha_efecto))}</strong> tendrás <strong>${esc(nuevo)}</strong> por ${euros(s.precio)}.</p>
               <p>Hasta entonces sigues con ${esc(actual)}.</p>`,
    }
  }

  if (s.tipo === 'curso' && estado === 'aprobada') return {
    asunto: 'Inscripción al curso aprobada',
    cuerpo: `<p>La inscripción al <strong>${esc(nuevo)}</strong> está aprobada.</p>
             <p>Pasa por recepción a pagar ${euros(s.precio)}.</p>${plazo}
             <p>Empieza el ${fecha(s.inicio_curso)}.</p>`,
  }
  if (s.tipo === 'curso' && estado === 'completada') return {
    asunto: 'Plaza confirmada',
    cuerpo: `<p>La plaza en el <strong>${esc(nuevo)}</strong> está confirmada. ¡Nos vemos en el agua el ${fecha(s.inicio_curso)}!</p>`,
  }

  const abono = s.tipo === 'alta' || s.tipo === 'curso' ? nuevo : s.tipo === 'renovacion' ? `renovación (${nuevo})` : s.tipo === 'cambio' ? `cambio a ${nuevo}` : `baja de ${actual}`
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
               ${plazo}`,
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

async function correo(para: string[], nombre: string, asunto: string, cuerpo: string, centro: string) {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: REMITENTE, to: para, subject: asunto,
      html: plantilla(nombre, cuerpo, centro),
      // Versión solo texto: los filtros de correo desconfían de los mensajes que solo llevan HTML
      text: texto(`Hola, ${nombre}:\n\n${cuerpo}\n\nEntrar: ${WEB}\n\n${centro}`),
    }),
  })
  return r.ok ? null : await r.text()
}


// Avisos de reservas de actividades: plaza que llega de la lista de espera o clase cancelada.
// Solo envía lo que la base de datos ha marcado (aviso_pendiente), una vez.
async function avisosReservas(admin: any) {
  const { data } = await admin.from('reservas')
    .select('id, fecha, aviso_pendiente, clase_id, personas(nombre, email, resp_email, gestionada_por), clases(actividad, hora), centros(nombre)')
    .not('aviso_pendiente', 'is', null).limit(200)
  let enviados = 0
  for (const r of data ?? []) {
    const p: any = r.personas, c: any = r.clases
    let para = [p.email, p.resp_email].filter(Boolean) as string[]
    if (!para.length && p.gestionada_por) {
      const { data: t } = await admin.from('personas').select('email').eq('auth_user_id', p.gestionada_por).maybeSingle()
      if (t?.email) para = [t.email]
    }
    const cuando = `${new Date(r.fecha + 'T12:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })} a las ${c.hora.slice(0, 5)}`
    if (para.length && RESEND) {
      let asunto: string, cuerpo: string
      if (r.aviso_pendiente === 'plaza') {
        asunto = `Tienes plaza en ${c.actividad}`
        cuerpo = `<p>Se ha liberado una plaza y ya tienes sitio en <strong>${esc(c.actividad)}</strong> el ${esc(cuando)}. Estabas en la lista de espera.</p>
          <p>Si al final no puedes ir, anula la reserva desde tu cuenta antes de la clase: quien no avisa y no viene se queda una semana sin poder reservar.</p>`
      } else {
        const { data: sc } = await admin.from('sesiones_canceladas').select('motivo').eq('clase_id', r.clase_id).eq('fecha', r.fecha).maybeSingle()
        asunto = `Se ha cancelado ${c.actividad}`
        cuerpo = `<p>Se ha cancelado la clase de <strong>${esc(c.actividad)}</strong> del ${esc(cuando)}${sc?.motivo ? ` (${esc(sc.motivo)})` : ''}. Tu reserva queda anulada.</p>
          <p>Puedes reservar otra clase desde tu cuenta.</p>`
      }
      const fallo = await correo([...new Set(para)], p.nombre, asunto, cuerpo, r.centros.nombre)
      if (fallo) continue
      enviados++
    }
    await admin.from('reservas').update({ aviso_pendiente: null }).eq('id', r.id)
  }
  return enviados
}

const SELECT = '*, personas(*), productos(nombre, temporalidad), centros(nombre), abono:abonos!solicitudes_abono_id_fkey(fin_periodo, productos(nombre, temporalidad)), grupo:grupos(nivel, codigo, dias, hora_inicio)'

async function enviar(admin: any, s: any) {
  if (s.aviso_estado === s.estado) return { enviado: false, motivo: 'ya avisado' }
  const m = mensaje(s.estado, s, s.centros.nombre)
  if (!m) return { enviado: false, motivo: 'estado sin aviso' }
  const p = s.personas
  const para = [...new Set([p.email, p.resp_email].filter(Boolean))]
  if (!para.length) return { enviado: false, motivo: 'sin correo' }
  if (!RESEND) return { enviado: false, motivo: 'falta RESEND_API_KEY' }
  const fallo = await correo(para, p.nombre, m.asunto, m.cuerpo, s.centros.nombre)
  if (fallo) return { enviado: false, motivo: fallo }
  await admin.from('solicitudes').update({ aviso_estado: s.estado, aviso_at: new Date().toISOString() }).eq('id', s.id)
  return { enviado: true }
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const body = await req.json()
    const admin = createClient(URL, SERVICE)

    // Avisos de reservas caducadas. No necesita sesión: solo envía lo que ya toca enviar, una vez.
    if (body.pendientes) {
      const { data } = await admin.from('solicitudes').select(SELECT)
        .eq('estado', 'rechazada').eq('caducada', true).or('aviso_estado.is.null,aviso_estado.neq.rechazada').limit(100)
      let enviados = 0
      for (const s of data ?? []) if ((await enviar(admin, s)).enviado) enviados++

      // Lista de espera: la tarea nocturna marca a quién avisar cuando queda una plaza libre
      const { data: espera } = await admin.from('lista_espera')
        .select('id, personas(nombre, email, resp_email), grupos(nivel, dias, hora_inicio), centros(nombre)')
        .eq('aviso_pendiente', true).limit(100)
      const DIAS: Record<string, string> = { miercoles: 'miércoles', sabado: 'sábado' }
      let espera_enviados = 0
      for (const e of espera ?? []) {
        const p: any = e.personas, g: any = e.grupos, c: any = e.centros
        const para = [...new Set([p.email, p.resp_email].filter(Boolean))] as string[]
        if (para.length && RESEND) {
          const grupo = `${g.nivel} (${g.dias.map((d: string) => DIAS[d] || d).join(' y ')} a las ${g.hora_inicio.slice(0, 5)})`
          const fallo = await correo(para, p.nombre, 'Se ha liberado una plaza en el curso', `<p>Ha quedado una plaza libre en el grupo <strong>${esc(grupo)}</strong>, en el que estabas en lista de espera.</p>
            <p>Si todavía te interesa, entra en tu cuenta y apúntate. Avisamos por orden de la lista, pero la plaza es para quien se inscriba primero.</p>`, c.nombre)
          if (fallo) continue
          espera_enviados++
        }
        await admin.from('lista_espera').update({ aviso_pendiente: false }).eq('id', e.id)
      }
      const reservas_enviados = await avisosReservas(admin)
      return json({ enviados, pendientes: (data ?? []).length, espera_enviados, reservas_enviados })
    }

    // Reservas de actividades: lo llama la app al anular una reserva o cancelar una clase
    if (body.reservas) return json({ reservas_enviados: await avisosReservas(admin) })

    const { solicitud_id } = body
    const usuario = createClient(URL, ANON, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
    const { data: { user } } = await usuario.auth.getUser()
    if (!user) return json({ error: 'Sin sesión' }, 401)

    const { data: s } = await admin.from('solicitudes').select(SELECT).eq('id', solicitud_id).single()
    if (!s) return json({ error: 'No existe' }, 404)

    const { data: staff } = await admin.from('personal_centro').select('rol')
      .eq('user_id', user.id).eq('centro_id', s.centro_id).maybeSingle()
    if (!staff && s.personas.auth_user_id !== user.id && s.personas.gestionada_por !== user.id) return json({ error: 'No autorizado' }, 403)

    const r = await enviar(admin, s)
    return json(r)
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
})
