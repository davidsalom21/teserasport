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

  useEffect(() => {
    (async () => {
      const [g, p] = await Promise.all([
        supabase.from('grupos').select('*, cursos(nombre)').eq('temporada_id', catalogo.temporada.id).order('nivel').order('hora_inicio'),
        supabase.rpc('plazas_grupos', { p_centro: catalogo.centro.id }),
      ])
      setGrupos(g.data || [])
      setPlazas(Object.fromEntries((p.data || []).map(x => [x.grupo_id, x])))
    })()
  }, [])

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
  const visibles = grupos.filter(g => !q || `${g.nivel} ${g.codigo} ${g.monitor} ${g.dias.join(' ')}`.toLowerCase().includes(q))

  return (
    <div>
      <h1>Grupos</h1>
      <input className="buscador" placeholder="Buscar por nivel, código, monitor o día" value={filtro} onChange={e => setFiltro(e.target.value)} />
      <div className="tabla">
        {visibles.map(g => {
          const p = plazas[g.id] || { ocupadas: 0, plazas: g.plazas, en_espera: 0 }
          const lleno = p.ocupadas >= g.plazas
          return (
            <div key={g.id}>
              <button className="tabla-fila" onClick={() => abrir(g)}>
                <span className="col-nombre"><strong>{g.nivel}</strong><small>{g.codigo} · {g.monitor}</small></span>
                <span className="col-producto">{grupoTexto(g)}<small>{g.temporalidad}</small></span>
                <span className="col-extra">{p.en_espera > 0 && <span className="etiqueta naranja">{p.en_espera} en espera</span>}</span>
                <strong className={`col-precio ${lleno ? 'rojo' : ''}`}>{p.ocupadas}/{g.plazas}</strong>
              </button>
              {abierto === g.id && (
                <div className="tarjeta detalle-grupo">
                  <h2>Alumnos ({detalle.alumnos.length})</h2>
                  {!detalle.alumnos.length && <p className="nota">Todavía no hay inscripciones en TeseraSport para este grupo.</p>}
                  {detalle.alumnos.map(i => <p key={i.id} className="detalle">{i.personas.nombre} {i.personas.apellido1} · {i.personas.telefono || ''}{i.estado === 'baja_solicitada' ? ` · baja el ${new Date(i.baja_efecto + 'T12:00').toLocaleDateString('es-ES')}` : ''}</p>)}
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
