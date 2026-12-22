import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { euros, fecha } from '../lib/catalogo'
import { hoyMadrid, sumarDias, nombreDia, hora, libres } from '../lib/reservas'

// Caja de recepción: todo se cobra con tarjeta (la ordenanza no permite efectivo)
const GRUPOS = [
  { id: 'entrada_m', titulo: 'Entradas matinales (salida antes de las 17:00)', filtro: a => a.codigo.startsWith('entrada_m') },
  { id: 'entrada_d', titulo: 'Entradas de todo el día', filtro: a => a.codigo.startsWith('entrada_d') },
  { id: 'bono', titulo: 'Bonos de 10 usos (personales, 90 días)', filtro: a => a.categoria === 'bono' },
  { id: 'actividad', titulo: 'Clases sueltas', filtro: a => a.categoria === 'actividad' },
  { id: 'gestion', titulo: 'Tarjeta y pulsera', filtro: a => a.categoria === 'gestion' },
  { id: 'taquilla', titulo: 'Taquillas', filtro: a => a.categoria === 'taquilla' },
  { id: 'abono', titulo: 'Abonos y ampliaciones', filtro: a => ['abono', 'ampliacion'].includes(a.categoria) },
]
// En los botones sobra lo que ya dice el título del grupo
const etiqueta = a => {
  const t = ['entrada', 'bono', 'actividad'].includes(a.categoria) ? a.nombre.split(' · ').slice(-1)[0] : a.nombre
  return t.charAt(0).toUpperCase() + t.slice(1)
}
const nombre = p => [p.nombre, p.apellido1, p.apellido2].filter(Boolean).join(' ')
const activo = a => a.estado === 'activo' && a.fin_periodo >= hoyMadrid()

export default function Caja({ catalogo }) {
  const [vista, setVista] = useState('vender')
  return (
    <div className="caja">
      <div className="pestanas estrecho no-imprimir">
        <button className={vista === 'vender' ? 'activa' : ''} onClick={() => setVista('vender')}>Vender</button>
        <button className={vista === 'hoy' ? 'activa' : ''} onClick={() => setVista('hoy')}>Hoy y cierre</button>
        <button className={vista === 'bonos' ? 'activa' : ''} onClick={() => setVista('bonos')}>Bonos</button>
      </div>
      {vista === 'vender' ? <Vender catalogo={catalogo} /> : vista === 'hoy' ? <Hoy catalogo={catalogo} /> : <Bonos catalogo={catalogo} />}
    </div>
  )
}

function BuscarPersona({ catalogo, persona, setPersona }) {
  const [q, setQ] = useState('')
  const [lista, setLista] = useState([])
  useEffect(() => {
    const t = q.trim().replace(/[,()]/g, ' ')
    if (t.length < 2) { setLista([]); return }
    const h = setTimeout(async () => {
      const { data } = await supabase.from('personas')
        .select('id, nombre, apellido1, apellido2, documento, abonos(id, estado, fin_periodo, productos(nombre, temporalidad))')
        .eq('centro_id', catalogo.centro.id).or(`nombre.ilike.%${t}%,apellido1.ilike.%${t}%,documento.ilike.%${t}%`).limit(8)
      setLista(data || [])
    }, 250)
    return () => clearTimeout(h)
  }, [q])
  if (persona) return (
    <div className="persona-elegida">
      <span><strong>{nombre(persona)}</strong>
        <small>{persona.documento || 'sin documento'} · {persona.abonos.some(activo) ? 'abonado' : 'no abonado'}</small></span>
      <button className="enlace" onClick={() => { setPersona(null); setQ('') }}>Quitar</button>
    </div>
  )
  return (
    <div className="buscar-persona">
      <input className="buscador" placeholder="Persona (opcional): nombre, apellido o DNI" value={q} onChange={e => setQ(e.target.value)} />
      {lista.length > 0 && <div className="sugerencias">
        {lista.map(p => <button key={p.id} onClick={() => { setPersona(p); setLista([]) }}>
          <strong>{nombre(p)}</strong><small>{p.documento} · {p.abonos.some(activo) ? 'abonado' : 'no abonado'}</small></button>)}
      </div>}
      <p className="nota">Hace falta para bonos, taquillas, clases de abonado, abonos y ampliaciones. Si no tiene ficha, créala en Abonados.</p>
    </div>
  )
}

