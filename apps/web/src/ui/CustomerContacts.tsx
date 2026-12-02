import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { CrmController } from '../core/controller'
import type { Customer } from '../core/model'
import styles from '../App.module.css'

export function CustomerContacts({ customer, controller }: { customer: Customer; controller: CrmController }) {
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const lock = useRef(false)
  const remove = async () => {
    if (lock.current || !window.confirm('Удалить клиента из списка? Связанные заявки и переписка сохранятся.')) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await controller.updateCustomer({ customerId: customer.id, action: 'delete' })
      window.location.hash = '#/customers'
      await controller.refresh()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось удалить клиента.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (lock.current) return
    const form = new FormData(event.currentTarget)
    lock.current = true
    setBusy(true)
    setError('')
    setSaved(false)
    try {
      await controller.updateCustomer({ customerId: customer.id,
        name: String(form.get('name') ?? ''), phone: String(form.get('phone') ?? '') })
      await controller.refresh()
      setEditing(false)
      setSaved(true)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось сохранить контакты.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return (
    <div>
      {editing ? <form onSubmit={event => { void submit(event) }}>
        <fieldset disabled={busy} className={styles.contactFields}>
          <legend>Контакты клиента</legend>
          <div className={styles.formGrid}>
            <label>Имя<input name='name' autoComplete='name' maxLength={200} defaultValue={customer.name ?? ''} /></label>
            <label>Телефон<input name='phone' type='tel' autoComplete='tel' maxLength={40}
              placeholder='+375 29 123-45-67' defaultValue={customer.phone ?? ''} /></label>
          </div>
          {error && <p role='alert'>{error}</p>}
          <div className={styles.actions}>
            <button type='submit'>{busy ? 'Сохраняем…' : 'Сохранить'}</button>
            <button type='button' className={styles.secondary} onClick={() => { setEditing(false); setError('') }}>Отмена</button>
          </div>
        </fieldset>
      </form> : <>
        <dl className={styles.facts}>
          <div><dt>Имя</dt><dd>{customer.name || 'Не указано'}</dd></div>
          <div><dt>Телефон</dt><dd>{customer.phone
            ? <a href={'tel:' + customer.phone.replace(/[^\d+]/g, '')}>{customer.phone}</a> : 'Не указан'}</dd></div>
        </dl>
        <div className={styles.actions}>
          <button type='button' className={styles.secondary} disabled={busy}
            onClick={() => { setEditing(true); setSaved(false); setError('') }}>Редактировать контакты</button>
          <button type='button' className={styles.secondary} disabled={busy}
            onClick={() => { void remove() }}>{busy ? 'Удаляем…' : 'Удалить клиента'}</button>
        </div>
        {error && <p role='alert'>{error}</p>}
        {saved && <p role='status'>Контакты сохранены.</p>}
      </>}
    </div>
  )
}
