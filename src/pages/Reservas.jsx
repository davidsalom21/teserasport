import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { PACKS, hoyMadrid, sumarDias, diaLargo, nombreDia, hora, libres, ESTADO_RESERVA } from '../lib/reservas'

// Reservar clases de los packs (sala, box, spinning) para uno mismo o la familia.
// Normas: hasta dos días antes, una actividad al día por persona, hasta 3 plazas por sesión.
export default function Reservas({ catalogo, onVolver }) {
  const hoy = hoyMadrid()
  const dias = [hoy, sumarDias(hoy, 1), sumarDias(hoy, 2)]
  const [dia, setDia] = useState(hoy)
  const [filtro, setFiltro] = useState('todas')
  const [sesiones, setSesiones] = useState(null)
  const [packs, setPacks] = useState([])
  const [mias, setMias] = useState([])
  const [abierta, setAbierta] = useState(null)       // sesión en la que se está eligiendo quién va
  const [elegidos, setElegidos] = useState([])
  const [ocupado, setOcupado] = useState(false)
  const [msg, setMsg] = useState(null)

  async function cargar() {
    const [s, p, r] = await Promise.all([
      supabase.rpc('sesiones_dias', { p_centro: catalogo.centro.id, p_desde: dias[0], p_hasta: dias[2] }),
      supabase.rpc('mis_packs', { p_desde: dias[0], p_hasta: dias[2] }),
      supabase.from('reservas').select('id, fecha, estado, persona_id, clase_id, personas(nombre), clases(actividad, hora, monitor)')
        .gte('fecha', hoy).in('estado', ['reservada', 'espera']).order('fecha'),
    ])
    const err = s.error || p.error || r.error
    if (err) return setMsg({ error: err.message })
    setSesiones(s.data); setPacks(p.data)
    setMias((r.data || []).sort((a, b) => (a.fecha + a.clases.hora).localeCompare(b.fecha + b.clases.hora)))
  }
  useEffect(() => { cargar() }, [])

  // Quién puede ir a una sesión: tiene el pack ese día, no está castigado y no tiene ya otra actividad ese día
  const personasDia = f => packs.filter(p => p.fecha === f)
  const puede = (p, s) => p.packs.some(k => s.packs.includes(k))
  const castigado = p => p.sin_reservas_hasta && p.sin_reservas_hasta >= p.fecha
  const yaTiene = (pid, f) => mias.some(m => m.persona_id === pid && m.fecha === f)

  const misPacks = useMemo(() => [...new Set(packs.flatMap(p => p.packs))], [packs])
  const delDia = (sesiones || []).filter(s => s.fecha === dia && !s.empezada && personasDia(dia).some(p => puede(p, s)))
    .filter(s => filtro === 'todas' || s.packs.includes(filtro))

  async function reservar(s, ids) {
    setOcupado(true); setMsg(null)
    const { data, error } = await supabase.rpc('reservar_clase', { p_clase: s.clase_id, p_fecha: s.fecha, p_personas: ids })
    setOcupado(false); setAbierta(null); setElegidos([])
    if (error) return setMsg({ error: error.message })
    const ok = data.filter(x => !x.error), mal = data.filter(x => x.error)
    setMsg({
      ok: ok.map(x => `${x.nombre}: ${x.estado === 'espera' ? 'en lista de espera (te avisamos por correo si queda plaza)' : 'plaza reservada'}`).join('. ') || null,
      error: mal.map(x => `${x.nombre}: ${x.error}`).join('. ') || null,
    })
    cargar()
  }

  function pulsar(s) {
    const posibles = personasDia(s.fecha).filter(p => puede(p, s) && !castigado(p) && !yaTiene(p.persona_id, s.fecha))
    if (!posibles.length) return setMsg({ error: 'Nadie de tu cuenta puede reservar esta clase: ya tiene otra actividad ese día o no puede reservar.' })
    if (posibles.length === 1) return reservar(s, [posibles[0].persona_id])
    setAbierta(s); setElegidos(posibles.slice(0, 1).map(p => p.persona_id))
  }

  async function anular(r) {
    if (!confirm(`¿Anular ${r.clases.actividad} del ${diaLargo(r.fecha)} de ${r.personas.nombre}?`)) return
    const { error } = await supabase.rpc('cancelar_reserva', { p_reserva: r.id })
    if (error) return setMsg({ error: error.message })
    supabase.functions.invoke('avisar', { body: { reservas: true } })
    setMsg({ ok: 'Reserva anulada.' })
    cargar()
  }

  if (!sesiones) return <div><button className="enlace" onClick={onVolver}>← Volver</button><p className="cargando">{msg?.error || 'Cargando…'}</p></div>

  const conPack = packs.some(p => p.packs.length)
  const castigos = [...new Map(packs.filter(p => p.sin_reservas_hasta && p.sin_reservas_hasta >= hoy).map(p => [p.persona_id, p])).values()]

  return (
    <div className="reservas">
      <button className="enlace" onClick={onVolver}>← Volver</button>
      <h1>Reservar actividades</h1>
      <p className="entradilla">Puedes reservar hasta con dos días de antelación: una actividad al día por persona.
        Si no puedes ir, anúlala: quien no avisa y no viene se queda una semana sin poder reservar.</p>

      {!conPack && <p className="aviso naranja">Para reservar hace falta un pack de actividades (sala, box o spinning) o el «todo incluido». Puedes contratarlo cambiando de abono.</p>}
      {castigos.map(p => <p key={p.persona_id} className="aviso naranja">{p.nombre} no se presentó a una clase reservada y podrá volver a reservar a partir del {diaLargo(sumarDias(p.sin_reservas_hasta, 1))}.</p>)}
      {msg?.ok && <p className="aviso azul">{msg.ok}</p>}
      {msg?.error && <p className="aviso error">{msg.error}</p>}

      {mias.length > 0 && <section className="tarjeta">
        <h2>Tus reservas</h2>
        {mias.map(r => (
          <div key={r.id} className="fila reserva-mia">
            <span><strong>{nombreDia(r.fecha)} · {hora(r.clases.hora)} · {r.clases.actividad}</strong>
              <small>{r.personas.nombre}{r.clases.monitor ? ` · con ${r.clases.monitor}` : ''}{r.estado === 'espera' ? ' · en lista de espera' : ''}</small></span>
            <button className="enlace" onClick={() => anular(r)}>Anular</button>
          </div>
        ))}
      </section>}

      {conPack && <>
        <div className="pestanas estrecho">
          {dias.map(f => <button key={f} className={dia === f ? 'activa' : ''} onClick={() => { setDia(f); setAbierta(null) }}>{nombreDia(f)}</button>)}
        </div>
        {misPacks.length > 1 && <div className="filtros">
          {['todas', ...misPacks].map(k => <button key={k} className={filtro === k ? 'activo' : ''} onClick={() => setFiltro(k)}>{k === 'todas' ? 'Todas' : PACKS[k]}</button>)}
        </div>}
        <p className="detalle">{diaLargo(dia)}</p>
        {!delDia.length && <p className="nota">No quedan clases para reservar este día.</p>}
        <div className="clases">
          {delDia.map(s => {
            const mia = mias.find(m => m.clase_id === s.clase_id && m.fecha === s.fecha)
            const l = libres(s)
            return (
              <div key={s.clase_id} className={`clase ${s.cancelada ? 'cancelada' : ''}`}>
                <div className="clase-hora">{hora(s.hora)}</div>
                <div className="clase-info">
                  <strong>{s.actividad}</strong>
                  <small>{[s.monitor, s.packs.map(k => PACKS[k]).join(' / ')].filter(Boolean).join(' · ')}</small>
                  {s.cancelada
                    ? <span className="etiqueta rojo">Cancelada{s.motivo ? `: ${s.motivo}` : ''}</span>
                    : <span className={`etiqueta ${l > 0 ? 'verde' : 'naranja'}`}>{l > 0 ? `${l} ${l === 1 ? 'plaza' : 'plazas'}` : `Completa${s.en_espera ? ` · ${s.en_espera} en espera` : ''}`}</span>}
                </div>
                <div className="clase-accion">
                  {mia ? <span className="etiqueta azul">{ESTADO_RESERVA[mia.estado]}</span>
                    : !s.cancelada && <button className="boton pequeno" disabled={ocupado} onClick={() => pulsar(s)}>{l > 0 ? 'Reservar' : 'Lista de espera'}</button>}
                </div>
                {abierta?.clase_id === s.clase_id && (
                  <div className="clase-quien">
                    <p className="nota">¿Quién va? (hasta 3)</p>
                    {personasDia(s.fecha).filter(p => puede(p, s) && !castigado(p) && !yaTiene(p.persona_id, s.fecha)).map(p => (
                      <label key={p.persona_id} className="casilla">
                        <input type="checkbox" checked={elegidos.includes(p.persona_id)}
                          onChange={e => setElegidos(x => e.target.checked ? [...x, p.persona_id].slice(0, 3) : x.filter(i => i !== p.persona_id))} />
                        {p.nombre}
                      </label>
                    ))}
                    <div className="acciones pequeno">
                      <button className="boton" disabled={!elegidos.length || ocupado} onClick={() => reservar(s, elegidos)}>Reservar ({elegidos.length})</button>
                      <button className="boton secundario" onClick={() => setAbierta(null)}>Cancelar</button>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </>}
    </div>
  )
}
