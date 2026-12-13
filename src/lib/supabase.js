import { createClient } from '@supabase/supabase-js'

// Claves públicas: la seguridad la ponen las reglas (RLS) de la base de datos.
const URL = 'https://ehqwraiyvpsfrkjzmldp.supabase.co'
const KEY = 'sb_publishable_pjnDF5_OiZJTXJZY_Fj9wg_826bLVGx'

export const supabase = createClient(URL, KEY)

// Centro con el que trabaja esta instalación de la app
export const CENTRO_SLUG = 'carcaixent'

// Pide al servidor que avise por correo del estado actual de una solicitud.
// Si falla, no bloquea nada: el usuario siempre puede verlo en su cuenta.
export function avisar(solicitudId) {
  supabase.functions.invoke('avisar', { body: { solicitud_id: solicitudId } })
    .then(({ data, error }) => { if (error || !data?.enviado) console.warn('Aviso por correo:', error || data) })
    .catch(() => {})
}
