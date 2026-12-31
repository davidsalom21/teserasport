// Carga inicial: trae de AquaCurs los alumnos actuales y los pasa a TeseraSport.
// Solo un administrador (se comprueba en la base de datos con su sesión).
// { aplicar: false } → solo el resumen. { aplicar: true } → crea fichas y cursos, enciende la conexión
// y lanza una sincronización para que AquaCurs marque a esos alumnos como de TeseraSport.
import { createClient } from 'npm:@supabase/supabase-js@2'

const URL = Deno.env.get('SUPABASE_URL')!
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!
const AQUACURS = Deno.env.get('AQUACURS_URL') ?? 'https://tcgkcpnzwapvivkaleln.supabase.co'
const AQUACURS_KEY = Deno.env.get('AQUACURS_KEY') ?? 'sb_publishable_Fj5gXMNwtlckWdNsnnrcpA_2_ldZSiz'
const CENTRO = Deno.env.get('CENTRO_SLUG') ?? 'carcaixent'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const auth = req.headers.get('Authorization') ?? ''
    if (!auth.startsWith('Bearer ')) return json({ error: 'Hay que entrar con tu cuenta' }, 401)
    const { aplicar = false } = await req.json().catch(() => ({}))
    const usuario = createClient(URL, ANON, { global: { headers: { Authorization: auth } } })
    const admin = createClient(URL, SERVICE)

    const { data: centro } = await admin.from('centros').select('id').eq('slug', CENTRO).single()
    const { data: esAdmin } = await usuario.rpc('soy_admin', { p_centro: centro!.id })
    if (!esAdmin) return json({ error: 'Solo un administrador puede hacer la carga inicial' }, 403)

    const { data: clave, error: e1 } = await admin.rpc('clave_aquacurs')
    if (e1 || !clave) throw new Error('Falta la clave de AquaCurs')
    const r = await fetch(`${AQUACURS}/rest/v1/rpc/alumnes_per_teserasport`, {
      method: 'POST', headers: { apikey: AQUACURS_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_clau: clave }),
    })
    if (!r.ok) throw new Error(`AquaCurs respondió ${r.status}: ${await r.text()}`)
    const alumnos = await r.json()

    const { data: res, error } = await usuario.rpc('carga_inicial_aquacurs', { p_centro: centro!.id, p_datos: alumnos, p_aplicar: !!aplicar })
    if (error) throw error

    if (aplicar) {
      const { error: e2 } = await usuario.rpc('conexion_aquacurs', { p_centro: centro!.id, p_activa: true })
      if (e2) throw e2
      // Que AquaCurs se entere ya (si no, lo hará el cron en 15 minutos)
      const s = await fetch(`${URL}/functions/v1/sync-aquacurs`, { method: 'POST', headers: { Authorization: `Bearer ${SERVICE}` } })
      res.sincronizacion = s.ok ? await s.json() : `error ${s.status}`
    }
    return json(res)
  } catch (e) {
    return json({ error: String(e instanceof Error ? e.message : e) }, 500)
  }
})
