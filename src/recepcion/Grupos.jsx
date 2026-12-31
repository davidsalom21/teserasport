import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { grupoTexto } from '../lib/cursos'
import { euros } from '../lib/catalogo'

const fechaCorta = f => new Date(f + 'T12:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
const DIAS = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes']

// Ocupación de cada grupo y su lista de espera
export default function Grupos({ catalogo }) {
  const [grupos, setGrupos] = useState(null)
  const [plazas, setPlazas] = useState({})
  const [abierto, setAbierto] = useState(null)
  const [detalle, setDetalle] = useState({ alumnos: [], espera: [] })
  const [filtro, setFiltro] = useState('')
  const [tipo, setTipo] = useState('todos')
  const [editando, setEditando] = useState(null)
  const [version, setVersion] = useState(0)
  const [temporadaId, setTemporadaId] = useState(catalogo.temporada.id)
  const [nuevo, setNuevo] = useState(false)
  const sig = catalogo.proxima?.temporada

  useEffect(() => {
    (async () => {
      const [g, p] = await Promise.all([
        supabase.from('grupos').select('*, cursos(nombre, orden, minimo_alumnos)').eq('temporada_id', temporadaId).order('nivel').order('hora_inicio'),
        supabase.rpc('plazas_grupos', { p_centro: catalogo.centro.id }),
      ])
      setGrupos(g.data || [])
      setPlazas(Object.fromEntries((p.data || []).map(x => [x.grupo_id, x])))
    })()
  }, [version, temporadaId])

  async function guardar(g) {
    const { error } = await supabase.from('grupos').update({
      plazas: Number(editando.plazas), hora_inicio: editando.hora_inicio, hora_fin: editando.hora_fin,
      monitor: editando.monitor || null, activo: editando.activo,
      minimo_alumnos: editando.minimo_alumnos === '' || editando.minimo_alumnos == null ? null : Number(editando.minimo_alumnos),
    }).eq('id', g.id).select('id').single()
    if (error) return alert(error.code === 'PGRST116' ? 'Solo un administrador del centro puede cambiar los grupos.' : error.message)
    setEditando(null); setVersion(v => v + 1)
  }

  async function abrir(g) {
    if (abierto === g.id) return setAbierto(null)
    setAbierto(g.id)
    const [a, e] = await Promise.all([
      supabase.from('inscripciones').select('*, personas(nombre, apellido1, fecha_nacimiento, telefono)').eq('grupo_id', g.id).neq('estado', 'baja'),
      supabase.from('lista_espera').select('*, personas(nombre, apellido1, telefono, email)').eq('grupo_id', g.id).eq('atendida', false).order('created_at'),
    ])
    setDetalle({ alumnos: a.data || [], espera: e.data || [] })
  }

  if (!grupos) return <p className="cargando">Cargando…</p>
  if (nuevo) return <NuevoCursillo temporadaId={temporadaId} catalogo={catalogo} onVolver={hecho => { setNuevo(false); if (hecho) setVersion(v => v + 1) }} />
  const q = filtro.toLowerCase()
  const tipos = [...new Map(grupos.map(g => [g.curso_id, g.cursos])).entries()].sort((a, b) => a[1].orden - b[1].orden)
  const minimo = g => g.minimo_alumnos ?? g.cursos?.minimo_alumnos
  const bajo = g => minimo(g) && g.activo && (plazas[g.id]?.ocupadas ?? 0) < minimo(g)
  const nBajo = grupos.filter(bajo).length
  const visibles = grupos.filter(g => (tipo === 'todos' || g.curso_id === tipo || (tipo === 'bajo' && bajo(g)))
    && (!q || `${g.nivel} ${g.codigo} ${g.monitor} ${g.dias.join(' ')}`.toLowerCase().includes(q)))

  return (
    <div>
      <div className="ficha-cabecera">
        <h1>Grupos</h1>
        <button className="boton secundario" onClick={() => setNuevo(true)}>+ Cursillo intensivo</button>
      </div>
      {sig && <div className="pestanas estrecho">
        <button className={temporadaId === catalogo.temporada.id ? 'activa' : ''} onClick={() => { setTemporadaId(catalogo.temporada.id); setTipo('todos') }}>{catalogo.temporada.nombre}</button>
        <button className={temporadaId === sig.id ? 'activa' : ''} onClick={() => { setTemporadaId(sig.id); setTipo('todos') }}>{sig.nombre}</button>
      </div>}
      <div className="filtros">
        <button className={tipo === 'todos' ? 'activo' : ''} onClick={() => setTipo('todos')}>Todos</button>
        {nBajo > 0 && <button className={tipo === 'bajo' ? 'activo' : ''} onClick={() => setTipo('bajo')}>Por debajo del mínimo ({nBajo})</button>}
        {tipos.map(([id, c]) => <button key={id} className={tipo === id ? 'activo' : ''} onClick={() => setTipo(id)}>{c.nombre}</button>)}
      </div>
      <input className="buscador" placeholder="Buscar por nivel, código, monitor o día" value={filtro} onChange={e => setFiltro(e.target.value)} />
      <div className="tabla">
        {visibles.map(g => {
          const p = plazas[g.id] || { ocupadas: 0, plazas: g.plazas, en_espera: 0 }
          const lleno = p.ocupadas >= g.plazas
          return (
            <div key={g.id}>
              <button className="tabla-fila" onClick={() => abrir(g)}>
                <span className="col-nombre"><strong>{g.nivel}</strong><small>{g.codigo}{g.monitor ? ` · ${g.monitor}` : ''}</small></span>
                <span className="col-producto">{grupoTexto(g)}<small>{g.fecha_inicio ? `del ${fechaCorta(g.fecha_inicio)} al ${fechaCorta(g.fecha_fin)} · ${g.dias.length * 4} sesiones` : g.temporalidad}</small></span>
                <span className="col-extra">{!g.activo && <span className="etiqueta rojo">Oculto</span>}{bajo(g) && <span className="etiqueta naranja" title="Normativa 22.3: la dirección puede anular el grupo">Mínimo {minimo(g)}</span>}{p.en_espera > 0 && <span className="etiqueta naranja">{p.en_espera} en espera</span>}</span>
                <strong className={`col-precio ${lleno ? 'rojo' : ''}`}>{p.ocupadas}/{g.plazas}</strong>
              </button>
              {abierto === g.id && (
                <div className="tarjeta detalle-grupo">
                  {editando?.id === g.id ? (
                    <div className="editar-grupo">
                      <label>Plazas<input type="number" min="0" value={editando.plazas} onChange={e => setEditando({ ...editando, plazas: e.target.value })} /></label>
                      <label>Empieza<input type="time" value={editando.hora_inicio.slice(0, 5)} onChange={e => setEditando({ ...editando, hora_inicio: e.target.value })} /></label>
                      <label>Acaba<input type="time" value={editando.hora_fin.slice(0, 5)} onChange={e => setEditando({ ...editando, hora_fin: e.target.value })} /></label>
                      <label>Mínimo de alumnos<input type="number" min="1" placeholder={g.cursos?.minimo_alumnos ?? ''} value={editando.minimo_alumnos ?? ''} onChange={e => setEditando({ ...editando, minimo_alumnos: e.target.value })} /></label>
                      <label>Monitor<input value={editando.monitor || ''} onChange={e => setEditando({ ...editando, monitor: e.target.value })} /></label>
                      <label className="check"><input type="checkbox" checked={editando.activo} onChange={e => setEditando({ ...editando, activo: e.target.checked })} /> Visible para apuntarse online</label>
                      <div className="acciones">
                        <button className="boton" onClick={() => guardar(g)}>Guardar</button>
                        <button className="boton secundario" onClick={() => setEditando(null)}>Cancelar</button>
                      </div>
                    </div>
                  ) : <button className="enlace" onClick={() => setEditando({ ...g })}>Editar plazas, horario o monitor</button>}
                  {g.ocupadas_aquacurs > 0 && <p className="nota">
                    En AquaCurs: {Object.entries(g.ocupacion_dias || {}).map(([d, n]) => `${d === 'miercoles' ? 'miércoles' : d === 'sabado' ? 'sábado' : d} ${n}`).join(' · ')} alumnos
                    {catalogo.centro.aquacurs_sync_at ? ` (actualizado ${new Date(catalogo.centro.aquacurs_sync_at).toLocaleString('es-ES', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })})` : ''}.
                  </p>}
                  {plazas[g.id]?.por_dia && Object.keys(plazas[g.id].por_dia).length > 1 && <p className="nota">
                    Plazas libres por día: {Object.entries(plazas[g.id].por_dia).map(([d, n]) => `${d === 'miercoles' ? 'miércoles' : d === 'sabado' ? 'sábado' : d} ${n}`).join(' · ')}
                    {g.dias_sueltos?.length ? ` · se puede venir solo ${g.dias_sueltos.map(d => d === 'miercoles' ? 'miércoles' : d).join(' o ')} (anual, 1 sesión)` : ''}</p>}
                  <h2>Inscritos en TeseraSport ({detalle.alumnos.length})</h2>
                  {!detalle.alumnos.length && <p className="nota">Todavía no hay inscripciones hechas en TeseraSport para este grupo.</p>}
                  {detalle.alumnos.map(i => <p key={i.id} className="detalle">{i.personas.nombre} {i.personas.apellido1}{i.dias?.length ? ` · solo ${i.dias.join(' y ')}` : ''} · {i.personas.telefono || ''}{i.estado === 'baja_solicitada' ? ` · baja el ${new Date(i.baja_efecto + 'T12:00').toLocaleDateString('es-ES')}` : ''}</p>)}
                  {detalle.espera.length > 0 && <>
                    <h2>Lista de espera</h2>
                    {detalle.espera.map((l, n) => (
                      <p key={l.id} className="detalle">{n + 1}. {l.personas.nombre} {l.personas.apellido1} · {l.personas.telefono || l.personas.email || ''}
                        {' '}<small>desde el {new Date(l.created_at).toLocaleDateString('es-ES')}{l.avisada_at ? ` · avisado de plaza libre el ${new Date(l.avisada_at).toLocaleDateString('es-ES')}` : ''}</small></p>
                    ))}
                  </>}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// Cursillo intensivo: un grupo con fechas propias. Se paga el mes entero según los días por semana
// (2 días = 8 sesiones, 3 = 12, 4 = 16, 5 = 20), con los precios de la ordenanza.
function NuevoCursillo({ temporadaId, catalogo, onVolver }) {
  const [cursos, setCursos] = useState([])
  const [tarifas, setTarifas] = useState([])
  const [f, setF] = useState({ curso_id: '', codigo: '', nivel: '', dias: ['lunes', 'martes', 'miercoles', 'jueves'], hora_inicio: '10:00', hora_fin: '10:45',
    plazas: 10, monitor: '', fecha_inicio: '', fecha_fin: '', activo: true })
  const [error, setError] = useState(null)
  useEffect(() => {
    supabase.from('cursos').select('id, nombre, cursos_tarifas(sesiones, general, temporalidad)').eq('temporada_id', temporadaId).eq('intensivo', true).order('orden')
      .then(({ data }) => { setCursos(data || []); if (data?.[0]) setF(x => ({ ...x, curso_id: x.curso_id || data[0].id })) })
  }, [temporadaId])
  const curso = cursos.find(c => c.id === f.curso_id)
  const tarifa = curso?.cursos_tarifas.find(t => t.temporalidad === 'mensual' && t.sesiones === f.dias.length)
  const cambiar = (k, v) => setF(x => ({ ...x, [k]: v }))
  const dia = d => cambiar('dias', f.dias.includes(d) ? f.dias.filter(x => x !== d) : DIAS.filter(x => x === d || f.dias.includes(x)))

  async function guardar() {
    setError(null)
    if (!f.codigo.trim() || !f.nivel.trim()) return setError('Pon el código y el nivel')
    if (!f.fecha_inicio || !f.fecha_fin || f.fecha_fin < f.fecha_inicio) return setError('Revisa las fechas')
    if (f.fecha_inicio.slice(0, 7) !== f.fecha_fin.slice(0, 7)) return setError('Un cursillo va dentro de un mismo mes (el precio de la ordenanza es mensual)')
    if (!tarifa) return setError('Elige de 2 a 5 días a la semana')
    const { error } = await supabase.from('grupos').insert({ centro_id: catalogo.centro.id, temporada_id: temporadaId, curso_id: f.curso_id,
      codigo: f.codigo.trim(), nivel: f.nivel.trim(), dias: f.dias, hora_inicio: f.hora_inicio, hora_fin: f.hora_fin, plazas: Number(f.plazas),
      monitor: f.monitor.trim() || null, temporalidad: 'mensual', activo: f.activo, fecha_inicio: f.fecha_inicio, fecha_fin: f.fecha_fin })
    if (error) return setError(error.code === '42501' ? 'Solo un administrador del centro puede crear grupos.' : error.message)
    onVolver(true)
  }

  return (
    <div className="estrecho-caja">
      <button className="enlace" onClick={() => onVolver(false)}>← Volver a grupos</button>
      <h1>Nuevo cursillo intensivo</h1>
      <p className="detalle">Las familias lo verán en Cursos y se apuntan como a un curso normal. Se paga el mes entero y la inscripción acaba sola el último día.</p>
      <div className="editar-grupo">
        <label>Tipo<select value={f.curso_id} onChange={e => cambiar('curso_id', e.target.value)}>{cursos.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
        <label>Código<input value={f.codigo} onChange={e => cambiar('codigo', e.target.value)} placeholder="Ej. INT-JUL-1" /></label>
        <label>Nivel<input value={f.nivel} onChange={e => cambiar('nivel', e.target.value)} placeholder="Ej. Iniciación" /></label>
        <div style={{ gridColumn: '1 / -1' }}><span className="etiqueta-campo">Días</span>
          <div className="filtros">{DIAS.map(d => <button key={d} className={f.dias.includes(d) ? 'activo' : ''} onClick={() => dia(d)}>{d === 'miercoles' ? 'miércoles' : d}</button>)}</div></div>
        <label>Empieza<input type="time" value={f.hora_inicio} onChange={e => cambiar('hora_inicio', e.target.value)} /></label>
        <label>Acaba<input type="time" value={f.hora_fin} onChange={e => cambiar('hora_fin', e.target.value)} /></label>
        <label>Primer día<input type="date" value={f.fecha_inicio} onChange={e => cambiar('fecha_inicio', e.target.value)} /></label>
        <label>Último día<input type="date" value={f.fecha_fin} onChange={e => cambiar('fecha_fin', e.target.value)} /></label>
        <label>Plazas<input type="number" min="1" value={f.plazas} onChange={e => cambiar('plazas', e.target.value)} /></label>
        <label>Monitor<input value={f.monitor} onChange={e => cambiar('monitor', e.target.value)} /></label>
        <label className="check"><input type="checkbox" checked={f.activo} onChange={e => cambiar('activo', e.target.checked)} /> Visible para apuntarse online</label>
      </div>
      {curso && <p className={tarifa ? 'aviso azul' : 'aviso naranja'}>{tarifa
        ? `${f.dias.length * 4} sesiones al mes: ${euros(tarifa.general)}.`
        : 'Los cursillos de la ordenanza son de 2 a 5 días a la semana.'}</p>}
      {error && <p className="aviso error">{error}</p>}
      <div className="acciones"><button className="boton" onClick={guardar}>Crear el cursillo</button></div>
    </div>
  )
}
