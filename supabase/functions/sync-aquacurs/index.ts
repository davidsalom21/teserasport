// Sincronización con AquaCurs. La llama un cron cada hora. No necesita sesión.
// 1) Cuántos alumnos hay en cada grupo y día (sin datos personales) → plazas ocupadas.
// 2) Nivel recomendado que ha enviado coordinación (con clave secreta) → renovación de junio.
// 3) Si la conexión está encendida: manda a AquaCurs las altas, cambios y bajas pendientes,
//    y trae los avisos de baja de los monitores y los cambios de grupo de coordinación.
import { createClient } from 'npm:@supabase/supabase-js@2'

const URL = Deno.env.get('SUPABASE_URL')!
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const AQUACURS = Deno.env.get('AQUACURS_URL') ?? 'https://tcgkcpnzwapvivkaleln.supabase.co'
// Clave pública de AquaCurs: solo da acceso a lo que su RLS permite
const AQUACURS_KEY = Deno.env.get('AQUACURS_KEY') ?? 'sb_publishable_Fj5gXMNwtlckWdNsnnrcpA_2_ldZSiz'
const CENTRO = Deno.env.get('CENTRO_SLUG') ?? 'carcaixent'

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } })

async function rpcAquacurs(nombre: string, body: unknown) {
  const r = await fetch(`${AQUACURS}/rest/v1/rpc/${nombre}`, {
    method: 'POST',
    headers: { apikey: AQUACURS_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!r.ok) throw new Error(`AquaCurs (${nombre}) respondió ${r.status}: ${await r.text()}`)
  return r.json()
}

Deno.serve(async () => {
  const admin = createClient(URL, SERVICE)
  const { data: centro } = await admin.from('centros').select('id, aquacurs_conexion, aquacurs_avisos_at').eq('slug', CENTRO).single()
  const res: Record<string, unknown> = {}

  try {
    const datos = await rpcAquacurs('ocupacion_grupos', {})
    if (!Array.isArray(datos) || !datos.length) throw new Error('AquaCurs no ha devuelto recuentos')
    const { data: n, error } = await admin.rpc('aplicar_ocupacion_aquacurs', { p_centro: centro!.id, p_datos: datos })
    if (error) throw error
    res.plazas = { grupos_actualizados: n, filas: datos.length }
  } catch (e) {
    res.plazas_error = String(e instanceof Error ? e.message : e)
  }

  try {
    const { data: clave, error: e1 } = await admin.rpc('clave_aquacurs')
    if (e1 || !clave) throw new Error('Falta la clave de AquaCurs')
    const niveles = await rpcAquacurs('nivells_per_teserasport', { p_clau: clave })
    if (!Array.isArray(niveles)) throw new Error('Respuesta de niveles no válida')
    // Si coordinación aún no ha enviado nada, no se borra lo que hubiera
    if (niveles.length) {
      const { data, error } = await admin.rpc('aplicar_niveles_aquacurs', { p_centro: centro!.id, p_datos: niveles })
      if (error) throw error
      res.niveles = data
    } else res.niveles = 'sin niveles enviados'
  } catch (e) {
    res.niveles_error = String(e instanceof Error ? e.message : e)
  }

  if (centro!.aquacurs_conexion) {
    try {
      const { data: clave } = await admin.rpc('clave_aquacurs')
      // Altas, cambios y bajas: hasta 5 lotes de 200 por pasada
      const envio = { enviados: 0, errores: 0 }
      for (let vuelta = 0; vuelta < 5; vuelta++) {
        const hasta = new Date().toISOString()
        const { data: lote, error } = await admin.rpc('aquacurs_lote', { p_centro: centro!.id, p_limite: 200 })
        if (error) throw error
        if (!lote?.length) break
        const resp = await rpcAquacurs('teserasport_sincronitzar', { p_clau: clave, p_alumnes: lote })
        const { data: c, error: e2 } = await admin.rpc('aquacurs_confirmar', { p_centro: centro!.id, p_res: resp, p_hasta: hasta })
        if (e2) throw e2
        envio.enviados += c.enviados; envio.errores += c.errores
        if (lote.length < 200 || c.enviados === 0) break
      }
      res.envio = envio
    } catch (e) {
      res.envio_error = String(e instanceof Error ? e.message : e)
    }
    try {
      const { data: clave } = await admin.rpc('clave_aquacurs')
      const hasta = new Date().toISOString()
      // 5 minutos de margen por si los relojes no coinciden; los repetidos se descartan
      const des = centro!.aquacurs_avisos_at ? new Date(new Date(centro!.aquacurs_avisos_at).getTime() - 5 * 60000).toISOString() : null
      const datos = await rpcAquacurs('avisos_per_teserasport', { p_clau: clave, p_des: des })
      const { data, error } = await admin.rpc('aplicar_avisos_aquacurs', { p_centro: centro!.id, p_datos: datos, p_hasta: hasta })
      if (error) throw error
      res.avisos = data
    } catch (e) {
      res.avisos_error = String(e instanceof Error ? e.message : e)
    }
  } else res.conexion = 'apagada'

  return json(res, res.plazas_error && res.niveles_error ? 500 : 200)
})
