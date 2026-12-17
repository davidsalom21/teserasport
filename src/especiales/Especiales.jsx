import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { supabase } from '../lib/supabase'
import { euros, fecha } from '../lib/catalogo'
import { DIAS_ES, textoDias } from './HojaEspecial'

const WEB = 'https://www.teserasport.com'
const hora = h => (h || '').slice(0, 5)
const VACIO = { entidad: '', actividad: 'Natación escolar', descripcion: '', fecha_inicio: '', fecha_fin: '', dias: [], hora_inicio: '', hora_fin: '',
  plazas: '', precio_alumno: '', fecha_cobro: '', paga: 'familia', pedir_dni: true, texto_autorizacion: '',
  contacto_nombre: '', contacto_email: '', contacto_telefono: '', notas: '' }

// Recepción: grupos especiales para colegios y entidades
export default function Especiales({ catalogo }) {
  const [grupos, setGrupos] = useState(null)
  const [cuentas, setCuentas] = useState({})
  const [abierto, setAbierto] = useState(null)   // grupo que se está viendo
  const [editando, setEditando] = useState(null) // datos del formulario
  const [version, setVersion] = useState(0)

  useEffect(() => {
    (async () => {
      const [g, i] = await Promise.all([
        supabase.from('grupos_especiales').select('*').eq('centro_id', catalogo.centro.id).order('created_at', { ascending: false }),
        supabase.from('inscripciones_especiales').select('grupo_id, estado').eq('centro_id', catalogo.centro.id),
      ])
      setGrupos(g.data || [])
      const c = {}
      for (const x of i.data || []) if (x.estado !== 'baja') c[x.grupo_id] = (c[x.grupo_id] || 0) + 1
      setCuentas(c)
    })()
  }, [version])

  if (editando) return <Formulario inicial={editando} catalogo={catalogo}
    onGuardado={g => { setEditando(null); setVersion(v => v + 1); setAbierto(g) }} onCancelar={() => setEditando(null)} />
  if (abierto) return <Detalle grupo={abierto} onVolver={() => { setAbierto(null); setVersion(v => v + 1) }}
    onEditar={() => setEditando(abierto)} onCambio={g => setAbierto(g)} />
  if (!grupos) return <p className="cargando">Cargando…</p>

  return (
    <div>
      <div className="fila-titulo">
        <h1>Colegios y grupos especiales</h1>
        <button className="boton" onClick={() => setEditando({ ...VACIO, temporada_id: catalogo.temporada.id })}>Nuevo grupo</button>
      </div>
      <p className="entradilla">Para actividades que piden los colegios u otras entidades. Creas el grupo, mandas el enlace al centro y cada familia rellena su hoja desde el móvil, sin crear cuenta.</p>
      {!grupos.length && <p className="nota">Todavía no hay ningún grupo especial.</p>}
      <div className="tabla">
        {grupos.map(g => (
          <button key={g.id} className="tabla-fila" onClick={() => setAbierto(g)}>
            <span className="col-nombre"><strong>{g.entidad}</strong><small>{g.actividad}</small></span>
            <span className="col-producto">{textoDias(g.dias) || '—'}{g.hora_inicio ? ` · ${hora(g.hora_inicio)}` : ''}<small>{g.fecha_inicio ? fecha(g.fecha_inicio) : ''}</small></span>
            <span className="col-extra">{!g.abierto && <span className="etiqueta gris">Cerrado</span>}</span>
            <strong className="col-precio">{cuentas[g.id] || 0}{g.plazas ? `/${g.plazas}` : ''}</strong>
          </button>
        ))}
      </div>
    </div>
  )
}

