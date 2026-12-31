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
  const [plazos, setPlazos] = useState(false)
  const [msg, setMsg] = useState(null)
  const [editando, setEditando] = useState(null)

  async function guardarNombre() {
    const { id, nombre, apellido1, apellido2 } = editando
    if (!nombre.trim() || !apellido1.trim()) return alert('Hacen falta el nombre y el primer apellido')
    const { error } = await supabase.from('personas').update({ nombre: nombre.trim(), apellido1: apellido1.trim(),
      apellido2: apellido2.trim() || null, revisar_nombre: false }).eq('id', id)
    if (error) return alert(error.message)
    setEditando(null); cargar()
  }


  async function cargar(q = buscar) {
    let consulta = supabase.from('personas')
      .select('id, nombre, apellido1, apellido2, documento, email, auth_user_id, gestionada_por, resp_email, revisar_nombre, importada_aquacurs_at, abonos(*, productos(nombre, temporalidad, usos_libres))')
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
  if (plazos) return <SegundosPlazos catalogo={catalogo} onVolver={() => setPlazos(false)} />
  if (nuevo) return <NuevoAbonado catalogo={catalogo} onVolver={() => { setNuevo(false); cargar() }} />

  return (
    <div>
      <div className="ficha-cabecera">
        <h1>Abonados</h1>
        <div className="acciones-cabecera">
          <button className="boton secundario" onClick={() => setPlazos(true)}>Segundos plazos</button>
          <button className="boton secundario" onClick={() => setNuevo(true)}>+ Añadir abonado existente</button>
        </div>
      </div>
      {msg?.ok && <p className="aviso azul">{msg.ok}</p>}
      {msg?.error && <p className="aviso error">{msg.error}</p>}
      <input className="buscador" placeholder="Buscar por nombre, apellido o DNI" value={buscar} onChange={e => setBuscar(e.target.value)} />
      {!lista && <p className="cargando">Cargando…</p>}
      {lista && !lista.length && <p className="nota">No hay nadie con ese nombre o DNI.</p>}
      <div className="tabla">
        {lista?.map(p => {
          const activos = p.abonos.filter(a => a.estado !== 'baja')
          return (
            <div key={p.id} className="tabla-fila estatica">
              <span className="col-nombre">
                {editando?.id === p.id ? <span className="editar-nombre">
                  <input value={editando.nombre} onChange={e => setEditando({ ...editando, nombre: e.target.value })} placeholder="Nombre" />
                  <input value={editando.apellido1} onChange={e => setEditando({ ...editando, apellido1: e.target.value })} placeholder="Primer apellido" />
                  <input value={editando.apellido2} onChange={e => setEditando({ ...editando, apellido2: e.target.value })} placeholder="Segundo apellido" />
                  <span><button className="boton pequeno" onClick={guardarNombre}>Guardar</button> <button className="enlace" onClick={() => setEditando(null)}>Cancelar</button></span>
                </span> : <>
                <strong>{p.nombre} {p.apellido1} {p.apellido2}</strong>
                <small>{p.documento ? `${p.documento} · ` : ''}{p.auth_user_id ? 'con cuenta en la app' : p.gestionada_por ? 'en la cuenta de su familia' : p.importada_aquacurs_at ? `de AquaCurs, esperando a que la familia se registre${p.resp_email ? ` (${p.resp_email})` : ''}` : 'sin cuenta'}</small>
                {p.revisar_nombre && <button className="enlace" onClick={() => setEditando({ id: p.id, nombre: p.nombre, apellido1: p.apellido1, apellido2: p.apellido2 || '' })}>Revisar nombre y apellidos</button>}
                </>}
              </span>
              <span className="col-producto">
                {activos.length ? activos.map(a => (
                  <span key={a.id}>{a.productos.nombre}
                    <small>{a.productos.temporalidad} · {euros(a.precio)} · hasta {fecha(a.fin_periodo)}{a.dos_plazos && !a.segundo_plazo_pagado_at ? ` · 2.º plazo pendiente (${euros(a.segundo_plazo)})` : ''}</small></span>
                )) : <small>Sin abono activo</small>}
              </span>
              <span className="col-extra">
                {catalogo.proxima && <button className="boton pequeno" onClick={() => setRenovar(p)}>Renovar</button>}
                {!p.auth_user_id && !p.gestionada_por && !p.importada_aquacurs_at && (codigos[p.id]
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

// Abonos y cursos anuales pagados en dos plazos: el segundo vence el 30 de noviembre
function SegundosPlazos({ catalogo, onVolver }) {
  const [lista, setLista] = useState(null)
  const [error, setError] = useState(null)
  async function cargar() {
    const { data, error } = await supabase.rpc('segundos_plazos', { p_centro: catalogo.centro.id })
    if (error) return setError(error.message)
    setLista(data)
  }
  useEffect(() => { cargar() }, [])
  async function marcar(x, cobrado) {
    const { error } = await supabase.rpc('cobrar_segundo_plazo', { p_tipo: x.tipo, p_id: x.id, p_cobrado: cobrado })
    if (error) return setError(error.message)
    cargar()
  }
  const pendientes = (lista || []).filter(x => !x.pagado_at)
  const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })
  return (
    <div>
      <button className="enlace" onClick={onVolver}>← Volver a abonados</button>
      <h1>Segundos plazos</h1>
      <p className="detalle">Abonos y cursos anuales pagados en dos plazos. El segundo se paga antes del 30 de noviembre.</p>
      {error && <p className="aviso error">{error}</p>}
      {!lista && <p className="cargando">Cargando…</p>}
      {lista && !lista.length && <p className="nota">Nadie paga en dos plazos esta temporada.</p>}
      {lista && lista.length > 0 && <p className="nota">{pendientes.length} pendientes de {lista.length}.</p>}
      <div className="tabla">
        {lista?.map(x => (
          <div key={x.tipo + x.id} className={`tabla-fila estatica ${x.pagado_at ? 'apagada' : ''}`}>
            <span className="col-nombre"><strong>{x.persona}</strong><small>{x.tipo === 'curso' ? 'Curso' : 'Abono'} · {x.concepto}</small></span>
            <span className="col-producto">{euros(x.importe)}
              <small>{x.pagado_at ? `Cobrado el ${fecha(x.pagado_at.slice(0, 10))}` : hoy > x.limite ? `Vencido (${fecha(x.limite)})` : `Hasta el ${fecha(x.limite)}`}</small></span>
            <span className="col-extra">
              {x.pagado_at ? <button className="enlace" onClick={() => marcar(x, false)}>Deshacer</button>
                : <button className="boton pequeno" onClick={() => marcar(x, true)}>Cobrado</button>}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
