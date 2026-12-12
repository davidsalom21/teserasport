import { TEMPORALIDADES, MODALIDADES, elegirProducto, euros } from '../lib/catalogo'

const USOS = [
  { id: 'gimnasio', nombre: 'Gimnasio' },
  { id: 'balneario', nombre: 'Balneario' },
]

export default function PasoAbono({ sel, setSel, catalogo, producto }) {
  const { productos, servicios } = catalogo
  const packs = servicios.filter(s => s.tipo === 'actividad')
  const cambiar = cambios => setSel(s => ({ ...s, ...cambios }))
  const todo = productos.find(p => p.tipo === 'todo_incluido' && p.temporalidad === sel.temporalidad)

  function alternarPack(codigo) {
    const ya = sel.packs.includes(codigo)
    cambiar({ packs: ya ? sel.packs.filter(p => p !== codigo) : [...sel.packs, codigo] })
  }

  const sinCombinacion = !sel.todoIncluido && !producto && (sel.piscina || sel.packs.length)
  const convieneTodo = !sel.todoIncluido && producto && todo && Number(producto.precio) >= Number(todo.precio)

  return (
    <section>
      <h1>Elige tu abono</h1>

      <h2>¿Cada cuánto quieres pagar?</h2>
      <div className="segmentos">
        {TEMPORALIDADES.map(t => {
          const p = elegirProducto(productos, { ...sel, temporalidad: t.id })
          return (
            <button key={t.id} className={sel.temporalidad === t.id ? 'activo' : ''} onClick={() => cambiar({ temporalidad: t.id })}>
              {t.nombre}<small>{p ? euros(p.precio) : '—'}</small>
            </button>
          )
        })}
      </div>
      <p className="nota">
        {sel.temporalidad === 'trimestral' && 'Trimestres: septiembre–diciembre, enero–marzo y abril–julio.'}
        {sel.temporalidad === 'anual' && 'De septiembre a julio. Se puede pagar en dos plazos.'}
        {sel.temporalidad === 'mensual' && 'Si te das de alta a partir del día 16, pagas la mitad del primer mes.'}
      </p>

      <div className="opciones-grandes">
        <button className={`opcion ${!sel.todoIncluido ? 'activa' : ''}`} onClick={() => cambiar({ todoIncluido: false })}>
          <strong>A mi medida</strong><span>Elige instalaciones y actividades</span>
        </button>
        <button className={`opcion ${sel.todoIncluido ? 'activa' : ''}`} onClick={() => cambiar({ todoIncluido: true })}>
          <strong>Todo incluido</strong><span>Todo, también septiembre y julio · {euros(todo?.precio)}</span>
        </button>
      </div>

      {!sel.todoIncluido && <>
        <h2>Uso libre</h2>
        <label className="interruptor">
          <input type="checkbox" checked={sel.piscina}
            onChange={e => cambiar({ piscina: e.target.checked, ...(e.target.checked ? {} : { gimnasio: false, balneario: false }) })} />
          <span>Piscina</span>
        </label>
        {USOS.map(u => (
          <label key={u.id} className={`interruptor ${!sel.piscina ? 'apagado' : ''}`}>
            <input type="checkbox" disabled={!sel.piscina} checked={sel[u.id]} onChange={e => cambiar({ [u.id]: e.target.checked })} />
            <span>{u.nombre}</span>
          </label>
        ))}
        {!sel.piscina && <p className="nota">Sin uso libre solo puedes contratar packs de actividades.</p>}

        {sel.piscina && <>
          <h2>Horario</h2>
          <div className="lista-radio">
            {MODALIDADES.map(m => (
              <label key={m.id} className={sel.modalidad === m.id ? 'activa' : ''}>
                <input type="radio" name="modalidad" checked={sel.modalidad === m.id} onChange={() => cambiar({ modalidad: m.id })} />
                <span><strong>{m.nombre}</strong><small>{m.detalle}</small></span>
              </label>
            ))}
          </div>
          {sel.modalidad !== 'general' && <p className="nota">Estas tarifas no se pueden combinar con descuentos.</p>}
        </>}

        <h2>Packs de actividades <small>(octubre–junio)</small></h2>
        <div className="chips">
          {packs.map(p => (
            <button key={p.codigo} className={sel.packs.includes(p.codigo) ? 'activo' : ''} onClick={() => alternarPack(p.codigo)}>
              {p.nombre}
            </button>
          ))}
        </div>
        <p className="nota">Reserva cada sesión desde 72 horas antes de que empiece.</p>
      </>}

      {sinCombinacion && <p className="aviso naranja">
        Esta combinación no existe.{' '}
        {sel.modalidad === 'fin_semana' && sel.packs.length > 0 ? 'El abono de fin de semana no admite packs.' :
          'Prueba con menos packs o con el Todo incluido.'}
      </p>}
      {convieneTodo && <p className="aviso azul">
        Por {euros(todo.precio)} tienes el Todo incluido, que te sale igual o más barato.{' '}
        <button className="enlace" onClick={() => cambiar({ todoIncluido: true })}>Cambiar</button>
      </p>}
    </section>
  )
}
