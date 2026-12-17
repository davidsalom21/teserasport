import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { euros, fecha } from '../lib/catalogo'
import NuevoAbonado from './NuevoAbonado'
import Renovar from './Renovar'

export default function Abonados({ catalogo }) {
  const [buscar, setBuscar] = useState('')
  const [lista, setLista] = useState(null)
  const [nuevo, setNuevo] = useState(false)
  const [codigos, setCodigos] = useState({})
  const [renovar, setRenovar] = useState(null)

  async function cargar(q = buscar) {
    let consulta = supabase.from('personas')
      .select('id, nombre, apellido1, apellido2, documento, email, auth_user_id, abonos(*, productos(nombre, temporalidad))')
      .eq('centro_id', catalogo.centro.id).order('created_at', { ascending: false }).limit(50)
    const t = q.trim().replace(/[,()]/g, ' ')
    if (t) consulta = consulta.or(`nombre.ilike.%${t}%,apellido1.ilike.%${t}%,documento.ilike.%${t}%`)
    const { data, error } = await consulta
    if (error) return alert(error.message)
    setLista(data)
  }
  useEffect(() => { const h = setTimeout(() => cargar(), 250); return () => clearTimeout(h) }, [buscar])

  async function codigo(id) {
    const { data, error } = await supabase.rpc('generar_codigo_vinculacion', { p_persona: id })
    if (error) return alert(error.message)
    setCodigos(c => ({ ...c, [id]: data }))
  }

  if (renovar) return <Renovar persona={renovar} onVolver={() => { setRenovar(null); cargar() }} />
  if (nuevo) return <NuevoAbonado catalogo={catalogo} onVolver={() => { setNuevo(false); cargar() }} />

  return (
    <div>
      <div className="ficha-cabecera">
        <h1>Abonados</h1>
        <button className="boton secundario" onClick={() => setNuevo(true)}>+ Añadir abonado existente</button>
      </div>
      <input className="buscador" placeholder="Buscar por nombre, apellido o DNI" value={buscar} onChange={e => setBuscar(e.target.value)} />
      {!lista && <p className="cargando">Cargando…</p>}
      {lista && !lista.length && <p className="nota">No hay nadie con ese nombre o DNI.</p>}
      <div className="tabla">
        {lista?.map(p => {
          const activos = p.abonos.filter(a => a.estado !== 'baja')
          return (
            <div key={p.id} className="tabla-fila estatica">
              <span className="col-nombre">
                <strong>{p.nombre} {p.apellido1} {p.apellido2}</strong>
                <small>{p.documento} · {p.auth_user_id ? 'con cuenta en la app' : 'sin cuenta'}</small>
              </span>
              <span className="col-producto">
                {activos.length ? activos.map(a => (
                  <span key={a.id}>{a.productos.nombre}
                    <small>{a.productos.temporalidad} · {euros(a.precio)} · hasta {fecha(a.fin_periodo)}</small></span>
                )) : <small>Sin abono activo</small>}
              </span>
              <span className="col-extra">
                {catalogo.proxima && <button className="boton pequeno" onClick={() => setRenovar(p)}>Renovar</button>}
                {!p.auth_user_id && (codigos[p.id]
                  ? <span className="codigo">{codigos[p.id]}<small>válido 7 días</small></span>
                  : <button className="enlace" onClick={() => codigo(p.id)}>Código para la app</button>)}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
