export const DIAS = { lunes: 'Lunes', martes: 'Martes', miercoles: 'Miércoles', jueves: 'Jueves', viernes: 'Viernes', sabado: 'Sábado' }
export const diasTexto = dias => dias.map(d => DIAS[d] || d).join(' y ')
export const hora = h => h?.slice(0, 5)
export const grupoTexto = g => `${diasTexto(g.dias)} · ${hora(g.hora_inicio)}–${hora(g.hora_fin)}`

// Edad en meses cumplida a 1 de octubre del inicio de la temporada (criterio de los cursos)
export function mesesA1Oct(fechaNacimiento, temporada) {
  if (!fechaNacimiento) return null
  const ref = new Date(Number(temporada.inicio.slice(0, 4)), 9, 1)
  const n = new Date(fechaNacimiento + 'T12:00')
  let m = (ref.getFullYear() - n.getFullYear()) * 12 + ref.getMonth() - n.getMonth()
  if (ref.getDate() < n.getDate()) m--
  return m
}

export const edadTexto = m => m == null ? '' : m < 24 ? `${m} meses` : `${Math.floor(m / 12)} años${m % 12 ? ` y ${m % 12} meses` : ''}`

// Primer día del siguiente trimestre de cursos (oct–dic, ene–mar, abr–jun)
export function siguienteTrimestre(hoy = new Date()) {
  const y = hoy.getFullYear(), m = hoy.getMonth() + 1
  if (m <= 3) return `${y}-04-01`
  if (m <= 6) return `${y}-10-01`
  if (m <= 9) return `${y}-10-01`
  return `${y + 1}-01-01`
}

// El grupo tal como lo hace esta persona: si va un solo día, ese día y anual
export const conDias = (g, dias, temporalidad) => g && dias && dias.length
  ? { ...g, dias, temporalidad: temporalidad || 'anual' } : g