function Vender({ catalogo }) {
  const [articulos, setArticulos] = useState(null)
  const [persona, setPersona] = useState(null)
  const [lineas, setLineas] = useState([])
  const [sesiones, setSesiones] = useState([])
  const [cobrando, setCobrando] = useState(false)
  const [error, setError] = useState(null)
  const [ticket, setTicket] = useState(null)
  const hoy = hoyMadrid()

  useEffect(() => {
    supabase.from('articulos').select('*').eq('temporada_id', catalogo.temporada.id).eq('activo', true).order('orden')
      .then(({ data, error }) => error ? setError(error.message) : setArticulos(data))
    supabase.rpc('sesiones_dias', { p_centro: catalogo.centro.id, p_desde: hoy, p_hasta: sumarDias(hoy, 2) })
      .then(({ data }) => setSesiones((data || []).filter(s => s.se_vende_suelta && !s.cancelada && !s.empezada)))
  }, [])

  const anuales = (persona?.abonos || []).filter(a => activo(a) && a.productos.temporalidad === 'anual')
  const precioLinea = l => (l.art.precio - (l.reducida ? 0.5 : 0)) * l.cantidad
  const total = lineas.reduce((t, l) => t + precioLinea(l), 0)

  function anadir(art) {
    setError(null)
    const unico = ['bono', 'taquilla', 'abono', 'ampliacion'].includes(art.categoria)
    setLineas(ls => {
      const i = ls.findIndex(l => l.art.id === art.id && !l.sesion && !unico)
      if (i >= 0) return ls.map((l, j) => j === i ? { ...l, cantidad: l.cantidad + 1 } : l)
      return [...ls, { key: Math.random(), art, cantidad: 1, reducida: false, sesion: '', abono: anuales[0]?.id || '' }]
    })
  }
  const cambiar = (key, cambios) => setLineas(ls => ls.map(l => l.key === key ? { ...l, ...cambios } : l))
  const quitar = key => setLineas(ls => ls.filter(l => l.key !== key))

  // Lo que falta antes de cobrar, en palabras
  const falta = useMemo(() => {
    for (const l of lineas) {
      if (['persona', 'abonado', 'abono_anual'].includes(l.art.necesita) && !persona) return `«${l.art.nombre}» necesita la persona`
      if (l.art.necesita === 'abonado' && persona && !persona.abonos.some(activo)) return `«${l.art.nombre}» es solo para abonados`
      if (l.art.categoria === 'ampliacion' && !l.abono) return 'Elige el abono anual que se amplía'
      if (l.sesion && !persona) return 'Para reservar la clase hay que elegir a la persona'
    }
    return null
  }, [lineas, persona])

  async function cobrar() {
    if (!confirm(`Cobra ${euros(total)} en el datáfono. ¿Pago aceptado?`)) return
    setCobrando(true); setError(null)
    const payload = lineas.map(l => {
      const [clase, fechaSesion] = l.sesion ? l.sesion.split('|') : []
      return { articulo: l.art.id, cantidad: l.cantidad, reducida: l.reducida,
        ...(clase ? { clase, fecha: fechaSesion } : {}), ...(l.art.categoria === 'ampliacion' ? { abono: l.abono } : {}) }
    })
    const { data, error } = await supabase.rpc('vender', { p_centro: catalogo.centro.id, p_persona: persona?.id ?? null, p_lineas: payload })
    setCobrando(false)
    if (error) return setError(error.message)
    const { data: v } = await supabase.from('ventas').select('*, venta_lineas(*)').eq('id', data.id).single()
    setTicket({ ...v, persona: persona ? nombre(persona) : null })
    setLineas([]); setPersona(null)
  }

  if (ticket) return <Ticket venta={ticket} centro={catalogo.centro} onNueva={() => setTicket(null)} />
  if (!articulos) return <p className="cargando">{error || 'Cargando…'}</p>

  return (
    <div className="caja-venta">
      <div className="caja-catalogo">
        {GRUPOS.map(g => {
          const suyos = articulos.filter(g.filtro)
          if (!suyos.length) return null
          return <section key={g.id}>
            <h3>{g.titulo}</h3>
            <div className="caja-botones">
              {suyos.map(a => <button key={a.id} className="caja-articulo" onClick={() => anadir(a)} title={a.nota || ''}>
                <span>{etiqueta(a)}</span><strong>{euros(a.precio)}</strong></button>)}
            </div>
          </section>
        })}
      </div>

      <aside className="caja-ticket tarjeta">
        <BuscarPersona catalogo={catalogo} persona={persona} setPersona={setPersona} />
        {!lineas.length && <p className="nota">Pulsa un artículo para añadirlo.</p>}
        {lineas.map(l => (
          <div key={l.key} className="caja-linea">
            <div className="fila">
              <span>{l.art.nombre}</span>
              <strong>{euros(precioLinea(l))}</strong>
            </div>
            <div className="caja-linea-opciones">
              {!['bono', 'taquilla', 'abono', 'ampliacion'].includes(l.art.categoria) && !l.sesion && (
                <span className="cantidad">
                  <button onClick={() => l.cantidad > 1 ? cambiar(l.key, { cantidad: l.cantidad - 1 }) : quitar(l.key)}>−</button>
                  {l.cantidad}
                  <button onClick={() => cambiar(l.key, { cantidad: l.cantidad + 1 })}>+</button>
                </span>
              )}
              {l.art.reducible && <label className="casilla pequena">
                <input type="checkbox" checked={l.reducida} onChange={e => cambiar(l.key, { reducida: e.target.checked })} />
                <span>Reducida (−0,50 €)</span></label>}
              {l.art.categoria === 'actividad' && (
                <select value={l.sesion} onChange={e => cambiar(l.key, { sesion: e.target.value, cantidad: 1 })}>
                  <option value="">Sin reservar sesión</option>
                  {sesiones.map(s => <option key={s.clase_id + s.fecha} value={`${s.clase_id}|${s.fecha}`} disabled={!libres(s)}>
                    {nombreDia(s.fecha)} {hora(s.hora)} · {s.actividad}{libres(s) ? ` · ${libres(s)} libres` : ' · completa'}</option>)}
                </select>
              )}
              {l.art.categoria === 'ampliacion' && (
                anuales.length
                  ? <select value={l.abono} onChange={e => cambiar(l.key, { abono: e.target.value })}>
                      {anuales.map(a => <option key={a.id} value={a.id}>{a.productos.nombre}</option>)}
                    </select>
                  : <small className="error-texto">{persona ? 'No tiene abono anual activo' : 'Elige la persona'}</small>
              )}
              <button className="enlace peligro" onClick={() => quitar(l.key)}>Quitar</button>
            </div>
            {l.art.nota && <small className="nota">{l.art.nota}</small>}
          </div>
        ))}
        {lineas.length > 0 && <>
          <div className="fila total"><span>Total</span><strong>{euros(total)}</strong></div>
          {falta && <p className="aviso naranja">{falta}</p>}
          {error && <p className="aviso error">{error}</p>}
          <button className="boton" disabled={!!falta || cobrando} onClick={cobrar}>{cobrando ? 'Cobrando…' : `Cobrar ${euros(total)} con tarjeta`}</button>
          <button className="enlace" onClick={() => setLineas([])}>Vaciar</button>
        </>}
      </aside>
    </div>
  )
}

