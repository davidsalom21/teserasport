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
  const [destino, setDestino] = useState({})      // curso → grupo elegido de la temporada siguiente (su mismo grupo o uno del nivel recomendado)
  const [codigos, setCodigos] = useState({})

  async function cargar() {
    const { data, error } = await supabase.rpc('renovables_mostrador', { p_persona: persona.id })
    if (error) return alert(error.message)
    // Si AquaCurs recomienda otro nivel, se propone el primer grupo de ese nivel con plaza
    const d = {}
    for (const it of data.items) if (it.alternativas?.length) d[it.id] = it.alternativas.find(a => a.libres > 0)?.id || null
    const items = data.items.map(it => elegir(it, d[it.id]))
    setDatos({ ...data, items }); setDestino(d)
    const m = {}
    for (const it of items) if (sePuede(it) && !it.baja_pedida) m[it.id] = true
    setMarcados(m)
  }
  useEffect(() => { cargar() }, [persona.id])

  const volver = <button className="enlace" onClick={onVolver}>← Volver a abonados</button>
  if (!datos) return <div>{volver}<p className="cargando">Cargando…</p></div>

  const t = datos.temporada
  function cambiarDestino(it, gid) {
    setDestino(d => ({ ...d, [it.id]: gid }))
    const nuevo = elegir(it, gid)
    setDatos(x => ({ ...x, items: x.items.map(y => y.id === it.id ? nuevo : y) }))
    setMarcados(m => ({ ...m, [it.id]: sePuede(nuevo) }))
  }
  async function guardarCodigo(it) {
    const c = parseInt(codigos[it.persona_id], 10)
    if (!c) return
    const { error } = await supabase.from('personas').update({ codigo_aquacurs: c }).eq('id', it.persona_id)
    if (error) return alert(error.code === '23505' ? 'Ese código ya está puesto a otra persona.' : error.message)
    alert('Guardado. El nivel recomendado llegará en la próxima sincronización (cada hora), si coordinación ya lo ha enviado.')
    cargar()
  }
  const elegidos = datos.items.filter(it => marcados[it.id])
  const total = elegidos.reduce((s, it) => s + Number(it.precio || 0), 0)

  async function renovar(cobrado) {
    setOcupado(true)
    const { data, error } = await supabase.rpc('renovar_mostrador', {
      p_items: elegidos.map(it => ({ tipo: it.tipo, id: it.id, grupo: destino[it.id] || undefined })), p_cobrado: cobrado,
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
            <div key={it.id} className={`tabla-fila renovable${ok ? '' : ' apagada'}`}>
              <input type="checkbox" aria-label={`Renovar ${it.persona}: ${it.actual}`} disabled={!ok || ocupado} checked={!!marcados[it.id]}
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
                {it.tipo === 'curso' && it.recomendado && it.recomendado !== it.nivel &&
                  <span className="etiqueta verde">AquaCurs recomienda: {it.recomendado}</span>}
                {it.tipo === 'curso' && !it.hecho && it.alternativas?.length > 0 &&
                  <select className="destino" value={destino[it.id] || ''} disabled={ocupado}
                    onChange={e => cambiarDestino(it, e.target.value || null)}>
                    {it._propio && <option value="">Su mismo grupo · {it._propio.codigo} · {grupoTexto(conDias(it._propio, it.dias))} · {it._propioLibres} libres</option>}
                    {it.alternativas.map(a => <option key={a.id} value={a.id} disabled={a.libres <= 0}>
                      {a.nivel} · {a.codigo} · {grupoTexto(conDias(a, it.dias))} · {a.libres > 0 ? `${a.libres} libres` : 'completo'}</option>)}
                  </select>}
                {it.tipo === 'curso' && !it.hecho && !it.con_aquacurs && <span className="sin-aquacurs">
                  <small>Sin enlazar con AquaCurs (no llega su nivel recomendado).</small>
                  <input inputMode="numeric" placeholder="Código DeporVision" value={codigos[it.persona_id] || ''}
                    onChange={e => setCodigos(c => ({ ...c, [it.persona_id]: e.target.value.replace(/\D/g, '') }))} />
                  <button className="enlace" onClick={() => guardarCodigo(it)}>Enlazar</button>
                </span>}
                {it.baja_pedida && <span className="etiqueta naranja">Tiene la baja pedida</span>}
                {it.justificante && !it.hecho && <span className="etiqueta azul">Pide: {it.justificante}</span>}
                {it.bonificacion_perdida && <span className="etiqueta naranja">El descuento ya no existe: se renueva sin él</span>}
              </span>
              <strong className="col-precio">{it.precio != null ? euros(it.precio) : ''}</strong>
            </div>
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

// Aplica a un curso el grupo de destino elegido (null = su mismo grupo): cambia grupo, precio y plazas mostrados
function elegir(it, gid) {
  if (it.tipo !== 'curso' || !it.alternativas?.length) return it
  const base = it._propio !== undefined ? it : { ...it, _propio: it.grupo, _propioId: it.nuevo_id, _propioLibres: it.libres, _propioPrecio: it.precio, _propioTarifa: it.tarifa }
  const a = gid && base.alternativas.find(x => x.id === gid)
  return a
    ? { ...base, grupo: a, nuevo_id: a.id, libres: a.libres, precio: a.precio, tarifa: a.tarifa }
    : { ...base, grupo: base._propio, nuevo_id: base._propioId, libres: base._propioLibres, precio: base._propioPrecio, tarifa: base._propioTarifa }
}
