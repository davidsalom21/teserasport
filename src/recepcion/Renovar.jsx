import { useEffect, useState } from 'react'
import { supabase, avisar } from '../lib/supabase'
import { euros, fecha } from '../lib/catalogo'
import { grupoTexto, conDias } from '../lib/cursos'

// Renovación rápida en el mostrador: todo lo de la persona (y su familia) para la temporada siguiente
export default function Renovar({ persona, onVolver }) {
  const [datos, setDatos] = useState(null)
  const [marcados, setMarcados] = useState({})
  const [ocupado, setOcupado] = useState(false)
  const [hecho, setHecho] = useState(null)

  async function cargar() {
    const { data, error } = await supabase.rpc('renovables_mostrador', { p_persona: persona.id })
    if (error) return alert(error.message)
    setDatos(data)
    const m = {}
    for (const it of data.items) if (sePuede(it) && !it.baja_pedida) m[it.id] = true
    setMarcados(m)
  }
  useEffect(() => { cargar() }, [persona.id])

  const volver = <button className="enlace" onClick={onVolver}>← Volver a abonados</button>
  if (!datos) return <div>{volver}<p className="cargando">Cargando…</p></div>

  const t = datos.temporada
  const elegidos = datos.items.filter(it => marcados[it.id])
  const total = elegidos.reduce((s, it) => s + Number(it.precio || 0), 0)

  async function renovar(cobrado) {
    setOcupado(true)
    const { data, error } = await supabase.rpc('renovar_mostrador', {
      p_items: elegidos.map(it => ({ tipo: it.tipo, id: it.id })), p_cobrado: cobrado,
    })
    setOcupado(false)
    if (error) return alert(error.message)
    data.forEach(avisar)
    setHecho({ cobrado, n: data.length, total })
    cargar()
  }

  return (
    <div className="renovar-mostrador">
      {volver}
      <h1>Renovar · {persona.nombre} {persona.apellido1}</h1>
      {!t && <p className="aviso naranja">Todavía no está preparada la temporada siguiente. Prepárala en la pestaña Temporada.</p>}
      {t && <p className="detalle">Temporada {t.nombre}{t.renovacion_desde ? ` · renovaciones desde el ${fecha(t.renovacion_desde)}` : ''}
        {t.apertura_general ? ` · abierta a todos desde el ${fecha(t.apertura_general)}` : ''}</p>}
      {t && !t.publicada && <p className="aviso gris">La temporada aún no está publicada: las familias no la ven, pero desde aquí ya se puede renovar.</p>}

      {hecho && <p className="aviso azul">
        {hecho.cobrado ? `Renovado y cobrado (${hecho.n}).` : `Plaza reservada (${hecho.n}): tiene unos días para pagar; si no, se anula sola.`} Le llega un correo.
      </p>}

      {t && !datos.items.length && <p className="nota">No tiene abonos ni cursos esta temporada.</p>}

      <div className="tabla">
        {datos.items.map(it => {
          const ok = sePuede(it)
          return (
            <label key={it.id} className={`tabla-fila renovable${ok ? '' : ' apagada'}`}>
              <input type="checkbox" disabled={!ok || ocupado} checked={!!marcados[it.id]}
                onChange={e => setMarcados(m => ({ ...m, [it.id]: e.target.checked }))} />
              <span className="col-nombre">
                <strong>{it.persona}</strong>
                <small>{it.tipo === 'abono' ? 'Abono' : 'Curso'} · ahora: {it.actual}</small>
              </span>
              <span className="col-producto">
                {it.tipo === 'abono'
                  ? <>{it.nuevo || '—'}<small>{[it.temporalidad, it.packs?.length ? it.packs.join(', ') : null, it.bonificacion].filter(Boolean).join(' · ')}</small></>
                  : it.grupo ? <>{it.grupo.nivel} · {it.grupo.codigo}
                      <small>{grupoTexto(conDias(it.grupo, it.dias))} · {it.dias ? 'anual' : it.grupo.temporalidad}
                        {it.tarifa && it.tarifa !== 'general' ? ` · tarifa ${it.tarifa}` : ''} · {it.libres} libres</small></> : '—'}
                {it.hecho && <span className="etiqueta verde">Ya renovado</span>}
                {!it.hecho && !it.nuevo_id && <span className="etiqueta naranja">No existe en la temporada nueva</span>}
                {!it.hecho && it.tipo === 'curso' && it.nuevo_id && it.libres <= 0 && <span className="etiqueta rojo">Grupo completo</span>}
                {it.baja_pedida && <span className="etiqueta naranja">Tiene la baja pedida</span>}
                {it.justificante && !it.hecho && <span className="etiqueta azul">Pide: {it.justificante}</span>}
                {it.bonificacion_perdida && <span className="etiqueta naranja">El descuento ya no existe: se renueva sin él</span>}
              </span>
              <strong className="col-precio">{it.precio != null ? euros(it.precio) : ''}</strong>
            </label>
          )
        })}
      </div>

      {elegidos.length > 0 && (
        <div className="tarjeta resumen">
          <div className="fila total"><span>A cobrar ahora ({elegidos.length})</span><strong>{euros(total)}</strong></div>
          <p className="nota">Abonos: primer periodo desde el {fecha(t.inicio)}. Cursos: primer trimestre desde octubre.</p>
          <div className="acciones">
            <button className="boton" disabled={ocupado} onClick={() => renovar(true)}>Cobrado: renovar</button>
            <button className="boton secundario" disabled={ocupado} onClick={() => renovar(false)}>Reservar sin cobrar</button>
          </div>
        </div>
      )}
    </div>
  )
}

const sePuede = it => !it.hecho && !!it.nuevo_id && !(it.tipo === 'curso' && it.libres <= 0)
