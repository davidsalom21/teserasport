import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { PACKS, hoyMadrid, sumarDias, diaLargo, hora, libres, ESTADO_RESERVA } from '../lib/reservas'

const DIAS = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo']
const DIA_NOMBRE = { lunes: 'Lunes', martes: 'Martes', miercoles: 'Miércoles', jueves: 'Jueves', viernes: 'Viernes', sabado: 'Sábado', domingo: 'Domingo' }

// Recepción: clases del día con sus reservas, asistencia y horario editable
export default function Actividades({ catalogo }) {
  const [vista, setVista] = useState('dia')
  return (
    <div className="actividades">
      <div className="ficha-cabecera">
        <h1>Actividades</h1>
        <div className="filtros">
          <button className={vista === 'dia' ? 'activo' : ''} onClick={() => setVista('dia')}>Clases y reservas</button>
          <button className={vista === 'horario' ? 'activo' : ''} onClick={() => setVista('horario')}>Horario, aforos y packs</button>
        </div>
      </div>
      {vista === 'dia' ? <Dia catalogo={catalogo} /> : <Horario catalogo={catalogo} />}
    </div>
  )
}

function Dia({ catalogo }) {
  const [fecha, setFecha] = useState(hoyMadrid())
  const [sesiones, setSesiones] = useState(null)
  const [abierta, setAbierta] = useState(null)

  async function cargar() {
    const { data, error } = await supabase.rpc('sesiones_dias', { p_centro: catalogo.centro.id, p_desde: fecha, p_hasta: fecha })
    if (error) return alert(error.message)
    setSesiones(data)
    if (abierta) setAbierta(data.find(s => s.clase_id === abierta.clase_id) || null)
  }
  useEffect(() => { setSesiones(null); cargar() }, [fecha])

  if (abierta) return <Sesion s={abierta} onVolver={() => { setAbierta(null); cargar() }} onCambio={cargar} />

  return (
    <div>
      <div className="navegar-dia">
        <button className="boton secundario pequeno" onClick={() => setFecha(sumarDias(fecha, -1))}>←</button>
        <input type="date" value={fecha} onChange={e => e.target.value && setFecha(e.target.value)} />
        <button className="boton secundario pequeno" onClick={() => setFecha(sumarDias(fecha, 1))}>→</button>
        {fecha !== hoyMadrid() && <button className="enlace" onClick={() => setFecha(hoyMadrid())}>Hoy</button>}
      </div>
      <p className="detalle">{diaLargo(fecha)}</p>
      {!sesiones && <p className="cargando">Cargando…</p>}
      {sesiones && !sesiones.length && <p className="nota">No hay clases este día.</p>}
      <div className="tabla">
        {sesiones?.map(s => (
          <button key={s.clase_id} className={`tabla-fila ${s.cancelada || s.empezada ? 'apagada' : ''}`} onClick={() => setAbierta(s)}>
            <span className="col-nombre"><strong>{hora(s.hora)} · {s.actividad}</strong><small>{[s.monitor, s.packs.map(k => PACKS[k]).join(' / ')].filter(Boolean).join(' · ')}</small></span>
            <span className="col-producto">
              {s.cancelada ? <span className="etiqueta rojo">Cancelada{s.motivo ? `: ${s.motivo}` : ''}</span>
                : <>{s.reservadas} / {s.aforo} reservadas{s.en_espera ? ` · ${s.en_espera} en espera` : ''}
                    <small>{libres(s) > 0 ? `${libres(s)} libres` : 'Completa'}{!s.aforo_confirmado ? ' · aforo provisional' : ''}{!s.se_vende_suelta ? ' · no se vende suelta' : ''}</small></>}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

function Sesion({ s, onVolver, onCambio }) {
  const [reservas, setReservas] = useState(null)
  const [buscar, setBuscar] = useState('')
  const [encontrados, setEncontrados] = useState([])
  const [msg, setMsg] = useState(null)
  const [ocupado, setOcupado] = useState(false)

  async function cargar() {
    const { data, error } = await supabase.from('reservas').select('id, estado, created_at, persona_id, personas(nombre, apellido1, documento, sin_reservas_hasta)')
      .eq('clase_id', s.clase_id).eq('fecha', s.fecha).neq('estado', 'cancelada').order('created_at')
    if (error) return setMsg({ error: error.message })
    setReservas(data)
  }
  useEffect(() => { cargar() }, [s.clase_id, s.fecha])

  useEffect(() => {
    const t = buscar.trim().replace(/[,()]/g, ' ')
    if (t.length < 2) return setEncontrados([])
    const h = setTimeout(async () => {
      const { data } = await supabase.from('personas').select('id, nombre, apellido1, documento')
        .or(`nombre.ilike.%${t}%,apellido1.ilike.%${t}%,documento.ilike.%${t}%`).limit(8)
      setEncontrados(data || [])
    }, 250)
    return () => clearTimeout(h)
  }, [buscar])

  async function rpc(fn, args, ok, avisar = false) {
    setOcupado(true); setMsg(null)
    const { data, error } = await supabase.rpc(fn, args)
    setOcupado(false)
    if (error) return setMsg({ error: error.message })
    if (avisar) supabase.functions.invoke('avisar', { body: { reservas: true } })
    setMsg(typeof ok === 'function' ? ok(data) : ok ? { ok } : null)
    cargar(); onCambio()
  }

  const apuntar = p => rpc('reservar_clase', { p_clase: s.clase_id, p_fecha: s.fecha, p_personas: [p.id] }, d =>
    d[0].error ? { error: `${p.nombre}: ${d[0].error}` } : { ok: `${p.nombre}: ${d[0].estado === 'espera' ? 'en lista de espera' : 'apuntado'}.` })

  function cancelarSesion() {
    const motivo = prompt('¿Por qué se cancela? (se dice en el correo a quien tenía reserva)', '')
    if (motivo === null) return
    rpc('cancelar_sesion', { p_clase: s.clase_id, p_fecha: s.fecha, p_motivo: motivo }, n => ({ ok: `Clase cancelada. ${n} reservas anuladas y avisadas por correo.` }), true)
  }

  const dentro = (reservas || []).filter(r => r.estado !== 'espera')
  const espera = (reservas || []).filter(r => r.estado === 'espera')

  return (
    <div className="sesion">
      <button className="enlace" onClick={onVolver}>← Volver a las clases</button>
      <div className="ficha-cabecera">
        <h1>{hora(s.hora)} · {s.actividad}</h1>
        {s.cancelada && <span className="etiqueta rojo">Cancelada</span>}
      </div>
      <p className="detalle">{diaLargo(s.fecha)} · {[s.monitor, `${s.duracion} min`, s.packs.map(k => PACKS[k]).join(' / ')].filter(Boolean).join(' · ')} · aforo {s.aforo}{!s.aforo_confirmado ? ' (provisional)' : ''}</p>
      {msg?.ok && <p className="aviso azul">{msg.ok}</p>}
      {msg?.error && <p className="aviso error">{msg.error}</p>}

      <section className="tarjeta">
        <h2>Apuntados ({dentro.length} de {s.aforo})</h2>
        {reservas && !dentro.length && <p className="nota">Nadie todavía.</p>}
        {dentro.map(r => (
          <div key={r.id} className="fila asistente">
            <span><strong>{r.personas.nombre} {r.personas.apellido1}</strong>
              <small>{ESTADO_RESERVA[r.estado]}{r.personas.documento ? ` · ${r.personas.documento}` : ''}</small></span>
            <span className="botones">
              <button className={`boton pequeno ${r.estado === 'asistio' ? '' : 'secundario'}`} disabled={ocupado} onClick={() => rpc('marcar_asistencia', { p_reserva: r.id, p_estado: 'asistio' })}>Vino</button>
              <button className={`boton pequeno ${r.estado === 'falta' ? 'peligro' : 'secundario'}`} disabled={ocupado}
                onClick={() => rpc('marcar_asistencia', { p_reserva: r.id, p_estado: 'falta' }, 'Marcado como «no vino»: una semana sin poder reservar.')}>No vino</button>
              {r.estado === 'reservada' && <button className="enlace" disabled={ocupado} onClick={() => confirm(`¿Anular la reserva de ${r.personas.nombre}?`) && rpc('cancelar_reserva', { p_reserva: r.id }, 'Reserva anulada.', true)}>Anular</button>}
            </span>
          </div>
        ))}
        {espera.length > 0 && <>
          <h3>Lista de espera</h3>
          {espera.map((r, i) => (
            <div key={r.id} className="fila asistente">
              <span><strong>{i + 1}. {r.personas.nombre} {r.personas.apellido1}</strong></span>
              <button className="enlace" disabled={ocupado} onClick={() => rpc('cancelar_reserva', { p_reserva: r.id }, 'Quitado de la lista de espera.')}>Quitar</button>
            </div>
          ))}
        </>}
      </section>

      {!s.cancelada && !s.empezada && (
        <section className="tarjeta">
          <h2>Apuntar a alguien</h2>
          <p className="nota">Desde recepción se puede apuntar a cualquiera, aunque no tenga el pack (por ejemplo, con una entrada para la actividad).</p>
          <input className="buscador" placeholder="Nombre, apellido o DNI" value={buscar} onChange={e => setBuscar(e.target.value)} />
          {encontrados.map(p => (
            <div key={p.id} className="fila asistente">
              <span><strong>{p.nombre} {p.apellido1}</strong><small>{p.documento}</small></span>
              <button className="boton pequeno" disabled={ocupado} onClick={() => apuntar(p)}>Apuntar</button>
            </div>
          ))}
        </section>
      )}

      <div className="acciones">
        {s.cancelada
          ? <button className="boton secundario" disabled={ocupado} onClick={() => rpc('reabrir_sesion', { p_clase: s.clase_id, p_fecha: s.fecha }, 'Clase abierta de nuevo. Las reservas anuladas no vuelven solas.')}>Volver a abrir la clase</button>
          : <button className="boton secundario peligro" disabled={ocupado} onClick={cancelarSesion}>Cancelar esta clase</button>}
      </div>
    </div>
  )
}

function Horario({ catalogo }) {
  const [clases, setClases] = useState(null)
  const [msg, setMsg] = useState(null)
  const [masivo, setMasivo] = useState({ actividad: '', aforo: '' })

  async function cargar() {
    const { data, error } = await supabase.from('clases').select('*').eq('centro_id', catalogo.centro.id).order('hora')
    if (error) return setMsg({ error: error.message })
    setClases(data.sort((a, b) => DIAS.indexOf(a.dia) - DIAS.indexOf(b.dia) || a.hora.localeCompare(b.hora)))
  }
  useEffect(() => { cargar() }, [])

  async function guardar(c, cambios) {
    const { error } = await supabase.from('clases').update(cambios).eq('id', c.id)
    if (error) return setMsg({ error: error.message })
    setClases(cs => cs.map(x => x.id === c.id ? { ...x, ...cambios } : x))
  }

  async function aplicarMasivo() {
    const n = parseInt(masivo.aforo, 10)
    if (!masivo.actividad || !n) return
    const { error } = await supabase.from('clases').update({ aforo: n, aforo_confirmado: true })
      .eq('centro_id', catalogo.centro.id).eq('actividad', masivo.actividad)
    if (error) return setMsg({ error: error.message })
    setMsg({ ok: `Aforo ${n} puesto en todas las clases de ${masivo.actividad}.` })
    cargar()
  }

  if (!clases) return <p className="cargando">Cargando…</p>
  const actividades = [...new Set(clases.map(c => c.actividad))].sort()
  const provisionales = clases.filter(c => !c.aforo_confirmado).length

  return (
    <div>
      {provisionales > 0 && <p className="aviso naranja">{provisionales} clases tienen el aforo provisional (20). Ponlo por actividad aquí debajo o clase a clase.</p>}
      {msg?.ok && <p className="aviso azul">{msg.ok}</p>}
      {msg?.error && <p className="aviso error">{msg.error}</p>}
      <div className="tarjeta masivo">
        <h2>Aforo para toda una actividad</h2>
        <div className="fila-form">
          <select value={masivo.actividad} onChange={e => setMasivo({ ...masivo, actividad: e.target.value })}>
            <option value="">Actividad…</option>
            {actividades.map(a => <option key={a}>{a}</option>)}
          </select>
          <input type="number" min="1" placeholder="Plazas" value={masivo.aforo} onChange={e => setMasivo({ ...masivo, aforo: e.target.value })} />
          <button className="boton pequeno" onClick={aplicarMasivo}>Aplicar</button>
        </div>
      </div>
      {DIAS.filter(d => clases.some(c => c.dia === d)).map(d => (
        <section key={d}>
          <h2>{DIA_NOMBRE[d]}</h2>
          <div className="tabla horario">
            {clases.filter(c => c.dia === d).map(c => (
              <div key={c.id} className={`tabla-fila estatica ${c.activa ? '' : 'apagada'}`}>
                <span className="col-nombre"><strong>{hora(c.hora)} · {c.actividad}</strong>
                  <small>{[c.monitor, c.codigo_dv && `nº ${c.codigo_dv}`, c.nota].filter(Boolean).join(' · ')}</small></span>
                <span className="col-producto campos-clase">
                  <label>Plazas <input type="number" min="1" defaultValue={c.aforo}
                    onBlur={e => +e.target.value > 0 && +e.target.value !== c.aforo && guardar(c, { aforo: +e.target.value, aforo_confirmado: true })} /></label>
                  <label>Min <input type="number" min="10" defaultValue={c.duracion}
                    onBlur={e => +e.target.value > 0 && +e.target.value !== c.duracion && guardar(c, { duracion: +e.target.value })} /></label>
                  <label>Pack <select value={c.packs[0]} onChange={e => guardar(c, { packs: [e.target.value] })}>
                    {Object.entries(PACKS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                </span>
                <span className="col-extra">
                  {!c.aforo_confirmado && <span className="etiqueta naranja">Aforo provisional</span>}
                  <label className="check"><input type="checkbox" checked={c.activa} onChange={e => guardar(c, { activa: e.target.checked })} /> Activa</label>
                </span>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
