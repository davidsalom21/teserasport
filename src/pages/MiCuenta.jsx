import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { euros, fecha } from '../lib/catalogo'
import Vincular from './Vincular'
import Corregir from './Corregir'

const ESTADOS = {
  borrador: ['Sin enviar', 'gris'],
  enviada: ['Enviada', 'azul'],
  en_revision: ['En revisión', 'azul'],
  requiere_correccion: ['Hay que corregir algo', 'naranja'],
  aprobada: ['Aprobada: pasa a recoger tu pulsera', 'verde'],
  rechazada: ['Rechazada', 'rojo'],
  completada: ['Completada', 'verde'],
}

export default function MiCuenta({ user, onNueva }) {
  const [persona, setPersona] = useState(null)
  const [solicitudes, setSolicitudes] = useState(null)
  const [abonos, setAbonos] = useState([])
  const [vinculando, setVinculando] = useState(false)

  const [version, setVersion] = useState(0)
  const recargar = () => setVersion(v => v + 1)

  useEffect(() => {
    (async () => {
      const { data: p } = await supabase.from('personas').select('*').eq('auth_user_id', user.id).maybeSingle()
      setPersona(p)
      if (!p) return setSolicitudes([])
      const { data } = await supabase.from('solicitudes')
        .select('*, productos(nombre, temporalidad), bonificaciones(nombre, codigo, documento_requerido)')
        .eq('persona_id', p.id).order('created_at', { ascending: false })
      setSolicitudes(data || [])
      const { data: ab } = await supabase.from('abonos').select('*, productos(nombre, temporalidad)')
        .eq('persona_id', p.id).neq('estado', 'baja').order('created_at', { ascending: false })
      setAbonos(ab || [])
    })()
  }, [user.id, version])

  if (!solicitudes) return <p className="cargando">Cargando…</p>
  if (vinculando) return <Vincular onHecho={() => { setVinculando(false); recargar() }} onCancelar={() => setVinculando(false)} />

  if (!persona) return (
    <div className="vacio">
      <h1>Bienvenido</h1>
      <p className="entradilla">¿Es la primera vez que te apuntas o ya eres abonado de la piscina?</p>
      <div className="dos-botones">
        <button className="boton" onClick={onNueva}>Es la primera vez</button>
        <button className="boton secundario" onClick={() => setVinculando(true)}>Ya soy abonado</button>
      </div>
    </div>
  )

  if (!solicitudes.length && !abonos.length) return (
    <div className="vacio">
      <h1>Hola, {persona.nombre}</h1>
      <p className="entradilla">Todavía no tienes ningún abono. Te llevará unos cinco minutos.</p>
      <button className="boton" onClick={onNueva}>Empezar mi alta</button>
    </div>
  )

  return (
    <div>
      <h1>Hola, {persona.nombre}</h1>
      {abonos.map(a => (
        <article key={a.id} className="tarjeta abono">
          <span className="sobretitulo">Tu abono</span>
          <div className="fila"><strong>{a.productos.nombre}</strong><span className="precio-peq">{euros(a.precio)}</span></div>
          <p className="detalle">{a.productos.temporalidad}{a.packs.length ? ` · ${a.packs.join(', ')}` : ''}</p>
          <p className="detalle">Pagado hasta el {fecha(a.fin_periodo)}{a.estado === 'activo' ? ' · se renueva solo' : ''}</p>
          {a.estado === 'baja_solicitada' && <span className="etiqueta naranja">Baja solicitada: efecto el {fecha(a.baja_efecto)}</span>}
        </article>
      ))}
      {solicitudes.length > 0 && <h2>Solicitudes</h2>}
      {solicitudes.map(s => {
        const [texto, color] = ESTADOS[s.estado]
        return (
          <article key={s.id} className="tarjeta solicitud">
            <div className="fila">
              <strong>{s.productos?.nombre}</strong>
              <span className="precio-peq">{euros(s.precio)}</span>
            </div>
            <p className="detalle">
              {s.productos?.temporalidad}{s.packs.length ? ` · ${s.packs.join(', ')}` : ''}
              {s.bonificaciones ? ` · ${s.bonificaciones.nombre}` : ''}
            </p>
            <span className={`etiqueta ${color}`}>{texto}</span>
            {s.estado === 'requiere_correccion' && <>
              {s.motivo_correccion && <p className="aviso naranja">{s.motivo_correccion}</p>}
              <Corregir solicitud={s} user={user} persona={persona} onHecho={recargar} />
            </>}
            {s.estado === 'aprobada' &&
              <p className="detalle">Trae tu DNI. En recepción te cobran y te dan la pulsera.</p>}
          </article>
        )
      })}
      <button className="boton secundario" onClick={onNueva}>Nueva solicitud</button>
    </div>
  )
}
