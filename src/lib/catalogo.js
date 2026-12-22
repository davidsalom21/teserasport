import { supabase, CENTRO_SLUG } from './supabase'

export const TEMPORALIDADES = [
  { id: 'mensual', nombre: 'Mensual' },
  { id: 'trimestral', nombre: 'Trimestral' },
  { id: 'anual', nombre: 'Anual' },
]

export const MODALIDADES = [
  { id: 'general', nombre: 'Horario completo', detalle: 'Todos los días, todo el horario' },
  { id: 'matinal', nombre: 'Matinal', detalle: 'Salir antes de las 17:00' },
  { id: 'fin_semana', nombre: 'Fin de semana', detalle: 'Viernes, sábado y domingo' },
  { id: 'familiar_2', nombre: 'Familiar (2.º miembro)', detalle: 'Mismo domicilio que otro abonado' },
  { id: 'familiar_3', nombre: 'Familiar (3.º y siguientes)', detalle: 'Mismo domicilio que otros dos abonados' },
]

const ORDEN_USOS = ['piscina', 'gimnasio', 'balneario']

export async function cargarCatalogo() {
  const { data: centro, error } = await supabase.from('centros').select('*').eq('slug', CENTRO_SLUG).single()
  if (error) throw error
  const [temp, serv, prod, bonos] = await Promise.all([
    supabase.from('temporadas').select('*').eq('centro_id', centro.id).order('inicio'),
    supabase.from('servicios').select('*').eq('centro_id', centro.id),
    supabase.from('productos').select('*').eq('centro_id', centro.id).eq('activo', true),
    supabase.from('bonificaciones').select('*').eq('centro_id', centro.id).eq('activa', true),
  ])
  for (const r of [temp, serv, prod, bonos]) if (r.error) throw r.error
  const temporada = temp.data.find(t => t.activa)
  if (!temporada) throw new Error('No hay ninguna temporada activa')
  // Temporada siguiente (recepción la ve aunque no esté publicada; las familias, solo publicada)
  const sig = temp.data.find(t => t.inicio > temporada.inicio)
  return {
    centro,
    temporada,
    servicios: serv.data,
    productos: prod.data.filter(p => p.temporada_id === temporada.id),
    bonificaciones: bonos.data.filter(b => b.temporada_id === temporada.id),
    proxima: sig ? {
      temporada: sig,
      productos: prod.data.filter(p => p.temporada_id === sig.id),
      bonificaciones: bonos.data.filter(b => b.temporada_id === sig.id),
    } : null,
  }
}

// Fase de la temporada siguiente para las familias: null, 'renovacion' (solo los que ya están) o 'abierta'
export function faseProxima(catalogo, hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })) {
  const t = catalogo.proxima?.temporada
  if (!t || !t.publicada || !t.renovacion_desde || hoy < t.renovacion_desde) return null
  return t.apertura_general && hoy >= t.apertura_general ? 'abierta' : 'renovacion'
}

// Productos de siempre (sin los que solo valen ciertos meses o solo para abonados)
export const normales = productos => productos.filter(p => !p.meses && !p.requiere_abono)

// Lo que se paga al empezar (misma regla que privado.importe_inicial en la base de datos).
// tipo: 'alta', 'renovacion', 'cambio' o 'curso'; inicio: 'AAAA-MM-DD'
export function importeInicial(precio, temporalidad, tipo, inicio, dosPlazos = false) {
  if (precio == null) return { importe: null, nota: null }
  if (dosPlazos) return { importe: Math.round(precio * 50) / 100, nota: 'Primer plazo: la otra mitad, antes del 30 de noviembre' }
  if (tipo === 'alta') {
    const [y, m, d] = inicio.split('-').map(Number)
    if (temporalidad === 'mensual' && d >= 16) return { importe: Math.round(precio * 50) / 100, nota: 'Alta a partir del día 16: este mes se paga el 50 %' }
    if (temporalidad === 'trimestral') {
      const finMes = m <= 3 ? 3 : m <= 7 ? 7 : 12
      const meses = finMes - m + 1
      if (meses < 3) return { importe: Math.round(precio * meses / 3 * 100) / 100, nota: `Trimestre ya empezado: se cobran ${meses} de 3 meses` }
    }
  }
  return { importe: Number(precio), nota: null }
}

