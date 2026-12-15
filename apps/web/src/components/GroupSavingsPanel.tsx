import { useEffect, useMemo, useRef, useState } from 'react'
import { Plus, Trash2, Users } from 'lucide-react'
import { useStore } from '@/store'
import { ConfirmDialog } from '@/components/Shared'
import { loadPlanner, num, savePlanner, type Pages } from '@/lib/planner'

interface Contribution { id: string; date: string; amount: number }
interface Member { id: string; name: string; pledge: string; contributions: Contribution[] }
interface Group { id: string; name: string; target: string; deadline: string; members: Member[] }

const KEY = 'groups'
const uid = () => crypto.randomUUID()
const total = (m: Member) => m.contributions.reduce((s, c) => s + c.amount, 0)

export function GroupSavingsPanel() {
  const { userId, dek, currency } = useStore()
  const [pages, setPages] = useState<Pages | null>(null)
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  const [target, setTarget] = useState('')
  const [deadline, setDeadline] = useState('')
  const [memberName, setMemberName] = useState<Record<string, string>>({})
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [toDelete, setToDelete] = useState<Group | null>(null)
  const [toRemove, setToRemove] = useState<{ group: Group; member: Member } | null>(null)
  const latest = useRef<Pages>({})
  const groups = useMemo(() => ((pages?.[KEY] as Group[] | undefined) ?? []), [pages])
  const fmt = (n: number) => `${currency} ${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`

  useEffect(() => {
    let active = true
    setPages(null)
    if (!userId || !dek) { setError('Unlock your account to use group savings.'); return }
    loadPlanner(userId, dek)
      .then(p => { if (active) { latest.current = p; setPages(p) } })
      .catch(() => { if (active) setError('Could not unlock your group savings. Nothing has been changed.') })
    return () => { active = false }
  }, [userId, dek])

  const commit = async (next: Group[]) => {
    if (!userId || !dek) return
    const merged = { ...latest.current, [KEY]: next }
    try {
      await savePlanner(userId, dek, merged)
      latest.current = merged
      setPages(merged)
      setError('')
    } catch {
      setError('Could not save. Your previous group savings have not been changed.')
    }
  }
  const patch = (id: string, fn: (g: Group) => Group) => commit(groups.map(g => g.id === id ? fn(g) : g))

  const addGroup = async () => {
    if (!name.trim()) return
    await commit([...groups, { id: uid(), name: name.trim(), target, deadline, members: [] }])
    setName(''); setTarget(''); setDeadline('')
  }

  return (
    <section className="group-savings" data-testid="group-savings">
      <p className="group-note">
        <Users size={16} aria-hidden /> A private tracker for savings you do with friends, family or a chama.
        Members are only names you type: nobody is invited or notified, and Pockiva never holds the money.
        It stays encrypted on this device. Member privacy controls and admin withdrawal approvals are not available.
      </p>
      {error && <p role="alert">{error}</p>}
      {!pages && !error && <p>Loading…</p>}
      {pages && (
        <>
          <div className="group-form">
            <input aria-label="Group name" placeholder="Group name, e.g. Chama trip fund" value={name} onChange={e => setName(e.target.value)} />
            <input aria-label="Group target" placeholder={`Target (${currency})`} inputMode="decimal" value={target} onChange={e => setTarget(e.target.value)} />
            <input aria-label="Target date" type="date" value={deadline} onChange={e => setDeadline(e.target.value)} />
            <button type="button" className="planner-btn" disabled={!name.trim()} onClick={() => void addGroup()}><Plus size={14} /> Start a group</button>
          </div>
          {groups.length === 0 && <p className="group-empty">No groups yet. Start one above to track what everyone has put in.</p>}
          {groups.map(g => {
            const saved = g.members.reduce((s, m) => s + total(m), 0)
            const goal = num(g.target)
            const pct = goal > 0 ? Math.min(100, Math.round((saved / goal) * 100)) : 0
            return (
              <article key={g.id} className="group-card">
                <header>
                  <h3>{g.name}</h3>
                  <button type="button" className="planner-btn planner-btn--icon" aria-label={`Delete ${g.name}`} onClick={() => setToDelete(g)}><Trash2 size={14} /></button>
                </header>
                <div className="group-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${g.name} progress`}>
                  <span style={{ width: `${pct}%` }} />
                </div>
                <p className="group-summary">
                  {fmt(saved)}{goal > 0 && <> of {fmt(goal)} ({pct}%) · {fmt(Math.max(0, goal - saved))} to go</>}
                  {g.deadline && <> · by {new Date(g.deadline + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</>}
                </p>
                {g.members.map(m => (
                  <div key={m.id} className="group-member">
                    <strong>{m.name}</strong>
                    <span>{fmt(total(m))}{num(m.pledge) > 0 && <> / pledged {fmt(num(m.pledge))}</>}</span>
                    <input aria-label={`Amount from ${m.name}`} placeholder="Amount" inputMode="decimal" value={amounts[m.id] ?? ''} onChange={e => setAmounts({ ...amounts, [m.id]: e.target.value })} />
                    <button type="button" className="planner-btn" disabled={num(amounts[m.id] ?? '') <= 0}
                      onClick={() => {
                        const amount = num(amounts[m.id] ?? '')
                        setAmounts({ ...amounts, [m.id]: '' })
                        void patch(g.id, x => ({ ...x, members: x.members.map(y => y.id === m.id ? { ...y, contributions: [...y.contributions, { id: uid(), date: new Date().toISOString().slice(0, 10), amount }] } : y) }))
                      }}>Add</button>
                    <button type="button" className="planner-btn planner-btn--icon" aria-label={`Remove ${m.name}`}
                      onClick={() => setToRemove({ group: g, member: m })}><Trash2 size={14} /></button>
                  </div>
                ))}
                <div className="group-add-member">
                  <input aria-label={`Add member to ${g.name}`} placeholder="Add a member's name" value={memberName[g.id] ?? ''} onChange={e => setMemberName({ ...memberName, [g.id]: e.target.value })} />
                  <button type="button" className="planner-btn" disabled={!(memberName[g.id] ?? '').trim()}
                    onClick={() => {
                      const n = (memberName[g.id] ?? '').trim()
                      setMemberName({ ...memberName, [g.id]: '' })
                      void patch(g.id, x => ({ ...x, members: [...x.members, { id: uid(), name: n, pledge: '', contributions: [] }] }))
                    }}><Plus size={14} /> Member</button>
                </div>
              </article>
            )
          })}
        </>
      )}
      <ConfirmDialog
        open={toDelete !== null}
        title="Delete this group?"
        message={`This removes "${toDelete?.name ?? ''}" and its recorded contributions from this device. No money moves.`}
        confirmLabel="Delete group"
        danger
        onConfirm={() => { const g = toDelete; setToDelete(null); if (g) void commit(groups.filter(x => x.id !== g.id)) }}
        onCancel={() => setToDelete(null)}
      />
      <ConfirmDialog
        open={toRemove !== null}
        title="Remove this member?"
        message={`This removes ${toRemove?.member.name ?? ''} and their ${fmt(toRemove ? total(toRemove.member) : 0)} of recorded contributions from the group.`}
        confirmLabel="Remove member"
        danger
        onConfirm={() => { const r = toRemove; setToRemove(null); if (r) void patch(r.group.id, x => ({ ...x, members: x.members.filter(y => y.id !== r.member.id) })) }}
        onCancel={() => setToRemove(null)}
      />
    </section>
  )
}
