import { createClient } from '@supabase/supabase-js'

// Claves públicas: la seguridad la ponen las reglas (RLS) de la base de datos.
const URL = 'https://ehqwraiyvpsfrkjzmldp.supabase.co'
const KEY = 'sb_publishable_pjnDF5_OiZJTXJZY_Fj9wg_826bLVGx'

export const supabase = createClient(URL, KEY)

// Centro con el que trabaja esta instalación de la app
export const CENTRO_SLUG = 'carcaixent'