// ¿Se puede pagar en dos plazos? Solo lo anual que empieza hasta el 30 de noviembre
export const admiteDosPlazos = (temporalidad, inicio, temporadaInicio) =>
  temporalidad === 'anual' && inicio <= `${temporadaInicio.slice(0, 4)}-11-30`

const mismaLista = (a, b) => a.length === b.length && a.every((x, i) => x === b[i])

// Traduce lo que elige el usuario a un producto del catálogo (o null si no existe)
export function elegirProducto(productos, sel, hoy = new Date()) {
  const { temporalidad, todoIncluido } = sel
  if (todoIncluido) {
    // En septiembre y julio, el «todo incluido» mensual tiene un precio especial (ordenanza)
    const mes = hoy.getMonth() + 1
    const especial = temporalidad === 'mensual' &&
      productos.find(p => p.tipo === 'todo_incluido' && p.temporalidad === 'mensual' && !p.requiere_abono && p.meses?.includes(mes))
    return especial || normales(productos).find(p => p.tipo === 'todo_incluido' && p.temporalidad === temporalidad) || null
  }
  productos = normales(productos)

  const usos = sel.piscina ? ORDEN_USOS.filter(u => u === 'piscina' || sel[u]) : []
  const n = sel.packs.length
  if (!usos.length && !n) return null
  const tipo = !usos.length ? 'pack' : n ? 'combinado' : 'abono'
  const modalidad = tipo === 'pack' ? 'general' : sel.modalidad
  return productos.find(p =>
    p.tipo === tipo && p.temporalidad === temporalidad && p.modalidad === modalidad &&
    p.num_packs === (tipo === 'abono' ? 0 : n) && mismaLista(p.usos_libres, usos)
  ) || null
}

// Misma regla que la función precio_final de la base de datos (el servidor la recalcula al enviar)
export function precioFinal(producto, bono, productos) {
  if (!producto) return null
  if (!bono) return Number(producto.precio)
  const base = bono.base === 'total'
    ? Number(producto.precio)
    : Number(productos.find(p => p.tipo === 'abono' && p.modalidad === 'general' &&
        p.temporalidad === producto.temporalidad && mismaLista(p.usos_libres, ['piscina']))?.precio || 0)
  return Math.round((Number(producto.precio) - base * bono.porcentaje / 100) * 100) / 100
}

// Bonificaciones que puede pedir esta persona para este producto
export function bonosPosibles(producto, bonificaciones, edad) {
  if (!producto || producto.modalidad !== 'general' || !['abono', 'combinado'].includes(producto.tipo)) return []
  return bonificaciones.filter(b => {
    if (!b.temporalidades.includes(producto.temporalidad)) return false
    if (b.codigo === 'colectivo') return false                 // se tramita a través de la entidad
    if (b.codigo === 'menor_30') return edad != null && edad < 30
    if (b.codigo === 'jubilado') return edad != null && edad >= 60
    return true
  })
}

// La bonificación por edad se comprueba con el DNI al recoger la pulsera: no pide archivo
export const necesitaArchivo = bono => !!bono && bono.codigo !== 'menor_30'

export function edadEn(fechaNacimiento, fecha = new Date()) {
  if (!fechaNacimiento) return null
  const n = new Date(fechaNacimiento)
  let e = fecha.getFullYear() - n.getFullYear()
  const m = fecha.getMonth() - n.getMonth()
  if (m < 0 || (m === 0 && fecha.getDate() < n.getDate())) e--
  return e
}

export const euros = n => n == null ? '—' :
  Number(n).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })

// Último día pagado del periodo (igual que fin_periodo en la base de datos)
export function finPeriodo(temporalidad, fecha = new Date()) {
  const y = fecha.getFullYear(), m = fecha.getMonth() + 1
  const d = (yy, mm, dd) => `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
  if (temporalidad === 'mensual') return d(y, m, new Date(y, m, 0).getDate())
  if (temporalidad === 'trimestral') return m <= 3 ? d(y, 3, 31) : m <= 7 ? d(y, 7, 31) : d(y, 12, 31)
  return m >= 8 ? d(y + 1, 7, 31) : d(y, 7, 31)
}

export const fecha = f => f ? new Date(f + (f.length === 10 ? 'T12:00' : '')).toLocaleDateString('es-ES') : '—'
