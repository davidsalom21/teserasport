import { supabase, avisar } from '../lib/supabase'
import { guardarConsentimientos, guardarAutorizacion } from '../lib/consentimientos'

// Guarda la ficha, crea la solicitud y sube el justificante.
// El precio lo recalcula la base de datos; el que se ve en pantalla es orientativo.
export async function enviarAlta({ catalogo, user, personaId, datos, producto, sel, bono, archivo, cambio = null, renovar = null, familiar = false, relacion = null, dosPlazos = false, opcionales = {}, autorizacion = null }) {
  const ficha = Object.fromEntries(Object.entries(datos).map(([k, v]) => [k, typeof v === 'string' ? v.trim() || null : v]))
  ficha.documento = ficha.documento?.toUpperCase() ?? null
  if (!ficha.tipo_documento || !ficha.documento) ficha.tipo_documento = ficha.documento ? ficha.tipo_documento : null
  ficha.rgpd_aceptado_at = new Date().toISOString()

  let id = personaId
  if (cambio || renovar) {
    // en un cambio o una renovación la ficha no se toca
  } else if (id) {
    const { error } = await supabase.from('personas').update(ficha).eq('id', id)
    if (error) throw traducir(error)
  } else {
    const { data, error } = await supabase.from('personas')
      .insert({ ...ficha, centro_id: catalogo.centro.id,
        ...(familiar ? { gestionada_por: user.id, relacion } : { auth_user_id: user.id }) }).select('id').single()
    if (error) throw traducir(error)
    id = data.id
  }

  const packs = producto.tipo === 'pack' || producto.tipo === 'combinado' ? sel.packs : []
  const { data: sol, error: e1 } = await supabase.from('solicitudes').insert({
    centro_id: catalogo.centro.id, persona_id: id, tipo: cambio ? 'cambio' : renovar ? 'renovacion' : 'alta', abono_id: cambio?.id ?? null,
    producto_id: producto.id, packs, bonificacion_id: bono?.id ?? null, estado: 'borrador', dos_plazos: dosPlazos,
  }).select('id').single()
  if (e1) throw traducir(e1)

  if (archivo) {
    const ext = (archivo.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '')
    const ruta = `${user.id}/${sol.id}/${bono.codigo}.${ext}`
    const { error: e2 } = await supabase.storage.from('justificantes').upload(ruta, archivo, { upsert: true })
    if (e2) throw new Error('No se ha podido subir el justificante. Prueba con otro archivo o más pequeño.')
    const { error: e3 } = await supabase.from('documentos').insert({
      centro_id: catalogo.centro.id, persona_id: id, solicitud_id: sol.id, tipo: bono.codigo, storage_path: ruta,
    })
    if (e3) throw traducir(e3)
  }

  // Casillas y autorización: cada envío deja su registro (quién, cuándo y con qué texto)
  await guardarConsentimientos(id, { inscripcion: true, ...opcionales }, { solicitudId: sol.id })
  if (autorizacion) await guardarAutorizacion(id, autorizacion, { solicitudId: sol.id })

  const { error: e4 } = await supabase.from('solicitudes').update({ estado: 'enviada' }).eq('id', sol.id)
  if (e4) throw traducir(e4)
  avisar(sol.id)
}

function traducir(e) {
  if (e.code === '23505' && /documento/.test(e.message))
    return new Error('Ya hay una ficha con ese DNI en la piscina. Ve a «Mi cuenta» y pulsa «Ya soy abonado» para vincularla.')
  return new Error(e.message)
}
