import { mdiCash, mdiTrendingUp } from '@mdi/js'
import { useQuery } from '@tanstack/react-query'
import { Hoja } from '../dialogo'
import { Icon } from '../Icon'
import { objectivesApi } from '../services/objectives'
import { money } from '../utils/money'
import { Cargando } from './comunes'

const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

/** Historial de pagos y compras de una tarjeta. */
export function DebtHistory({ debtId, debtName, onClose }: { debtId: string; debtName: string; onClose: () => void }) {
  const { data: entries, isLoading } = useQuery({ queryKey: ['debt-payments', debtId], queryFn: () => objectivesApi.getEntries(debtId) })
  return (
    <Hoja titulo={`Historial · ${debtName}`} onClose={onClose}>
      {isLoading ? (
        <Cargando />
      ) : entries?.length ? (
        <ul className="lista">
          {entries.map((e) => {
            const pago = e.type === 'PAYMENT'
            return (
              <li key={e.id} className="lista-fila">
                <div className="lista-info">
                  <span>
                    <Icon path={pago ? mdiCash : mdiTrendingUp} size={16} /> {pago ? 'Pago' : 'Compra'}
                  </span>
                  <span className="tenue chico">{fecha(e.purchaseDate ?? e.createdAt)}</span>
                  {e.note ? <span className="tenue chico">{e.note}</span> : null}
                  {e.type === 'INCREASE' && e.installments && e.installments > 1 ? (
                    <span className="tenue chico">
                      {e.installments} meses de {money(Math.round((Number(e.amount) / e.installments) * 100) / 100)}
                    </span>
                  ) : null}
                </div>
                <strong className={pago ? 'positivo' : 'negativo'}>
                  {pago ? '−' : '+'}
                  {money(Number(e.amount))}
                </strong>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="pista">Sin movimientos registrados.</p>
      )}
      <button type="button" className="boton primario ancho" onClick={onClose}>
        Cerrar
      </button>
    </Hoja>
  )
}
