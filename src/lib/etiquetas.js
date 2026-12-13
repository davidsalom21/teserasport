// Lo que hoy recepción teclea a mano en Trainingym para que cada usuario
// solo vea las actividades que tiene contratadas.
const NOMBRES = { mensual: 'Mensual', trimestral: 'Trimestral', anual: 'Anual' }
const PACKS = { spinning: 'Spinning', sala: 'Sala', box: 'Box' }

export function etiquetasTrainingym(producto, packs) {
  if (!producto) return []
  const e = [NOMBRES[producto.temporalidad]]
  if (producto.tipo === 'todo_incluido') return [...e, ...Object.values(PACKS)]
  return [...e, ...packs.map(p => PACKS[p] || p)]
}
