// Trae de AquaCurs cuántos alumnos hay en cada grupo y día (sin datos personales)
// y lo suma a las plazas ocupadas de TeseraSport. La llama un cron cada hora.
// No necesita sesión: solo refresca recuentos.
import { createClient } from 'npm:@supabase/supabase-js@2'

const URL = Deno.env.get('SUPABASE_URL')!
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const AQUACURS = Deno.env.get('AQUACURS_URL') ?? 'https://tcgkcpnzwapvivkaleln.supabase.co'
// Clave pública de AquaCurs: solo da acceso a lo que su RLS permite (aquí, la función de recuentos)
const AQUACURS_KEY = Deno.env.get('AQUACURS_KEY') ?? 'sb_publishable_Fj5gXMNwtlckWdNsnnrcpA_2_ldZSiz'
const CENTRO = Deno.env.get('CENTRO_SLUG') ?? 'carcaixent'

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async () => {
  try {
    const r = await fetch(`${AQUACURS}/rest/v1/rpc/ocupacion_grupos`, {
      method: 'POST',
      headers: { apikey: AQUACURS_KEY, 'Content-Type': 'application/json' },
      body: '{}',
    })
    if (!r.ok) return json({ error: `AquaCurs respondió ${r.status}: ${await r.text()}` }, 502)
    const datos = await r.json()
    if (!Array.isArray(datos) || !datos.length) return json({ error: 'AquaCurs no ha devuelto recuentos' }, 502)

    const admin = createClient(URL, SERVICE)
    const { data: centro } = await admin.from('centros').select('id').eq('slug', CENTRO).single()
    const { data: n, error } = await admin.rpc('aplicar_ocupacion_aquacurs', { p_centro: centro!.id, p_datos: datos })
    if (error) return json({ error: error.message }, 500)
    return json({ grupos_actualizados: n, filas: datos.length })
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
})