function Ticket({ venta, centro, onNueva }) {
  const cuando = new Date(venta.created_at).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', dateStyle: 'short', timeStyle: 'short' })
  return (
    <div>
      <div className="ticket">
        <strong>{centro.nombre}</strong>
        <small>Ticket {venta.ano}-{String(venta.numero).padStart(5, '0')} · {cuando}</small>
        {venta.persona && <small>{venta.persona}</small>}
        <hr />
        {venta.venta_lineas.map(l => (
          <div key={l.id} className="ticket-linea">
            <span>{l.cantidad > 1 ? `${l.cantidad} × ` : ''}{l.concepto}
              {l.ref?.actividad && <small>{l.ref.actividad} · {fecha(l.ref.fecha)} {l.ref.hora}</small>}
              {l.ref?.nuevo && <small>Ahora: {l.ref.nuevo}</small>}</span>
            <span>{euros(l.importe)}</span>
          </div>
        ))}
        <hr />
        <div className="ticket-linea total"><span>Total</span><span>{euros(venta.total)}</span></div>
        <small>Pagado con tarjeta</small>
      </div>
      <div className="acciones no-imprimir">
        <button className="boton secundario" onClick={() => window.print()}>Imprimir ticket</button>
        <button className="boton" onClick={onNueva}>Nueva venta</button>
      </div>
    </div>
  )
}

