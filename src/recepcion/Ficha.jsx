import { useEffect, useState } from 'react'
import { supabase, avisar } from '../lib/supabase'
import { euros, edadEn, MODALIDADES } from '../lib/catalogo'
import { etiquetasTrainingym } from '../lib/etiquetas'
import { SELECT_SOLICITUD } from './Recepcion'
import { grupoTexto, conDias } from '../lib/cursos'
import { Permisos } from '../lib/consentimientos'

const ESTADO = {
  enviada: 'Enviada', en_revision: 'En revisión', requiere_correccion: 'Esperando corrección',
  aprobada: 'Aprobada · falta recoger pulsera', rechazada: 'Rechazada', completada: 'Completada', anulada: 'Anulada', borrador: 'Borrador',
}

export default function Ficha({ id, user, onVolver }) {
  const [s, setS] = useState(null)
  const [urls, setUrls] = useState({})
  const [accion, setAccion] = useState(null)       // 'correccion' | 'rechazo'
  const [motivo, setMotivo] = useState('')
  const [ocupado, setOcupado] = useState(false)

  async function cargar() {
    const { data, error } = await supabase.from('solicitudes').select(SELECT_SOLICITUD).eq('id', id).single()
    if (error) return alert(error.message)
    if (data.estado === 'enviada') {
      await supabase.from('solicitudes').update({ estado: 'en_revision' }).eq('id', id)
      data.estado = 'en_revision'
    }
    setS(data)
    const u = {}
    for (const d of data.documentos) if (d.storage_path) {
      const { data: f } = await supabase.storage.from('justificantes').createSignedUrl(d.storage_path, 600)
      if (f) u[d.id] = f.signedUrl
    }
    setUrls(u)
  }
  useEffect(() => { cargar() }, [id])

  if (!s) return <p className="cargando">Cargando…</p>
  const p = s.personas
  const edad = edadEn(p.fecha_nacimiento)
  const pendientes = s.documentos.filter(d => d.estado === 'pendiente')
  const ahora = () => new Date().toISOString()

  // Cierra los justificantes: se marca el resultado y se borra el archivo
  async function cerrarDocumentos(estado) {
    for (const d of pendientes) {
      if (d.storage_path) await supabase.storage.from('justificantes').remove([d.storage_path])
      const { error } = await supabase.from('documentos').update({
        estado, validado_por: user.id, validado_at: ahora(), storage_path: null, archivo_borrado_at: ahora(),
      }).eq('id', d.id)
      if (error) throw error
    }
  }

  async function cambiar(estado, extra = {}, docs = null) {
    setOcupado(true)
    try {
      if (docs) await cerrarDocumentos(docs)
      const { error } = await supabase.from('solicitudes')
        .update({ estado, revisada_por: user.id, revisada_at: ahora(), ...extra }).eq('id', id)
      if (error) throw error
      avisar(id)
      onVolver()
    } catch (e) {
      alert(e.message)
      setOcupado(false)
    }
  }

  const modalidad = MODALIDADES.find(m => m.id === s.productos?.modalidad)?.nombre
  const f = d => d ? new Date(d + 'T12:00').toLocaleDateString('es-ES') : '—'
  async function anularBaja() {
    if (!confirm('¿Anular la baja? Todo seguirá como antes de pedirla.')) return
    setOcupado(true)
    const { error } = await supabase.rpc('anular_solicitud', { p_solicitud: s.id })
    setOcupado(false)
    if (error) return alert(error.message)
    avisar(s.id)
    cargar()
  }
  async function alargar() {
    setOcupado(true)
    const { error } = await supabase.rpc('alargar_reserva', { p_solicitud: s.id, p_dias: 2 })
    setOcupado(false)
    if (error) return alert(error.message)
    cargar()
  }
  const fechaAceptando = s.tipo === 'baja_curso' ? s.inscripcion?.fin_periodo : s.abono?.fin_periodo
  const direccion = [p.via, p.numero, p.piso && `${p.piso}º`, p.puerta && `pta. ${p.puerta}`].filter(Boolean).join(', ')
  const campos = [
    ['Documento', p.documento], ['Nombre', p.nombre], ['Primer apellido', p.apellido1], ['Segundo apellido', p.apellido2],
    ['Fecha de nacimiento', p.fecha_nacimiento && new Date(p.fecha_nacimiento).toLocaleDateString('es-ES')],
    ['Sexo', p.sexo], ['Correo', p.email], ['Móvil', p.telefono], ['Otro teléfono', p.telefono2],
    ['Dirección', direccion], ['Código postal', p.codigo_postal], ['Municipio', p.municipio],
  ]
  const responsable = p.resp_nombre && [
    ['Responsable', `${p.resp_nombre} ${p.resp_apellidos || ''}`.trim()], ['DNI responsable', p.resp_documento],
    ['Teléfono responsable', p.resp_telefono], ['Correo responsable', p.resp_email],
  ]

  return (
    <div className="ficha">
      <button className="enlace" onClick={onVolver}>← Volver a la lista</button>
      <div className="ficha-cabecera">
        <h1>{p.nombre} {p.apellido1} {p.apellido2}</h1>
        <span className="etiqueta azul">{ESTADO[s.estado]}</span>
      </div>
      <p className="detalle">{edad != null && `${edad} años · `}Solicitud del {new Date(s.created_at).toLocaleString('es-ES')}</p>

      <div className="columnas">
        <div>
          {s.abono && (
            <section className="tarjeta resumen">
              <h2>{s.tipo === 'baja' ? 'Baja de' : 'Abono actual'}</h2>
              <Fila k="Producto" v={s.abono.productos.nombre} />
              <Fila k="Pago" v={`${s.abono.productos.temporalidad} · ${euros(s.abono.precio)}`} />
              <Fila k="Pagado hasta" v={f(s.abono.fin_periodo)} />
              <div className="fila total"><span>{s.tipo === 'baja' ? 'Último día de uso' : 'Cambio desde el día siguiente a'}</span><strong>{f(s.fecha_efecto)}</strong></div>
              {s.fuera_plazo && <p className="aviso naranja">Pedido después del día 24 (dentro del margen). Puedes darle la baja este periodo
                o dejarla para el siguiente.</p>}
            </section>
          )}
          {s.tipo === 'baja_curso' && s.grupo && s.inscripcion && (
            <section className="tarjeta resumen">
              <h2>Baja del curso</h2>
              <Fila k="Grupo" v={`${s.grupo.nivel} · ${s.grupo.codigo}`} />
              <Fila k="Horario" v={grupoTexto(conDias(s.grupo, s.dias))} />
              <Fila k="Precio" v={`${euros(s.inscripcion.precio)} · ${s.grupo.temporalidad}`} />
              <Fila k={s.inscripcion.fecha_inicio > s.fecha_efecto ? 'Empezaba el' : 'Pagado hasta'}
                v={f(s.inscripcion.fecha_inicio > s.fecha_efecto ? s.inscripcion.fecha_inicio : s.inscripcion.fin_periodo)} />
              <div className="fila total"><span>Último día de clase</span><strong>{s.inscripcion.fecha_inicio > s.fecha_efecto ? 'No llega a empezar' : f(s.fecha_efecto)}</strong></div>
              {s.fuera_plazo && <p className="aviso naranja">Pedida después del día 15. Puedes darle la baja este trimestre o cobrarle uno más.</p>}
            </section>
          )}
          {s.tipo === 'curso' && s.grupo && (
            <section className="tarjeta resumen">
              <h2>Curso</h2>
              <Fila k="Grupo" v={`${s.grupo.nivel} · ${s.grupo.codigo}`} />
              <Fila k="Horario" v={grupoTexto(conDias(s.grupo, s.dias))} />
              <Fila k="Monitor" v={s.grupo.monitor || '—'} />
              <Fila k="Empieza" v={f(s.inicio_curso)} />
              <Fila k="Tarifa" v={s.tarifa === 'hermano' ? 'Hermano' : s.tarifa === 'abonado' ? 'Abonado (−30 %)' : 'General'} />
              <div className="fila total"><span>A cobrar ahora</span><strong>{euros(s.importe_inicial ?? s.precio)}</strong></div>
              {s.dos_plazos && <p className="aviso azul">Paga en dos plazos: {euros(s.importe_inicial)} ahora y {euros(s.precio - s.importe_inicial)} antes del 30 de noviembre.</p>}
            </section>
          )}
          {s.productos && (
          <section className="tarjeta resumen">
            <h2>{s.tipo === 'cambio' ? 'Abono nuevo' : 'Abono'}</h2>
            <Fila k="Producto" v={s.productos.nombre} />
            <Fila k="Pago" v={s.productos.temporalidad} />
            {s.productos.tipo !== 'pack' && <Fila k="Horario" v={modalidad} />}
            {s.packs.length > 0 && <Fila k="Packs" v={s.packs.join(', ')} />}
            <Fila k="Descuento" v={s.bonificaciones ? `${s.bonificaciones.nombre} (−${Number(s.bonificaciones.porcentaje)} %)` : 'Ninguno'} />
            {s.importe_inicial != null && Number(s.importe_inicial) !== Number(s.precio) && s.tipo !== 'cambio' ? <>
              <Fila k={`Precio ${s.productos.temporalidad}`} v={euros(s.precio)} />
              <div className="fila total"><span>A cobrar ahora</span><strong>{euros(s.importe_inicial)}</strong></div>
              <p className={s.dos_plazos ? 'aviso azul' : 'nota'}>{s.dos_plazos
                ? `Paga en dos plazos: ${euros(s.importe_inicial)} ahora y ${euros(s.precio - s.importe_inicial)} antes del 30 de noviembre.`
                : `${s.nota_importe}. Los siguientes periodos, el precio completo.`}</p>
            </> : <div className="fila total"><span>{s.tipo === 'cambio' ? 'Nuevo precio' : 'A cobrar'}</span><strong>{euros(s.precio)}</strong></div>}
            <p className="nota">Trainingym: {etiquetasTrainingym(s.productos, s.packs).join(' · ')}</p>
          </section>
          )}

          {s.documentos.length > 0 && (
            <section className="tarjeta">
              <h2>Justificante</h2>
              {s.bonificaciones && <p className="nota">Debe ser: {s.bonificaciones.documento_requerido}</p>}
              {s.documentos.map(d => (
                <div key={d.id} className="documento">
                  {urls[d.id]
                    ? (/\.pdf$/i.test(d.storage_path)
                        ? <a className="boton secundario" href={urls[d.id]} target="_blank" rel="noreferrer">Abrir PDF</a>
                        : <a href={urls[d.id]} target="_blank" rel="noreferrer"><img src={urls[d.id]} alt="Justificante" /></a>)
                    : <p className="detalle">
                        {d.estado === 'validado' ? 'Validado' : d.estado === 'rechazado' ? 'No válido' : 'Pendiente'}
                        {d.archivo_borrado_at && ` · archivo borrado el ${new Date(d.archivo_borrado_at).toLocaleDateString('es-ES')}`}
                      </p>}
                </div>
              ))}
              {pendientes.length > 0 && <p className="nota">Al aprobar o pedir corrección, el archivo se borra.</p>}
            </section>
          )}
        </div>

        {p && <Permisos persona={p} via="recepcion" edad={s.productos && (s.productos.tipo === 'todo_incluido' || s.productos.usos_libres?.includes('gimnasio')) ? edadEn(p.fecha_nacimiento) : null} />}

        <section className="tarjeta">
          <h2>Datos para DeporVision</h2>
          <p className="nota">Pulsa un dato para copiarlo.</p>
          {[...campos, ...(responsable || [])].filter(([, v]) => v).map(([k, v]) => <Copiable key={k} k={k} v={v} />)}
        </section>
      </div>

      {s.motivo_correccion && <p className="aviso naranja">Motivo indicado: {s.motivo_correccion}</p>}

      {['en_revision', 'enviada'].includes(s.estado) && !accion && (
        <div className="acciones">
          {['alta', 'curso'].includes(s.tipo) && <button className="boton" disabled={ocupado} onClick={() => cambiar('aprobada', { motivo_correccion: null }, 'validado')}>
            Aprobar
          </button>}
          {['baja', 'cambio', 'baja_curso'].includes(s.tipo) && s.fuera_plazo && <>
            <button className="boton" disabled={ocupado}
              onClick={() => cambiar('completada', { motivo_correccion: null, fecha_efecto: fechaAceptando, fuera_plazo: false }, 'validado')}>
              {s.tipo !== 'cambio' ? 'Dar margen' : 'Aplicar ya'}: hasta el {f(fechaAceptando)}
            </button>
            <button className="boton secundario" disabled={ocupado} onClick={() => cambiar('completada', { motivo_correccion: null }, 'validado')}>
              Siguiente periodo: hasta el {f(s.fecha_efecto)}
            </button>
          </>}
          {['baja', 'cambio', 'baja_curso'].includes(s.tipo) && !s.fuera_plazo &&
            <button className="boton" disabled={ocupado} onClick={() => cambiar('completada', { motivo_correccion: null }, 'validado')}>
              {s.tipo !== 'cambio' ? 'Confirmar baja' : 'Aplicar cambio'}
            </button>}
          <button className="boton secundario" onClick={() => setAccion('correccion')}>Pedir corrección</button>
          <button className="boton secundario peligro" onClick={() => setAccion('rechazo')}>Rechazar</button>
        </div>
      )}

      {accion && (
        <div className="tarjeta">
          <label>{accion === 'correccion' ? '¿Qué tiene que corregir?' : '¿Por qué se rechaza?'}
            <textarea rows={3} value={motivo} onChange={e => setMotivo(e.target.value)}
              placeholder={accion === 'correccion' ? 'Ej.: el certificado está caducado, sube uno actual.' : ''} />
          </label>
          <p className="nota">El usuario verá este texto en su cuenta.</p>
          <div className="acciones">
            <button className="boton" disabled={!motivo.trim() || ocupado}
              onClick={() => cambiar(accion === 'correccion' ? 'requiere_correccion' : 'rechazada',
                { motivo_correccion: motivo.trim() }, 'rechazado')}>
              {accion === 'correccion' ? 'Enviar al usuario' : 'Rechazar solicitud'}
            </button>
            <button className="boton secundario" onClick={() => { setAccion(null); setMotivo('') }}>Cancelar</button>
          </div>
        </div>
      )}

      {s.estado === 'aprobada' && s.reserva_hasta && (
        <p className="aviso azul">
          Plaza reservada hasta el <strong>{f(s.reserva_hasta)}</strong>. Si al acabar ese día no ha pagado, la solicitud se anula sola por la noche,
          la plaza queda libre y le llega un correo.{' '}
          <button className="enlace" disabled={ocupado} onClick={alargar}>Darle 2 días más</button>
        </p>
      )}
      {s.caducada && <p className="aviso naranja">Anulada automáticamente: no pagó dentro del plazo de reserva.</p>}
      {s.estado === 'anulada' && <p className="aviso gris">Anulada{s.anulada_at ? ` el ${new Date(s.anulada_at).toLocaleDateString('es-ES')}` : ''}{s.anulada_por && s.anulada_por !== s.personas?.auth_user_id ? ' por recepción' : ' por la familia'}.</p>}
      {['baja', 'baja_curso'].includes(s.tipo) && s.estado === 'completada' && s.fecha_efecto >= new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' }) && (
        <div className="acciones">
          <button className="boton secundario" disabled={ocupado} onClick={anularBaja}>Anular la baja: {s.tipo === 'baja' ? 'el abono' : 'el curso'} sigue activo</button>
        </div>
      )}

      {s.estado === 'aprobada' && (
        <div className="acciones">
          <button className="boton" disabled={ocupado} onClick={() => cambiar('completada')}>{s.tipo === 'curso' ? 'Cobrado: plaza confirmada' : 'Cobrado y pulsera entregada'}</button>
        </div>
      )}
    </div>
  )
}

const Fila = ({ k, v }) => <div className="fila"><span>{k}</span><strong>{v}</strong></div>

function Copiable({ k, v }) {
  const [ok, setOk] = useState(false)
  return (
    <button className="copiable" onClick={() => {
      navigator.clipboard?.writeText(String(v)); setOk(true); setTimeout(() => setOk(false), 1200)
    }}>
      <span>{k}</span><strong>{ok ? 'Copiado ✓' : v}</strong>
    </button>
  )
}
