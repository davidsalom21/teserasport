// Utilidades de las reservas de actividades
export const PACKS = { sala: 'Sala', box: 'Box', spinning: 'Spinning' }

export const hoyMadrid = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })

export function sumarDias(fecha, n) {
  const d = new Date(fecha + 'T12:00')
  d.setDate(d.getDate() + n)
  return d.toLocaleDateString('sv-SE')
}

export const diaLargo = f => new Date(f + 'T12:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })
export const diaCorto = f => new Date(f + 'T12:00').toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric' })

export function nombreDia(f, hoy = hoyMadrid()) {
  if (f === hoy) return 'Hoy'
  if (f === sumarDias(hoy, 1)) return 'Mañana'
  const t = new Date(f + 'T12:00').toLocaleDateString('es-ES', { weekday: 'long' })
  return t.charAt(0).toUpperCase() + t.slice(1)
}

export const hora = h => h?.slice(0, 5)
export const libres = s => Math.max(0, s.aforo - s.reservadas)

export const ESTADO_RESERVA = {
  reservada: 'Reservada', espera: 'En lista de espera', asistio: 'Vino', falta: 'No vino', cancelada: 'Anulada',
}