function Hoy({ catalogo }) {
  const [dia, setDia] = useState(hoyMadrid())
  const [resumen, setResumen] = useState(null)
  const [ventas, setVentas] = useState([])
  const [datafono, setDatafono] = useState('')
  const [nota, setNota] = useState('')
  const [error, setError] = useState(null)
  const esHoy = dia === hoyMadrid()

  async function cargar() {
    setError(null)
    const [r, v] = await Promise.all([
      supabase.rpc('resumen_caja', { p_centro: catalogo.centro.id, p_fecha: dia }),
      supabase.from('ventas').select('*, venta_lineas(concepto, cantidad, importe), personas(nombre, apellido1)')
        .eq('centro_id', catalogo.centro.id).eq('fecha', dia).order('numero', { ascending: false }),
    ])
    if (r.error) return setError(r.error.message)
    setResumen(r.data); setVentas(v.data || [])
  }
  useEffect(() => { cargar() }, [dia])

  async function anular(v) {
    const motivo = prompt(`Anular el ticket ${v.numero} (${euros(v.total)}). Devuelve el importe en el datáfono. Motivo:`)
    if (!motivo) return
    const { error } = await supabase.rpc('anular_venta', { p_venta: v.id, p_motivo: motivo })
    if (error) return setError(error.message)
    cargar()
  }
  async function cerrar() {
    const d = datafono === '' ? null : Number(datafono.replace(',', '.'))
    if (!confirm('¿Cerrar la caja de hoy? Después ya no se puede cobrar ni anular hasta mañana.')) return
    const { error } = await supabase.rpc('cerrar_caja', { p_centro: catalogo.centro.id, p_datafono: d, p_nota: nota })
    if (error) return setError(error.message)
    cargar()
  }
  async function reabrir() {
    if (!confirm('¿Reabrir la caja de este día?')) return
    const { error } = await supabase.rpc('reabrir_caja', { p_centro: catalogo.centro.id, p_fecha: dia })
    if (error) return setError(error.message)
    cargar()
  }

  const total = resumen ? Number(resumen.total_caja) + Number(resumen.total_otros) : 0
  const dif = datafono !== '' ? Number(datafono.replace(',', '.')) - total : null
  const c = resumen?.cierre
  return (
    <div>
      <div className="navegar-dia no-imprimir">
        <button className="boton secundario pequeno" onClick={() => setDia(sumarDias(dia, -1))}>←</button>
        <strong>{nombreDia(dia)}</strong>
        <button className="boton secundario pequeno" disabled={esHoy} onClick={() => setDia(sumarDias(dia, 1))}>→</button>
      </div>
      {error && <p className="aviso error">{error}</p>}
      {resumen && <div className="columnas">
        <div>
          <section className="tarjeta resumen">
            <h2>Resumen</h2>
            {resumen.por_categoria.map(x => <div key={x.categoria} className="fila"><span>{NOMBRES[x.categoria] || x.categoria} ({x.unidades})</span><span>{euros(x.importe)}</span></div>)}
            <div className="fila"><strong>Caja ({resumen.ventas} tickets{resumen.anuladas ? `, ${resumen.anuladas} anulados` : ''})</strong><strong>{euros(resumen.total_caja)}</strong></div>
            {resumen.otros.map((o, i) => <div key={i} className="fila"><span>{o.hora} · {o.concepto} · {o.persona}</span><span>{euros(o.importe)}</span></div>)}
            <div className="fila"><strong>Altas, renovaciones, cursos y plazos</strong><strong>{euros(resumen.total_otros)}</strong></div>
            <div className="fila total"><span>Total con tarjeta</span><strong>{euros(total)}</strong></div>
            {c ? <>
              <p className="aviso azul">Caja cerrada{c.total_datafono != null ? `: el datáfono marcaba ${euros(c.total_datafono)} (diferencia ${euros(c.total_datafono - c.total_caja - c.total_otros)})` : ''}.{c.nota ? ` ${c.nota}` : ''}</p>
              <button className="enlace no-imprimir" onClick={reabrir}>Reabrir (solo administración)</button>
            </> : esHoy && <div className="no-imprimir">
              <label>Total del datáfono hoy
                <input inputMode="decimal" value={datafono} onChange={e => setDatafono(e.target.value)} placeholder="Ej. 245,30" /></label>
              {dif != null && !isNaN(dif) && <p className={Math.abs(dif) < 0.005 ? 'aviso azul' : 'aviso naranja'}>
                {Math.abs(dif) < 0.005 ? 'Cuadra.' : `Diferencia de ${euros(dif)}. Revísalo antes de cerrar o explícalo en la nota.`}</p>}
              <label>Nota (opcional)<input value={nota} onChange={e => setNota(e.target.value)} /></label>
              <button className="boton" onClick={cerrar}>Cerrar la caja de hoy</button>
            </div>}
            <button className="boton secundario no-imprimir" onClick={() => window.print()}>Imprimir</button>
          </section>
        </div>
        <div>
          <h2>Tickets</h2>
          {!ventas.length && <p className="nota">Ninguna venta este día.</p>}
          <div className="tabla">
            {ventas.map(v => (
              <div key={v.id} className={`tabla-fila estatica ${v.anulada_at ? 'apagada' : ''}`}>
                <span className="col-nombre"><strong>Nº {v.numero} · {euros(v.total)}</strong>
                  <small>{new Date(v.created_at).toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' })}
                    {v.personas ? ` · ${v.personas.nombre} ${v.personas.apellido1}` : ''}
                    {v.anulada_at ? ` · ANULADO: ${v.motivo_anulacion}` : ''}</small></span>
                <span className="col-producto"><small>{v.venta_lineas.map(l => `${l.cantidad > 1 ? l.cantidad + '× ' : ''}${l.concepto}`).join(', ')}</small></span>
                <span className="col-extra no-imprimir">{esHoy && !c && !v.anulada_at && <button className="enlace peligro" onClick={() => anular(v)}>Anular</button>}</span>
              </div>
            ))}
          </div>
        </div>
      </div>}
    </div>
  )
}
const NOMBRES = { entrada: 'Entradas', bono: 'Bonos', actividad: 'Clases sueltas', gestion: 'Tarjetas y pulseras', taquilla: 'Taquillas', abono: 'Abonos', ampliacion: 'Ampliaciones' }

function Bonos({ catalogo }) {
  const [persona, setPersona] = useState(null)
  const [bonos, setBonos] = useState(null)
  const [msg, setMsg] = useState(null)
  async function cargar() {
    if (!persona) return setBonos(null)
    const { data } = await supabase.from('bonos_usos').select('*').eq('persona_id', persona.id).order('created_at', { ascending: false })
    setBonos(data || [])
  }
  useEffect(() => { cargar() }, [persona?.id])
  async function usar(b) {
    const { data, error } = await supabase.rpc('usar_bono', { p_bono: b.id })
    if (error) return setMsg({ error: error.message })
    setMsg({ ok: `Uso descontado. Le quedan ${data}.` })
    cargar()
  }
  const hoy = hoyMadrid()
  return (
    <div className="estrecho-caja">
      <p className="detalle">Busca a la persona y descuenta un uso cada vez que entra.</p>
      <BuscarPersona catalogo={catalogo} persona={persona} setPersona={p => { setPersona(p); setMsg(null) }} />
      {msg?.ok && <p className="aviso azul">{msg.ok}</p>}
      {msg?.error && <p className="aviso error">{msg.error}</p>}
      {bonos && !bonos.length && <p className="nota">No tiene bonos.</p>}
      <div className="tabla">
        {bonos?.map(b => {
          const vale = b.usos_restantes > 0 && b.caduca >= hoy
          return <div key={b.id} className={`tabla-fila estatica ${vale ? '' : 'apagada'}`}>
            <span className="col-nombre"><strong>{b.nombre}</strong><small>{b.caduca < hoy ? `Caducó el ${fecha(b.caduca)}` : `Caduca el ${fecha(b.caduca)}`}</small></span>
            <span className="col-producto">{b.usos_restantes} de {b.usos_total} usos</span>
            <span className="col-extra">{vale && <button className="boton pequeno" onClick={() => usar(b)}>Entra: −1 uso</button>}</span>
          </div>
        })}
      </div>
    </div>
  )
}
