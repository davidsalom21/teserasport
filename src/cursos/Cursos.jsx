import { useEffect, useMemo, useState } from 'react'
import { supabase, avisar } from '../lib/supabase'
import { euros, fecha, faseProxima } from '../lib/catalogo'
import { grupoTexto, mesesA1Oct, edadTexto, siguienteTrimestre } from '../lib/cursos'

// Apuntar a una persona (normalmente un hijo) a un curso de natación
// origenGrupo: renovar la plaza en el mismo grupo para la temporada siguiente
export default function Cursos({ catalogo, persona, onTerminar, origenGrupo = null }) {
  const fase = faseProxima(catalogo)
  const proxima = catalogo.proxima?.temporada
  const [temporada, setTemporada] = useState(origenGrupo && fase ? proxima : catalogo.temporada)
  const futura = temporada.id !== catalogo.temporada.id
  const rec = persona.nivel_recomendado || null   // nivel que recomienda el diploma de AquaCurs
  const [cursos, setCursos] = useState(null)
  const [grupos, setGrupos] = useState([])
  const [plazas, setPlazas] = useState({})
  const [temp, setTemp] = useState('trimestral')
  const [elegido, setElegido] = useState(null)
  const [grupo, setGrupo] = useState(null)
  const [inicio, setInicio] = useState('ahora')
  const [precio, setPrecio] = useState(null)
  const [dosPlazos, setDosPlazos] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [hecho, setHecho] = useState(null)
  const [error, setError] = useState(null)

  const meses = mesesA1Oct(persona.fecha_nacimiento, temporada)
  const hoy = new Date().toISOString().slice(0, 10)
  const proximo = siguienteTrimestre()
  const fechaInicio = grupo?.fecha_inicio ? grupo.fecha_inicio : futura ? `${temporada.inicio.slice(0, 4)}-10-01` : grupo?.temporalidad === 'trimestral' && inicio === 'siguiente' ? proximo : hoy

  useEffect(() => {
    (async () => {
      const [c, g, p] = await Promise.all([
        supabase.from('cursos').select('*').eq('temporada_id', temporada.id).order('orden'),
        supabase.from('grupos').select('*').eq('temporada_id', temporada.id).eq('activo', true).order('hora_inicio'),
        supabase.rpc('plazas_grupos', { p_centro: catalogo.centro.id }),
      ])
      // En los días de renovación solo se ven su mismo grupo y los del nivel recomendado
      const gs = (g.data || []).filter(x => !x.fecha_fin || x.fecha_fin >= hoy).filter(x => !(futura && fase === 'renovacion') || x.origen_id === origenGrupo || (rec && x.nivel === rec))
      setCursos(c.data || []); setGrupos(gs)
      setPlazas(Object.fromEntries((p.data || []).map(x => [x.grupo_id, x])))
      if (futura && origenGrupo) {
        const suyo = gs.find(x => x.origen_id === origenGrupo)
        if (suyo) { setElegido(suyo.curso_id); setTemp(suyo.temporalidad); setGrupo(suyo) }
      }
    })()
  }, [temporada.id])

  // Cursos de su edad que tienen algún grupo abierto (un adulto puede elegir entre varias actividades)
  const posibles = useMemo(() => (cursos || []).filter(c =>
    meses != null && (c.edad_min_meses == null || meses >= c.edad_min_meses) && (c.edad_max_meses == null || meses <= c.edad_max_meses)
    && grupos.some(g => g.curso_id === c.id)), [cursos, grupos, meses])
  const curso = posibles.find(c => c.id === elegido) || (posibles.length === 1 ? posibles[0] : null)
  // Un solo día de un grupo de dos días cuenta como curso anual de 1 sesión
  const delCurso = grupos.filter(g => g.curso_id === curso?.id)
  const opciones = [...delCurso, ...delCurso.flatMap(g => (g.dias_sueltos || []).map(d =>
    ({ ...g, _dia: d, _key: `${g.id}:${d}`, dias: [d], temporalidad: 'anual' })))]
  const temporalidades = [...new Set(opciones.map(g => g.temporalidad))]
  const tempActual = temporalidades.includes(temp) ? temp : temporalidades[0]
  const suyos = opciones.filter(g => g.temporalidad === tempActual)
  const infantil = curso && curso.edad_max_meses != null
  const niveles = [...new Set(suyos.map(g => g.nivel))]

  useEffect(() => {
    setPrecio(null)
    if (!grupo) return
    supabase.rpc('precio_curso', { p_grupo: grupo.id, p_persona: persona.id, p_inicio: fechaInicio, p_dias: grupo._dia ? [grupo._dia] : null }).single()
      .then(({ data, error }) => error ? setError(error.message) : setPrecio(data))
  }, [grupo?._key || grupo?.id, fechaInicio])

  // Curso anual pagado entero: se puede pagar en dos plazos si empieza hasta el 30 de noviembre
  const puedeDosPlazos = !!precio && !precio.nota && grupo?.temporalidad === 'anual' &&
    fechaInicio <= `${temporada.inicio.slice(0, 4)}-11-30`

  async function inscribir() {
    setEnviando(true); setError(null)
    const { data, error } = await supabase.from('solicitudes').insert({
      centro_id: catalogo.centro.id, persona_id: persona.id, tipo: 'curso', grupo_id: grupo.id, inicio_curso: fechaInicio, estado: 'enviada', dias: grupo._dia ? [grupo._dia] : null,
      dos_plazos: puedeDosPlazos && dosPlazos,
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
      <h1>{futura && origenGrupo ? `Plaza para ${temporada.nombre}` : `Cursos para ${persona.nombre}`}</h1>
      {fase === 'abierta' && !origenGrupo && <div className="pestanas estrecho">
        {[catalogo.temporada, proxima].map(t => <button key={t.id} className={temporada.id === t.id ? 'activa' : ''}
          onClick={() => { setTemporada(t); setGrupo(null); setElegido(null); setCursos(null) }}>{t.nombre}</button>)}
      </div>}
      {futura && fase === 'renovacion' && (() => {
        const suyo = grupos.find(x => x.origen_id === origenGrupo)
        return rec && rec !== suyo?.nivel
          ? <p className="aviso azul">Según su diploma, el monitor recomienda que {persona.nombre} pase a <strong>{rec}</strong>. Hasta el {fecha(proxima.apertura_general)} tienes
              preferencia para reservar en un grupo de ese nivel o, si lo prefieres, en su mismo grupo. Después se abren las plazas para todos.</p>
          : <p className="aviso azul">Hasta el {fecha(proxima.apertura_general)} tienes preferencia para seguir en tu mismo grupo
              la temporada que viene. Después se abren las plazas para todos.</p>
      })()}
      {meses == null && <p className="aviso naranja">Falta la fecha de nacimiento de {persona.nombre}. Hace falta para saber a qué curso le toca.</p>}
      {meses != null && !posibles.length && <p className="aviso naranja">Con {edadTexto(meses)} a 1 de octubre no hay cursos para su edad.</p>}
      {posibles.length > 1 && <>
        <p className="entradilla">¿Qué actividad quieres?</p>
        <div className="familia">
          {posibles.map(c => <button key={c.id} className={curso?.id === c.id ? 'activo' : ''} onClick={() => { setElegido(c.id); setGrupo(null) }}>{c.nombre}</button>)}
        </div>
      </>}

      {curso && <>
        <p className="entradilla"><strong>{curso.nombre}</strong>{infantil ? ` · ${edadTexto(meses)} a 1 de octubre` : ''}. {curso.descripcion}</p>

        {temporalidades.length > 1 && <div className="pestanas estrecho">
          <button className={tempActual === 'trimestral' ? 'activa' : ''} onClick={() => { setTemp('trimestral'); setGrupo(null) }}>2 días · trimestral</button>
          <button className={tempActual === 'anual' ? 'activa' : ''} onClick={() => { setTemp('anual'); setGrupo(null) }}>1 día · anual</button>
        </div>}
        <p className="nota">{curso.intensivo ? 'Cursillo de un mes: se paga entero al apuntarse y no se renueva.' : tempActual === 'trimestral'
          ? 'Se renueva solo cada trimestre (octubre–diciembre, enero–marzo, abril–junio). Para no renovar hay que avisar antes del día 15 del último mes.'
          : 'De octubre a junio. Si se empieza después de enero, se paga por trimestres.'}</p>

        {niveles.map(n => (
          <section key={n}>
            <h2>{n}{futura && rec === n && <span className="etiqueta verde">Recomendado</span>}</h2>
            <div className="grupos">
              {suyos.filter(g => g.nivel === n).map(g => {
                const pl = plazas[g.id], libres = g._dia ? (pl?.por_dia?.[g._dia] ?? g.plazas) : (pl?.libres ?? g.plazas)
                return (
                  <button key={g._key || g.id} className={`grupo ${(grupo?._key || grupo?.id) === (g._key || g.id) ? 'activo' : ''} ${libres <= 0 ? 'lleno' : ''}`}
                    onClick={() => libres > 0 ? setGrupo(g) : null}>
                    <strong>{grupoTexto(g)}</strong>
                    {g.fecha_inicio && <small>Del {fecha(g.fecha_inicio)} al {fecha(g.fecha_fin)} · {g.dias.length * 4} sesiones</small>}
                    <small>{libres > 0 ? `${libres} ${libres === 1 ? 'plaza libre' : 'plazas libres'}` : 'Completo'}</small>
                    {libres <= 0 && <span className="enlace" onClick={e => { e.stopPropagation(); esperar(g) }}>Apuntarme a la lista de espera</span>}
                  </button>
                )
              })}
            </div>
          </section>
        ))}
        {!suyos.length && <p className="nota">No hay grupos de este tipo.</p>}
        {niveles.length > 1 && !(futura && rec) && <p className="nota">¿No sabes qué nivel elegir? Escoge el más bajo: el monitor lo ajustará en las primeras clases.</p>}
      </>}

      {grupo && (
        <div className="tarjeta resumen">
          <h2>{grupo.nivel}</h2>
          <div className="fila"><span>Horario</span><strong>{grupoTexto(grupo)}</strong></div>
          {grupo.fecha_inicio ? <div className="fila"><span>Fechas</span><strong>Del {fecha(grupo.fecha_inicio)} al {fecha(grupo.fecha_fin)}</strong></div>
            : futura && <div className="fila"><span>Empieza</span><strong>{fecha(fechaInicio)}</strong></div>}
          {grupo.temporalidad === 'trimestral' && !futura && (
            <label>¿Cuándo empieza?
              <select value={inicio} onChange={e => setInicio(e.target.value)}>
                <option value="ahora">Ya, este trimestre</option>
                <option value="siguiente">El próximo trimestre ({fecha(proximo)})</option>
              </select>
            </label>
          )}
          {precio && <>
            <div className="fila total"><span>{precio.nota ? 'Ahora' : grupo.fecha_inicio ? 'Cursillo' : grupo.temporalidad === 'anual' ? 'Curso' : 'Trimestre'}</span><strong>{euros(precio.precio)}</strong></div>
            {precio.tarifa !== 'general' && <p className="nota">Con {precio.tarifa === 'hermano' ? 'tarifa de hermano' : 'el 30 % de descuento por ser abonado'}.</p>}
            {precio.nota && <p className="nota">{precio.nota} Los siguientes trimestres: {euros(precio.precio_periodo)}.</p>}
            {puedeDosPlazos && <label className="casilla">
              <input type="checkbox" checked={dosPlazos} onChange={e => setDosPlazos(e.target.checked)} />
              <span>Pagar en dos plazos: {euros(Math.round(precio.precio * 50) / 100)} ahora y el resto antes del 30 de noviembre.</span>
            </label>}
          </>}
          {error && <p className="aviso error">{error}</p>}
          <button className="boton" disabled={!precio || enviando} onClick={inscribir}>{enviando ? 'Enviando…' : `Inscribir a ${persona.nombre}`}</button>
          <p className="nota">Cuando recepción la apruebe, tendrás unos días para pasar a pagar; si no, la plaza queda libre.</p>
        </div>
      )}
      {!grupo && error && <p className="aviso error">{error}</p>}
    </div>
  )
}
