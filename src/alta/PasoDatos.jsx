export const DATOS_VACIOS = {
  tipo_documento: 'nif', documento: '', nombre: '', apellido1: '', apellido2: '',
  fecha_nacimiento: '', sexo: '', email: '', telefono: '', telefono2: '',
  via: '', numero: '', piso: '', puerta: '', codigo_postal: '', municipio: '',
  resp_nombre: '', resp_apellidos: '', resp_documento: '', resp_telefono: '', resp_email: '',
}

const OBLIGATORIOS = ['nombre', 'apellido1', 'fecha_nacimiento', 'telefono', 'email', 'via', 'codigo_postal', 'municipio']

export function erroresDatos(d, sel, servicios) {
  const err = []
  if (OBLIGATORIOS.some(k => !String(d[k] || '').trim())) err.push('Faltan datos obligatorios (*).')
  const e14 = edadDe(d.fecha_nacimiento)
  if (!String(d.documento || '').trim() && !(e14 != null && e14 < 14)) err.push('Falta el DNI o NIE (solo es opcional para menores de 14 años).')
  if (d.tipo_documento !== 'pasaporte' && d.documento && !/^[XYZ\d]\d{7}[A-Z]$/i.test(d.documento.trim()))
    err.push('El DNI o NIE no tiene un formato válido.')
  const edad = edadDe(d.fecha_nacimiento)
  if (edad != null && edad < 18 && ['resp_nombre', 'resp_apellidos', 'resp_documento', 'resp_telefono'].some(k => !d[k].trim()))
    err.push('Eres menor de edad: rellena los datos de la persona responsable.')
  if (edad != null && !sel.todoIncluido) {
    for (const s of servicios) {
      if (s.edad_minima && sel[s.codigo] && edad < s.edad_minima)
        err.push(`Para el ${s.nombre.toLowerCase()} hay que tener al menos ${s.edad_minima} años.`)
    }
  }
  if (edad != null && sel.todoIncluido && edad < 16) err.push('El Todo incluido incluye gimnasio: hay que tener al menos 16 años.')
  return err
}

function edadDe(f) {
  if (!f) return null
  const n = new Date(f), h = new Date()
  let e = h.getFullYear() - n.getFullYear()
  if (h.getMonth() < n.getMonth() || (h.getMonth() === n.getMonth() && h.getDate() < n.getDate())) e--
  return e
}

export default function PasoDatos({ datos, setDatos, edad, errores, familiar }) {
  const campo = (k, etiqueta, { ancho, ...props } = {}) => (
    <label className={ancho ? 'ancho' : ''}>
      {etiqueta}{OBLIGATORIOS.includes(k) && ' *'}
      <input value={datos[k]} onChange={e => setDatos(d => ({ ...d, [k]: e.target.value }))} {...props} />
    </label>
  )

  return (
    <section>
      <h1>{familiar ? 'Datos del familiar' : 'Tus datos'}</h1>
      <p className="entradilla">{familiar
        ? 'Hemos copiado tu dirección y tu contacto; cámbialos si no son los mismos. Tú figuras como persona responsable.'
        : 'Los mismos que te pedirían en recepción. Al recoger la pulsera te pedirán el documento.'}</p>

      <div className="tarjeta rejilla">
        <label>Documento
          <select value={datos.tipo_documento} onChange={e => setDatos(d => ({ ...d, tipo_documento: e.target.value }))}>
            <option value="nif">DNI</option><option value="nie">NIE</option><option value="pasaporte">Pasaporte</option>
          </select>
        </label>
        {campo('documento', edad != null && edad < 14 ? 'Número (opcional)' : 'Número *', { autoCapitalize: 'characters' })}
        {campo('nombre', 'Nombre', { autoComplete: 'given-name' })}
        {campo('apellido1', 'Primer apellido', { autoComplete: 'family-name' })}
        {campo('apellido2', 'Segundo apellido')}
        {campo('fecha_nacimiento', 'Fecha de nacimiento', { type: 'date', max: new Date().toISOString().slice(0, 10) })}
        <label>Sexo
          <select value={datos.sexo} onChange={e => setDatos(d => ({ ...d, sexo: e.target.value }))}>
            <option value="">—</option><option value="mujer">Mujer</option><option value="hombre">Hombre</option><option value="otro">Otro</option>
          </select>
        </label>
        {campo('telefono', 'Teléfono', { type: 'tel', autoComplete: 'tel' })}
        {campo('telefono2', 'Otro teléfono', { type: 'tel' })}
        {campo('email', 'Correo electrónico', { type: 'email', ancho: true })}
        {campo('via', 'Calle', { autoComplete: 'address-line1', ancho: true })}
        {campo('numero', 'Número')}
        {campo('piso', 'Piso')}
        {campo('puerta', 'Puerta')}
        {campo('codigo_postal', 'Código postal', { inputMode: 'numeric', autoComplete: 'postal-code' })}
        {campo('municipio', 'Municipio', { ancho: true })}
      </div>

      {edad != null && edad < 18 && <>
        <h2>Persona responsable</h2>
        <p className="nota">Para menores de edad: madre, padre o tutor.</p>
        <div className="tarjeta rejilla">
          {campo('resp_nombre', 'Nombre')}
          {campo('resp_apellidos', 'Apellidos')}
          {campo('resp_documento', 'DNI o NIE')}
          {campo('resp_telefono', 'Teléfono', { type: 'tel' })}
          {campo('resp_email', 'Correo', { type: 'email', ancho: true })}
        </div>
      </>}

      {errores.filter(e => !e.startsWith('Faltan')).map(e => <p key={e} className="aviso naranja">{e}</p>)}
      {errores.length > 0 && <p className="nota">Los campos con * son obligatorios.</p>}
    </section>
  )
}
