import { useState } from 'react'
import { supabase } from '../lib/supabase'

export default function Acceso({ centro }) {
  const [modo, setModo] = useState('registro')
  const [email, setEmail] = useState('')
  const [clave, setClave] = useState('')
  const [estado, setEstado] = useState(null)
  const [enviando, setEnviando] = useState(false)

  async function enviar(e) {
    e.preventDefault()
    setEnviando(true); setEstado(null)
    const { data, error } = modo === 'registro'
      ? await supabase.auth.signUp({ email, password: clave, options: { emailRedirectTo: window.location.origin } })
      : await supabase.auth.signInWithPassword({ email, password: clave })
    setEnviando(false)
    if (error) return setEstado({ tipo: 'error', texto: traducir(error.message) })
    if (modo === 'registro' && !data.session)
      setEstado({ tipo: 'ok', texto: 'Te hemos enviado un correo. Ábrelo para confirmar tu cuenta y vuelve aquí para entrar.' })
  }

  return (
    <div className="acceso">
      <p className="sobretitulo">{centro.nombre}</p>
      <h1>Hazte abonado sin hacer cola</h1>
      <p className="entradilla">Elige tu abono, sube tus justificantes y recoge la pulsera en recepción.</p>

      <div className="pestanas">
        <button className={modo === 'registro' ? 'activa' : ''} onClick={() => setModo('registro')}>Crear cuenta</button>
        <button className={modo === 'entrar' ? 'activa' : ''} onClick={() => setModo('entrar')}>Ya tengo cuenta</button>
      </div>

      <form className="tarjeta" onSubmit={enviar}>
        <label>Correo electrónico
          <input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} />
        </label>
        <label>Contraseña
          <input type="password" required minLength={8} autoComplete={modo === 'registro' ? 'new-password' : 'current-password'}
            value={clave} onChange={e => setClave(e.target.value)} />
          {modo === 'registro' && <small>Mínimo 8 caracteres.</small>}
        </label>
        {estado && <p className={`aviso ${estado.tipo}`}>{estado.texto}</p>}
        <button className="boton" disabled={enviando}>
          {enviando ? 'Un momento…' : modo === 'registro' ? 'Crear cuenta' : 'Entrar'}
        </button>
      </form>
    </div>
  )
}

function traducir(m) {
  if (/Invalid login/i.test(m)) return 'Correo o contraseña incorrectos.'
  if (/already registered/i.test(m)) return 'Ya hay una cuenta con ese correo. Entra con «Ya tengo cuenta».'
  if (/Email not confirmed/i.test(m)) return 'Aún no has confirmado el correo. Revisa tu bandeja de entrada.'
  if (/rate limit/i.test(m)) return 'Demasiados intentos. Espera unos minutos.'
  return m
}
