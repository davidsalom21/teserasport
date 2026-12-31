-- Según la hoja de la piscina: gimnasio y balneario incluyen siempre el acceso a la piscina
update articulos set nombre = case codigo
  when 'entrada_m_gimnasio'  then 'Entrada matinal · Gimnasio (incluye piscina)'
  when 'entrada_m_balneario' then 'Entrada matinal · Balneario (incluye piscina)'
  when 'entrada_m_bal_gim'   then 'Entrada matinal · Gimnasio y balneario (incluye piscina)'
  when 'entrada_d_gimnasio'  then 'Entrada todo el día · Gimnasio (incluye piscina)'
  when 'entrada_d_balneario' then 'Entrada todo el día · Balneario (incluye piscina)'
  when 'entrada_d_bal_gim'   then 'Entrada todo el día · Gimnasio y balneario (incluye piscina)'
  when 'bono_m_pis_gim'      then 'Bono 10 matinal · Gimnasio (incluye piscina)'
  when 'bono_m_pis_bal'      then 'Bono 10 matinal · Balneario (incluye piscina)'
  when 'bono_m_todo'         then 'Bono 10 matinal · Gimnasio y balneario (incluye piscina)'
  when 'bono_d_pis_gim'      then 'Bono 10 todo el día · Gimnasio (incluye piscina)'
  when 'bono_d_pis_bal'      then 'Bono 10 todo el día · Balneario (incluye piscina)'
  when 'bono_d_todo'         then 'Bono 10 todo el día · Gimnasio y balneario (incluye piscina)'
  else nombre end
where codigo like 'entrada_%' or codigo like 'bono_%';
