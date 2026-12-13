import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { elegirProducto, precioFinal, bonosPosibles, edadEn, euros, finPeriodo } from '../lib/catalogo'
import PasoAbono from '../alta/PasoAbono'

// Para pasar a TeseraSport a quien ya es abonado en DeporVision
export default function NuevoAbonado({ catalogo, onVolver }) {
  const [d, setD] = useState({ documento: '', nombre: '', apellido1: '', apellido2: '', fecha_nacimiento: '', email: '', telefono: '' })
  const [sel, setSel] = useState({ temporalidad: 'mensual', modalidad: 'general', todoIncluido: false, piscina: true, gimnasio: false, balneario: false, packs: [] })
  const [bonoId, setBonoId] = useState('')
  const [fin, setFin] = useState(null)
  const [guardando, setGuardando] = useState(false)
  const [hecho, setHecho] = useState(null)

  const { productos, bonificaciones } = catalogo
  const producto = elegirProducto(productos, sel)
  const posibles = bonosPosibles(producto, bonificaciones, edadEn(d.fecha_nacimiento))
  const bono = posibles.find(b => b.id === bonoId) || null
  const precio = precioFinal(producto, bono, productos)
  const finPagado = fin ?? (producto ? finPeriodo(producto.temporalidad) : '')
  const completo = d.documento && d.nombre && d.apellido1 && producto && finPagado

  const campo = (k, etiqueta, props = {}) => (
    <label>{etiqueta}<input value={d[k]} onChange={e => setD({ ...d, [k]: e.target.value })} {...props} /></label>
  )

  async function guardar() {
    setGuardando(true)
    try {
      const ficha = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v.trim() || null]))
      ficha.documento = ficha.documento.toUpperCase()
      const { data: p, error } = await supabase.from('personas')
        .insert({ ...ficha, centro_id: catalogo.centro.id }).select('id').single()
      if (error) throw new Error(error.code === '23505' ? 'Ya existe una ficha con ese DNI.' : error.message)
      const { error: e2 } = await supabase.from('abonos').insert({
        centro_id: catalogo.centro.id, persona_id: p.id, temporada_id: catalogo.temporada.id,
        producto_id: producto.id, packs: ['pack', 'combinado'].includes(producto.tipo) ? sel.packs : [],
        bonificacion_id: bono?.id ?? null, precio, fin_periodo: finPagado, origen: 'recepcion',
      })
      if (e2) throw e2
      const { data: codigo } = await supabase.rpc('generar_codigo_vinculacion', { p_persona: p.id })
      setHecho({ nombre: d.nombre, codigo, email: ficha.email })
    } catch (e) {
      alert(e.message)
    } finally {
      setGuardando(false)
    }
  }

  if (hecho) return (
    <div className="vacio">
      <div className="sello">✓</div>
      <h1>{hecho.nombre} ya está en TeseraSport</h1>
      <p className="entradilla">Para usar la app, que se cree una cuenta{hecho.email ? ` con ${hecho.email}` : ''} y pulse «Ya soy abonado».
        {hecho.email ? ' Con ese correo se vincula sola.' : ''} Si usa otro correo, necesitará este código:</p>
      <p className="codigo grande">{hecho.codigo}</p>
      <p className="nota">Válido 7 días. Se puede generar otro desde la lista de abonados.</p>
      <button className="boton" onClick={onVolver}>Volver a abonados</button>
    </div>
  )

  return (
    <div className="nuevo-abonado">
      <button className="enlace" onClick={onVolver}>← Volver</button>
      <h1>Añadir abonado existente</h1>
      <p className="entradilla">Para quien ya está abonado en DeporVision. No se cobra nada: solo se registra lo que ya tiene.</p>

      <section className="tarjeta rejilla">
        {campo('documento', 'DNI o NIE *')}
        {campo('nombre', 'Nombre *')}
        {campo('apellido1', 'Primer apellido *')}
        {campo('apellido2', 'Segundo apellido')}
        {campo('fecha_nacimiento', 'Fecha de nacimiento', { type: 'date' })}
        {campo('telefono', 'Teléfono', { type: 'tel' })}
        <label className="ancho">Correo (si coincide con el de su cuenta, se vincula solo)
          <input type="email" value={d.email} onChange={e => setD({ ...d, email: e.target.value })} />
        </label>
      </section>

      <div className="tarjeta"><PasoAbono sel={sel} setSel={setSel} catalogo={catalogo} producto={producto} /></div>

      <section className="tarjeta">
        {posibles.length > 0 && (
          <label>Descuento
            <select value={bonoId} onChange={e => setBonoId(e.target.value)}>
              <option value="">Ninguno</option>
              {posibles.map(b => <option key={b.id} value={b.id}>{b.nombre} (−{Number(b.porcentaje)} %)</option>)}
            </select>
          </label>
        )}
        <label>Pagado hasta
          <input type="date" value={finPagado} onChange={e => setFin(e.target.value)} />
          <small>Último día del periodo que ya ha pagado. Se renueva al día siguiente.</small>
        </label>
        <div className="fila total"><span>Precio por periodo</span><strong>{euros(precio)}</strong></div>
      </section>

      <div className="acciones">
        <button className="boton" disabled={!completo || guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar abonado'}</button>
      </div>
    </div>
  )
}
