import { useRef, useState } from 'react'
import type { CrmController } from '../core/controller'
import { leadGroup, leadGroupNames } from '../core/model'
import type { Lead, Snapshot } from '../core/model'
import styles from '../App.module.css'

const priorities = { URGENT: 'Высокий', HIGH: 'Средний', NORMAL: 'Низкий' }

export function LeadsTable({ leads, data, controller }: {
  leads: Lead[]; data: Snapshot; controller: CrmController
}) {
  return (
    <div className={styles.leadsTableScroll} tabIndex={0} role='region' aria-label='Таблица заявок'>
      <table className={styles.leadsTable}>
        <thead><tr>
          <th scope='col'>Имя</th><th scope='col'>Телефон</th><th scope='col'>Заявка</th>
          <th scope='col'>Дата</th><th scope='col'>Приоритет</th><th scope='col'>Статус</th>
          <th scope='col'><span className={styles.srOnly}>Удалить</span></th>
        </tr></thead>
        <tbody>
          {leads.map(lead => <LeadRow key={lead.id} lead={lead} data={data} controller={controller} />)}
          {!leads.length && <tr><td colSpan={7} className={styles.leadsEmpty}>Заявок нет</td></tr>}
        </tbody>
      </table>
    </div>
  )
}

function LeadRow({ lead, data, controller }: { lead: Lead; data: Snapshot; controller: CrmController }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  const customer = data.customers.find(row => row.id === lead.customer_id)
  const name = customer?.name || 'Без имени'
  const change = async (input: Parameters<CrmController['changeLead']>[0]) => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await controller.changeLead(input)
      await controller.refresh()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось сохранить изменения.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  const group = leadGroup(lead.status)
  return (
    <tr aria-busy={busy}>
      <td>{name}</td>
      <td>{customer?.phone
        ? <a className={styles.leadPhone} href={'tel:' + customer.phone.replace(/[^\d+]/g, '')}>{customer.phone}</a>
        : '—'}</td>
      <td className={styles.leadDescriptionCell}>
        <a href={'#/leads/' + lead.id}>{lead.description}</a>
        {error && <span role='alert' className={styles.leadRowError}>{error}</span>}
      </td>
      <td><time dateTime={lead.created_at}>{new Intl.DateTimeFormat('ru', {
        day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
      }).format(new Date(lead.created_at))}</time></td>
      <td><select
        className={styles.leadPrioritySelect} aria-label={'Приоритет заявки: ' + name}
        value={lead.priority} disabled={busy}
        onChange={event => void change({ leadId: lead.id, action: 'priority', priority: event.target.value as Lead['priority'] })}
      >{Object.entries(priorities).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></td>
      <td><a className={styles.leadStatusControl} data-group={group} href={'#/leads/' + lead.id}
        aria-label={'Изменить статус заявки: ' + leadGroupNames[group]}>{leadGroupNames[group]}</a></td>
      <td><button className={styles.leadDeleteButton} type='button' disabled={busy}
        aria-label={'Удалить заявку: ' + name} title='Удалить заявку'
        onClick={() => {
          if (!lock.current && window.confirm('Удалить заявку? Клиент и история переписки сохранятся.')) {
            void change({ leadId: lead.id, action: 'delete' })
          }
        }}>
        <svg width='18' height='18' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='1.7' aria-hidden='true'>
          <path d='M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7M14 10v7' />
        </svg>
      </button></td>
    </tr>
  )
}
