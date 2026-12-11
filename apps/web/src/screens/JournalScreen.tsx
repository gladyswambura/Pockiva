import { useT } from '@/i18n/useT'
import { BookOpen, Save } from 'lucide-react'
import { useState, useEffect } from 'react'
import { useStore } from '@/store'
import { ConfirmDialog } from '@/components/Shared'
import { PLANNER_TABS, PlannerPanel, type PlannerTab } from '@/components/PlannerPanel'
import { deleteLegacyJournal, hasLegacyJournal, loadJournal, recoverLegacyJournal, saveJournal, type JournalEntry } from '@/lib/journal'

export function JournalScreen() {
  const t = useT()
  const [tab, setTab] = useState<'notes' | PlannerTab>('notes')
  const { userId, dek } = useStore()
  const [entries, setEntries] = useState<JournalEntry[]>([])
  const [currentEntry, setCurrentEntry] = useState('')
  const [isEditing, setIsEditing] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [ready, setReady] = useState(false)
  const [loadedFor, setLoadedFor] = useState<{ userId: string; dek: CryptoKey } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [legacyAvailable, setLegacyAvailable] = useState(false)
  const [legacyAction, setLegacyAction] = useState<'recover' | 'delete' | null>(null)
  const readyForCurrent = ready && loadedFor?.userId === userId && loadedFor.dek === dek

  useEffect(() => {
    let active = true
    setEntries([])
    setCurrentEntry('')
    setIsEditing(false)
    setEditId(null)
    setLoading(true)
    setReady(false)
    setLoadedFor(null)
    setError('')
    if (!userId || !dek) {
      setError('Unlock your account to use your journal.')
      setLoading(false)
      return
    }
    try {
      setLegacyAvailable(hasLegacyJournal())
      void loadJournal(userId, dek)
        .then(saved => { if (active) { setEntries(saved); setLoadedFor({ userId, dek }); setReady(true) } })
        .catch(() => { if (active) setError('Could not unlock your journal. Your entries have not been changed.') })
        .finally(() => { if (active) setLoading(false) })
    } catch {
      setError('Could not access journal storage. Your entries have not been changed.')
      setLoading(false)
    }
    return () => { active = false }
  }, [userId, dek])

  const persist = async (next: JournalEntry[]) => {
    if (!userId || !dek || busy) return false
    setBusy(true)
    setError('')
    try {
      await saveJournal(userId, dek, next)
      if (useStore.getState().userId !== userId || useStore.getState().dek !== dek) return false
      setEntries(next)
      return true
    } catch {
      setError('Could not save your journal. Your previous entries have not been changed.')
      return false
    } finally {
      setBusy(false)
    }
  }

  const handleSave = async () => {
    if (!currentEntry.trim()) return
    let next: JournalEntry[]
    if (isEditing && editId) {
      next = entries.map(e => e.id === editId ? { ...e, content: currentEntry, updatedAt: Date.now() } : e)
    } else {
      const newEntry: JournalEntry = {
        id: crypto.randomUUID(),
        content: currentEntry,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }
      next = [newEntry, ...entries]
    }
    if (await persist(next)) {
      setIsEditing(false)
      setEditId(null)
      setCurrentEntry('')
    }
  }

  const handleEdit = (entry: JournalEntry) => {
    setCurrentEntry(entry.content)
    setIsEditing(true)
    setEditId(entry.id)
  }

  const handleDelete = async (id: string) => {
    if (await persist(entries.filter(e => e.id !== id)) && editId === id) {
      setIsEditing(false)
      setEditId(null)
      setCurrentEntry('')
    }
  }

  const handleLegacyAction = async () => {
    if (!userId || !dek || !legacyAction || busy) return
    setBusy(true)
    setError('')
    try {
      if (legacyAction === 'recover') {
        const recovered = await recoverLegacyJournal(userId, dek)
        if (useStore.getState().userId !== userId || useStore.getState().dek !== dek) return
        setEntries(recovered)
      } else deleteLegacyJournal()
      setLegacyAvailable(false)
      setLegacyAction(null)
    } catch {
      setError('Could not complete the older journal action. Check your storage and try again; the older data was preserved if it could not be removed.')
      setLegacyAction(null)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="screen-page journal-screen" data-testid="journal-screen">
      <header className="screen-heading">
        <h1>{t.journal.title}</h1>
        <div className="header-actions">
          {readyForCurrent && isEditing && (
            <button className="btn btn-ghost btn-sm" onClick={() => { setIsEditing(false); setEditId(null); setCurrentEntry(''); }}>
              Cancel
            </button>
          )}
        </div>
      </header>

      <div className="journal-tabs" role="tablist" aria-label="Journal sections">
        {[{ id: 'notes', label: 'Notes' }, ...PLANNER_TABS].map(tb => (
          <button key={tb.id} type="button" role="tab" aria-selected={tab === tb.id} onClick={() => setTab(tb.id as 'notes' | PlannerTab)}>{tb.label}</button>
        ))}
      </div>
      {tab !== 'notes' && <section className="screen-content"><PlannerPanel key={tab} tab={tab} /></section>}
      {tab === 'notes' && <section className="screen-content">
        <p>Journal entries are encrypted and saved only on this device. They are not synced or included in exports.</p>
        {legacyAvailable && (
          <div role="status">
            <p>Older journal data was found on this device. Its owner cannot be verified, and it remains unencrypted until recovered or deleted. Do not recover it unless you are sure it belongs to you.</p>
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy || !readyForCurrent} onClick={() => setLegacyAction('recover')}>Recover older entries</button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy || loading} onClick={() => setLegacyAction('delete')}>Delete older data</button>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        {loading && <p>Loading journal…</p>}
        <div className="journal-editor">
          <textarea
            value={readyForCurrent ? currentEntry : ''}
            onChange={e => setCurrentEntry(e.target.value)}
            placeholder={t.journal.placeholder}
            rows={4}
            className="journal-textarea"
            disabled={!readyForCurrent || busy}
          />
          <div className="editor-actions">
            <button className="btn btn-primary" onClick={handleSave} disabled={!readyForCurrent || busy || !currentEntry.trim()}>
              <Save size={16} /> {isEditing ? 'Update' : 'Save'}
            </button>
          </div>
        </div>

        <div className="journal-entries">
          {readyForCurrent && !error && entries.length === 0 && (
            <div className="empty-state">
              <BookOpen size={48} className="empty-icon" />
              <p>{t.journal.placeholder}</p>
            </div>
          )}
          {readyForCurrent && entries.map(entry => (
            <article key={entry.id} className="journal-entry">
              <div className="entry-content">{entry.content}</div>
              <div className="entry-meta">
                <time>{new Date(entry.createdAt).toLocaleDateString('en-KE', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</time>
                <div className="entry-actions">
                  <button className="icon-button" disabled={busy || !readyForCurrent} onClick={() => handleEdit(entry)} aria-label="Edit">
                    <span className="material-icons">edit</span>
                  </button>
                  <button className="icon-button" disabled={busy || !readyForCurrent} onClick={() => handleDelete(entry.id)} aria-label="Delete">
                    <span className="material-icons">delete</span>
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>}
      <ConfirmDialog
        open={legacyAction !== null}
        title={legacyAction === 'recover' ? 'Recover older entries?' : 'Delete older journal data?'}
        message={legacyAction === 'recover'
          ? 'Pockiva cannot verify who wrote these entries. Only continue if you are sure they belong to your account. They will be encrypted and added to your journal on this device.'
          : 'This permanently removes the unassigned older journal data from this device. It could belong to another account.'}
        confirmLabel={legacyAction === 'recover' ? 'Recover entries' : 'Delete older data'}
        danger={legacyAction === 'delete'}
        confirmDisabled={busy}
        onConfirm={handleLegacyAction}
        onCancel={() => { if (!busy) setLegacyAction(null) }}
      />
    </div>
  )
}