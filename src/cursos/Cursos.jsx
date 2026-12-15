import { useEffect, useMemo, useState } from 'react'
import { supabase, avisar } from '../lib/supabase'
import { euros, fecha } from '../lib/catalogo'
import { grupoTexto, mesesA1Oct, edadTexto, siguienteTrimestre } from '../lib/cursos'

// Apuntar a una persona (normalmente un hijo) a un curso de natación
export default function Cursos({ catalogo, persona, onTerminar }) {
  const [cursos, setCursos] = useState(null)
  const [grupos, setGrupos] = useState([])
  const [plazas, setPlazas] = useState({})
  const [temp, setTemp] = useState('trimestral')
  const [grupo, setGrupo] = useState(null)
  const [inicio, setInicio] = useState('ahora')
  const [precio, setPrecio] = useState(null)
  const [enviando, setEnviando] = useState(false)
  const [hecho, setHecho] = useState(null)
  const [error, setError] = useState(null)

  const meses = mesesA1Oct(persona.fecha_nacimiento, catalogo.temporada)
  const hoy = new Date().toISOString().slice(0, 10)
  const proximo = siguienteTrimestre()
  const fechaInicio = grupo?.temporalidad === 'trimestral' && inicio === 'siguiente' ? proximo : hoy

  useEffect(() => {
    (async () => {
      const [c, g, p] = await Promise.all([
        supabase.from('cursos').select('*').eq('temporada_id', catalogo.temporada.id),
        supabase.from('grupos').select('*').eq('temporada_id', catalogo.temporada.id).eq('activo', true).order('hora_inicio'),
        supabase.rpc('plazas_grupos', { p_centro: catalogo.centro.id }),
      ])
      setCursos(c.data || []); setGrupos(g.data || [])
      setPlazas(Object.fromEntries((p.data || []).map(x => [x.grupo_id, x])))
    })()
  }, [])

  const curso = useMemo(() => cursos?.find(c =>
    meses != null && (c.edad_min_meses == null || meses >= c.edad_min_meses) && (c.edad_max_meses == null || meses <= c.edad_max_meses)), [cursos, meses])
  const suyos = grupos.filter(g => g.curso_id === curso?.id && g.temporalidad === temp)
  const niveles = [...new Set(suyos.map(g => g.nivel))]

  useEffect(() => {
    setPrecio(null)
    if (!grupo) return
    supabase.rpc('precio_curso', { p_grupo: grupo.id, p_persona: persona.id, p_inicio: fechaInicio }).single()
      .then(({ data, error }) => error ? setError(error.message) : setPrecio(data))
  }, [grupo?.id, fechaInicio])

  async function inscribir() {
    setEnviando(true); setError(null)
    const { data, error } = await supabase.from('solicitudes').insert({
      centro_id: catalogo.centro.id, persona_id: persona.id, tipo: 'curso', grupo_id: grupo.id, inicio_curso: fechaInicio, estado: 'enviada',
    }).select('id').single()
    setEnviando(false)
    if (error) return setError(error.message)
    avisar(data.id)
    setHecho('inscrito')
  }

  async function esperar(g) {
    const { error } = await supabase.from('lista_espera').insert({ centro_id: catalogo.centro.id, persona_id: persona.id, grupo_id: g.id })
    if (error) return setError(error.code === '23505' ? 'Ya está en la lista de espera de ese grupo.' : error.message)
    setHecho('espera')
  }

  if (hecho) return (
    <div className="vacio">
      <div className="sello">✓</div>
      <h1>{hecho === 'espera' ? 'En lista de espera' : 'Inscripción enviada'}</h1>
      <p className="entradilla">{hecho === 'espera'
        ? `Recepción te avisará si queda una plaza libre para ${persona.nombre}.`
        : `Recepción revisará la inscripción de ${persona.nombre} y te avisará por correo.`}</p>
      <button className="boton" onClick={onTerminar}>Volver a mi cuenta</button>
    </div>
  )

  if (!cursos) return <p className="cargando">Cargando…</p>

  return (
    <div>
      <button className="enlace" onClick={onTerminar}>← Volver</button>
      <h1>Cursos para {persona.nombre}</h1>
      {meses == null && <p className="aviso naranja">Falta la fecha de nacimiento de {persona.nombre}. Hace falta para saber a qué curso le toca.</p>}
      {meses != null && !curso && <p className="aviso naranja">Con {edadTexto(meses)} a 1 de octubre no hay cursos infantiles para su edad. Los cursos de adultos llegarán más adelante.</p>}

      {curso && <>
        <p className="entradilla"><strong>{curso.nombre}</strong> · {edadTexto(meses)} a 1 de octubre. {curso.descripcion}</p>

        <div className="pestanas estrecho">
          <button className={temp === 'trimestral' ? 'activa' : ''} onClick={() => { setTemp('trimestral'); setGrupo(null) }}>2 días · trimestral</button>
          <button className={temp === 'anual' ? 'activa' : ''} onClick={() => { setTemp('anual'); setGrupo(null) }}>1 día · anual</button>
        </div>
        <p className="nota">{temp === 'trimestral'
          ? 'Se renueva solo cada trimestre (octubre–diciembre, enero–marzo, abril–junio). Para no renovar hay que avisar antes del día 15 del último mes.'
          : 'De octubre a junio. Si se empieza después de enero, se paga por trimestres.'}</p>

        {niveles.map(n => (
          <section key={n}>
            <h2>{n}</h2>
            <div className="grupos">
              {suyos.filter(g => g.nivel === n).map(g => {
                const pl = plazas[g.id], libres = pl?.libres ?? g.plazas
                return (
                  <button key={g.id} className={`grupo ${grupo?.id === g.id ? 'activo' : ''} ${libres <= 0 ? 'lleno' : ''}`}
                    onClick={() => libres > 0 ? setGrupo(g) : null}>
                    <strong>{grupoTexto(g)}</strong>
                    <small>{libres > 0 ? `${libres} ${libres === 1 ? 'plaza libre' : 'plazas libres'}` : 'Completo'}</small>
                    {libres <= 0 && <span className="enlace" onClick={e => { e.stopPropagation(); esperar(g) }}>Apuntarme a la lista de espera</span>}
                  </button>
                )
              })}
            </div>
          </section>
        ))}
        {!suyos.length && <p className="nota">No hay grupos de este tipo para su edad.</p>}
        <p className="nota">¿No sabes qué nivel elegir? Escoge el más bajo: el monitor lo ajustará en las primeras clases.</p>
      </>}

      {grupo && (
        <div className="tarjeta resumen">
          <h2>{grupo.nivel}</h2>
          <div className="fila"><span>Horario</span><strong>{grupoTexto(grupo)}</strong></div>
          {grupo.temporalidad === 'trimestral' && (
            <label>¿Cuándo empieza?
              <select value={inicio} onChange={e => setInicio(e.target.value)}>
                <option value="ahora">Ya, este trimestre</option>
                <option value="siguiente">El próximo trimestre ({fecha(proximo)})</option>
              </select>
            </label>
          )}
          {precio && <>
            <div className="fila total"><span>{precio.nota ? 'Ahora' : grupo.temporalidad === 'anual' ? 'Curso' : 'Trimestre'}</span><strong>{euros(precio.precio)}</strong></div>
            {precio.tarifa !== 'general' && <p className="nota">Con {precio.tarifa === 'hermano' ? 'tarifa de hermano' : 'el 30 % de descuento por ser abonado'}.</p>}
            {precio.nota && <p className="nota">{precio.nota} Los siguientes trimestres: {euros(precio.precio_periodo)}.</p>}
          </>}
          {error && <p className="aviso error">{error}</p>}
          <button className="boton" disabled={!precio || enviando} onClick={inscribir}>{enviando ? 'Enviando…' : `Inscribir a ${persona.nombre}`}</button>
          <p className="nota">La plaza queda reservada cuando se paga en recepción.</p>
        </div>
      )}
      {!grupo && error && <p className="aviso error">{error}</p>}
    </div>
  )
}