function Formulario({ inicial, catalogo, onGuardado, onCancelar }) {
  const [f, setF] = useState(() => Object.fromEntries(Object.entries({ ...VACIO, ...inicial }).map(([k, v]) => [k, v ?? (typeof VACIO[k] === 'boolean' ? false : '')])))
  const [error, setError] = useState(null)
  const [guardando, setGuardando] = useState(false)
  const set = k => e => setF(x => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  const campo = (k, etiqueta, props = {}) => <label className={props.ancho ? 'ancho' : ''}>{etiqueta}
    <input value={f[k]} onChange={set(k)} {...Object.fromEntries(Object.entries(props).filter(([p]) => p !== 'ancho'))} /></label>
  const dia = d => setF(x => ({ ...x, dias: x.dias.includes(d) ? x.dias.filter(y => y !== d) : [...x.dias, d] }))

  async function guardar() {
    if (!f.entidad.trim() || !f.actividad.trim()) return setError('Faltan el colegio o entidad y la actividad.')
    setGuardando(true); setError(null)
    const fila = {
      centro_id: catalogo.centro.id, temporada_id: f.temporada_id || catalogo.temporada.id,
      entidad: f.entidad.trim(), actividad: f.actividad.trim(), descripcion: f.descripcion.trim() || null,
      fecha_inicio: f.fecha_inicio || null, fecha_fin: f.fecha_fin || null, dias: f.dias,
      hora_inicio: f.hora_inicio || null, hora_fin: f.hora_fin || null,
      plazas: f.plazas ? Number(f.plazas) : null, precio_alumno: f.precio_alumno !== '' ? Number(f.precio_alumno) : null,
      fecha_cobro: f.fecha_cobro || null, paga: f.paga, pedir_dni: f.pedir_dni,
      texto_autorizacion: f.texto_autorizacion.trim() || null,
      contacto_nombre: f.contacto_nombre.trim() || null, contacto_email: f.contacto_email.trim() || null,
      contacto_telefono: f.contacto_telefono.trim() || null, notas: f.notas.trim() || null, updated_at: new Date().toISOString(),
    }
    const q = inicial.id ? supabase.from('grupos_especiales').update(fila).eq('id', inicial.id) : supabase.from('grupos_especiales').insert(fila)
    const { data, error } = await q.select('*').single()
    setGuardando(false)
    if (error) return setError(error.message)
    onGuardado(data)
  }

  return (
    <div>
      <button className="enlace" onClick={onCancelar}>← Volver</button>
      <h1>{inicial.id ? 'Editar grupo especial' : 'Nuevo grupo especial'}</h1>
      <section className="tarjeta">
        <div className="rejilla">
          {campo('entidad', 'Colegio o entidad *', { placeholder: 'IES Arabista Ribera' })}
          {campo('actividad', 'Actividad *')}
          <label className="ancho">Descripción para las familias<textarea rows="2" value={f.descripcion} onChange={set('descripcion')} placeholder="Opcional: qué harán, qué tienen que traer…" /></label>
          {campo('fecha_inicio', 'Empieza', { type: 'date' })}
          {campo('fecha_fin', 'Acaba', { type: 'date' })}
          <div className="ancho">
            <span className="etiqueta-campo">Días</span>
            <div className="familia">{Object.keys(DIAS_ES).map(d => <button key={d} className={f.dias.includes(d) ? 'activo' : ''} onClick={() => dia(d)}>{DIAS_ES[d]}</button>)}</div>
          </div>
          {campo('hora_inicio', 'Hora de inicio', { type: 'time' })}
          {campo('hora_fin', 'Hora de fin', { type: 'time' })}
          {campo('plazas', 'Plazas (vacío = sin límite)', { type: 'number', min: 1 })}
          {campo('precio_alumno', 'Precio por alumno (€)', { type: 'number', min: 0, step: '0.01' })}
          <label>¿Quién paga?
            <select value={f.paga} onChange={set('paga')}>
              <option value="familia">Cada familia, por domiciliación</option>
              <option value="entidad">El colegio o la entidad</option>
            </select>
          </label>
          {f.paga === 'familia' && campo('fecha_cobro', 'Fecha del cobro', { type: 'date' })}
          <label className="ancho">Texto de la autorización<textarea rows="3" value={f.texto_autorizacion} onChange={set('texto_autorizacion')}
            placeholder={f.paga === 'familia' ? 'Si lo dejas vacío: «Declaro que los datos bancarios corresponden a una cuenta de la que soy titular y autorizo el cargo de…»' : 'Si lo dejas vacío: «Autorizo a mi hijo o hija a participar en la actividad…»'} /></label>
          <label className="casilla ancho"><input type="checkbox" checked={f.pedir_dni} onChange={set('pedir_dni')} /><span>Pedir fecha de nacimiento y DNI del alumno</span></label>
        </div>
      </section>
      <section className="tarjeta">
        <h2>Contacto en el colegio</h2>
        <div className="rejilla">
          {campo('contacto_nombre', 'Persona de contacto')}
          {campo('contacto_telefono', 'Teléfono', { type: 'tel' })}
          {campo('contacto_email', 'Correo', { type: 'email', ancho: true })}
          <label className="ancho">Notas internas<textarea rows="2" value={f.notas} onChange={set('notas')} /></label>
        </div>
      </section>
      {error && <p className="aviso error">{error}</p>}
      <div className="acciones">
        <button className="boton" disabled={guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar'}</button>
        <button className="boton secundario" onClick={onCancelar}>Cancelar</button>
      </div>
    </div>
  )
}

function Detalle({ grupo: g, onVolver, onEditar, onCambio }) {
  const [inscritos, setInscritos] = useState(null)
  const [qr, setQr] = useState(null)
  const [copiado, setCopiado] = useState(false)
  const [imprimir, setImprimir] = useState(false)
  const enlace = `${WEB}/i/${g.token}`
  const cobra = g.paga === 'familia' && Number(g.precio_alumno) > 0

  const cargar = () => supabase.from('inscripciones_especiales').select('*').eq('grupo_id', g.id).order('apellidos').then(({ data }) => setInscritos(data || []))
  useEffect(() => { cargar() }, [g.id])
  useEffect(() => { QRCode.toDataURL(enlace, { margin: 1, width: 360 }).then(setQr) }, [enlace])

  const activos = (inscritos || []).filter(i => i.estado !== 'baja')
  const total = activos.length * Number(g.precio_alumno || 0)

  async function abrirCerrar() {
    const { data } = await supabase.from('grupos_especiales').update({ abierto: !g.abierto }).eq('id', g.id).select('*').single()
    if (data) onCambio(data)
  }
  async function estado(i, e) {
    await supabase.from('inscripciones_especiales').update({ estado: e }).eq('id', i.id)
    cargar()
  }
  function excel() {
    // CSV con punto y coma: Excel lo abre bien con tildes (BOM UTF-8)
    const cab = ['Apellidos', 'Nombre', 'Nacimiento', 'DNI alumno', 'Teléfono', 'Correo', 'Dirección', 'Población', 'CP',
      ...(cobra ? ['Titular', 'DNI titular', 'Banco', 'IBAN', 'Importe', 'Referencia mandato', 'Fecha firma'] : []), 'Estado']
    const filas = (inscritos || []).map(i => [i.apellidos, i.nombre, i.fecha_nacimiento || '', i.dni || '', i.telefono || '', i.email || '',
      i.direccion || '', i.poblacion || '', i.codigo_postal || '',
      ...(cobra ? [i.titular_nombre || '', i.titular_dni || '', i.banco || '', i.iban || '', i.estado === 'baja' ? '0' : String(g.precio_alumno).replace('.', ','),
        i.id.replace(/-/g, '').slice(0, 20).toUpperCase(), i.firmado_at ? i.firmado_at.slice(0, 10) : ''] : []), i.estado])
    const csv = '\ufeff' + [cab, ...filas].map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    a.download = `${g.entidad} - ${g.actividad}.csv`.replace(/[\\/:*?"<>|]/g, '')
    a.click()
  }

  if (imprimir) return <Hojas grupo={g} inscritos={activos} onVolver={() => setImprimir(false)} />

  return (
    <div>
      <button className="enlace" onClick={onVolver}>← Volver</button>
      <div className="fila-titulo">
        <h1>{g.entidad}</h1>
        <button className="boton secundario" onClick={onEditar}>Editar</button>
      </div>
      <div className="tarjeta resumen">
        <div className="fila"><span>Actividad</span><strong>{g.actividad}</strong></div>
        {(g.fecha_inicio || g.fecha_fin) && <div className="fila"><span>Fechas</span><strong>{g.fecha_inicio ? fecha(g.fecha_inicio) : ''}{g.fecha_fin ? ` – ${fecha(g.fecha_fin)}` : ''}</strong></div>}
        {(g.dias?.length > 0 || g.hora_inicio) && <div className="fila"><span>Horario</span><strong>{textoDias(g.dias)}{g.hora_inicio ? ` · ${hora(g.hora_inicio)}${g.hora_fin ? `–${hora(g.hora_fin)}` : ''}` : ''}</strong></div>}
        <div className="fila"><span>Precio</span><strong>{g.precio_alumno != null ? euros(g.precio_alumno) : '—'} · {g.paga === 'familia' ? `cada familia${g.fecha_cobro ? `, cobro el ${fecha(g.fecha_cobro)}` : ''}` : 'paga el centro'}</strong></div>
        {g.contacto_nombre && <div className="fila"><span>Contacto</span><strong>{g.contacto_nombre}{g.contacto_telefono ? ` · ${g.contacto_telefono}` : ''}{g.contacto_email ? ` · ${g.contacto_email}` : ''}</strong></div>}
        <div className="fila total"><span>Inscritos</span><strong>{activos.length}{g.plazas ? ` de ${g.plazas}` : ''}{Number(g.precio_alumno) > 0 ? ` · ${euros(total)}` : ''}</strong></div>
      </div>

      <section className="tarjeta enlace-grupo">
        <h2>Enlace para las familias</h2>
        <p className="detalle">Mándalo al colegio para que lo reparta. Cada familia rellena una hoja por alumno.</p>
        <div className="enlace-caja"><code>{enlace}</code>
          <button className="boton secundario" onClick={() => { navigator.clipboard.writeText(enlace); setCopiado(true); setTimeout(() => setCopiado(false), 2000) }}>{copiado ? 'Copiado' : 'Copiar'}</button></div>
        {qr && <div className="qr"><img src={qr} alt="Código QR del enlace" /><a className="enlace" href={qr} download={`QR ${g.entidad}.png`}>Descargar el QR</a></div>}
        <label className="casilla"><input type="checkbox" checked={g.abierto} onChange={abrirCerrar} /><span>Inscripciones abiertas</span></label>
      </section>

      <div className="fila-titulo">
        <h2>Inscritos ({activos.length})</h2>
        <div className="acciones pequeno">
          <button className="boton secundario" disabled={!activos.length} onClick={() => setImprimir(true)}>Imprimir hojas</button>
          <button className="boton secundario" disabled={!inscritos?.length} onClick={excel}>{cobra ? 'Excel para el banco' : 'Descargar Excel'}</button>
        </div>
      </div>
      {!inscritos ? <p className="cargando">Cargando…</p> : !inscritos.length ? <p className="nota">Todavía no ha llegado ninguna hoja.</p> : (
        <div className="tabla">
          {inscritos.map(i => (
            <div key={i.id} className={`tabla-fila estatica ${i.estado === 'baja' ? 'apagada' : ''}`}>
              <span className="col-nombre"><strong>{i.apellidos}, {i.nombre}</strong><small>{i.fecha_nacimiento ? fecha(i.fecha_nacimiento) : ''}{i.telefono ? ` · ${i.telefono}` : ''}</small></span>
              <span className="col-producto">{cobra ? (i.iban ? `${i.titular_nombre} · ····${i.iban.slice(-4)}` : 'Datos bancarios ya borrados') : (i.email || '')}<small>Firmado por {i.firma_nombre} el {fecha(i.firmado_at.slice(0, 10))}</small></span>
              <span className="col-extra">
                {i.estado === 'baja' ? <span className="etiqueta gris">Baja</span> : i.estado === 'revisada' ? <span className="etiqueta verde">Revisada</span> : <span className="etiqueta azul">Nueva</span>}
              </span>
              <span className="col-precio acciones pequeno">
                {i.estado === 'recibida' && <button className="enlace" onClick={() => estado(i, 'revisada')}>Revisada</button>}
                {i.estado !== 'baja' ? <button className="enlace peligro" onClick={() => confirm(`¿Dar de baja a ${i.nombre} ${i.apellidos}? No se le cobrará.`) && estado(i, 'baja')}>Baja</button>
                  : <button className="enlace" onClick={() => estado(i, 'recibida')}>Recuperar</button>}
              </span>
            </div>
          ))}
        </div>
      )}
      <p className="nota">Los datos bancarios solo los ve el personal de recepción y se borran solos 60 días después del cobro o del final de la actividad.</p>
    </div>
  )
}

// Una hoja por alumno, como la de papel, para firmar si el banco lo pide
function Hojas({ grupo: g, inscritos, onVolver }) {
  const cobra = g.paga === 'familia' && Number(g.precio_alumno) > 0
  return (
    <div>
      <div className="acciones no-imprimir">
        <button className="enlace" onClick={onVolver}>← Volver</button>
        <button className="boton" onClick={() => window.print()}>Imprimir</button>
      </div>
      {inscritos.map(i => (
        <article key={i.id} className="hoja-escolar">
          <h2>Inscripción {g.actividad} · {g.entidad}</h2>
          <p className="detalle">{g.fecha_inicio ? `Del ${fecha(g.fecha_inicio)}${g.fecha_fin ? ` al ${fecha(g.fecha_fin)}` : ''}` : ''}{g.dias?.length ? ` · ${textoDias(g.dias)}` : ''}{g.hora_inicio ? ` · ${hora(g.hora_inicio)}` : ''}</p>
          <h3>1. Datos del alumno o alumna</h3>
          <dl>
            <dt>Nombre</dt><dd>{i.nombre}</dd><dt>Apellidos</dt><dd>{i.apellidos}</dd>
            <dt>Fecha de nacimiento</dt><dd>{i.fecha_nacimiento ? fecha(i.fecha_nacimiento) : ''}</dd><dt>DNI</dt><dd>{i.dni || ''}</dd>
            <dt>Dirección</dt><dd>{i.direccion || ''}</dd><dt>Población</dt><dd>{i.poblacion || ''} {i.codigo_postal || ''}</dd>
            <dt>Teléfono</dt><dd>{i.telefono || ''}</dd><dt>Correo</dt><dd>{i.email || ''}</dd>
          </dl>
          {cobra && <>
            <h3>2. Datos bancarios</h3>
            <dl>
              <dt>Banco</dt><dd>{i.banco || ''}</dd><dt>Titular</dt><dd>{i.titular_nombre || ''}</dd>
              <dt>DNI del titular</dt><dd>{i.titular_dni || ''}</dd><dt>IBAN</dt><dd>{i.iban ? i.iban.replace(/(.{4})/g, '$1 ') : 'borrado'}</dd>
            </dl>
          </>}
          <h3>{cobra ? '3' : '2'}. Autorización</h3>
          <p>{g.texto_autorizacion || (cobra
            ? `Declaro que los datos bancarios de esta hoja corresponden a una cuenta de la que soy titular y autorizo el cargo de ${euros(g.precio_alumno)}${g.fecha_cobro ? ` el ${fecha(g.fecha_cobro)}` : ''} por la actividad ${g.actividad}.`
            : `Autorizo a mi hijo o hija a participar en la actividad ${g.actividad}.`)}</p>
          <p className="detalle">Aceptado online por {i.firma_nombre} el {new Date(i.firmado_at).toLocaleString('es-ES')}.</p>
          <div className="firma">Firma del titular</div>
        </article>
      ))}
    </div>
  )
}
