import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { grupoTexto } from '../lib/cursos'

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
  const sig = catalogo.proxima?.temporada

  useEffect(() => {
    (async () => {
      const [g, p] = await Promise.all([
        supabase.from('grupos').select('*, cursos(nombre, orden)').eq('temporada_id', temporadaId).order('nivel').order('hora_inicio'),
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
  const q = filtro.toLowerCase()
  const tipos = [...new Map(grupos.map(g => [g.curso_id, g.cursos])).entries()].sort((a, b) => a[1].orden - b[1].orden)
  const visibles = grupos.filter(g => (tipo === 'todos' || g.curso_id === tipo)
    && (!q || `${g.nivel} ${g.codigo} ${g.monitor} ${g.dias.join(' ')}`.toLowerCase().includes(q)))

  return (
    <div>
      <h1>Grupos</h1>
      {sig && <div className="pestanas estrecho">
        <button className={temporadaId === catalogo.temporada.id ? 'activa' : ''} onClick={() => { setTemporadaId(catalogo.temporada.id); setTipo('todos') }}>{catalogo.temporada.nombre}</button>
        <button className={temporadaId === sig.id ? 'activa' : ''} onClick={() => { setTemporadaId(sig.id); setTipo('todos') }}>{sig.nombre}</button>
      </div>}
      <div className="filtros">
        <button className={tipo === 'todos' ? 'activo' : ''} onClick={() => setTipo('todos')}>Todos</button>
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
                <span className="col-producto">{grupoTexto(g)}<small>{g.temporalidad}</small></span>
                <span className="col-extra">{!g.activo && <span className="etiqueta rojo">Oculto</span>}{p.en_espera > 0 && <span className="etiqueta naranja">{p.en_espera} en espera</span>}</span>
                <strong className={`col-precio ${lleno ? 'rojo' : ''}`}>{p.ocupadas}/{g.plazas}</strong>
              </button>
              {abierto === g.id && (
                <div className="tarjeta detalle-grupo">
                  {editando?.id === g.id ? (
                    <div className="editar-grupo">
                      <label>Plazas<input type="number" min="0" value={editando.plazas} onChange={e => setEditando({ ...editando, plazas: e.target.value })} /></label>
                      <label>Empieza<input type="time" value={editando.hora_inicio.slice(0, 5)} onChange={e => setEditando({ ...editando, hora_inicio: e.target.value })} /></label>
                      <label>Acaba<input type="time" value={editando.hora_fin.slice(0, 5)} onChange={e => setEditando({ ...editando, hora_fin: e.target.value })} /></label>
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
