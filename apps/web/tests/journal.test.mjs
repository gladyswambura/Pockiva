import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { transformWithOxc } from 'vite'

const cryptoSource = await readFile(new URL('../src/lib/crypto.ts', import.meta.url), 'utf8')
const cryptoJs = (await transformWithOxc(cryptoSource, 'crypto.ts')).code
const cryptoUrl = `data:text/javascript;base64,${Buffer.from(cryptoJs).toString('base64')}`
const source = await readFile(new URL('../src/lib/journal.ts', import.meta.url), 'utf8')
const js = (await transformWithOxc(source, 'journal.ts')).code.replace('"./crypto"', `"${cryptoUrl}"`)
const journal = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)

class Storage {
  data = new Map()
  getItem(key) { return this.data.get(key) ?? null }
  setItem(key, value) { this.data.set(key, value) }
  removeItem(key) { this.data.delete(key) }
}

const key = () => webcrypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'])
const entry = { id: 'one', content: 'private words', createdAt: 1, updatedAt: 1 }

test('encrypts entries, isolates accounts and deletes only the selected account', async () => {
  globalThis.localStorage = new Storage()
  const firstKey = await key()
  const secondKey = await key()
  await journal.saveJournal('first', firstKey, [entry])
  await journal.saveJournal('second', secondKey, [{ ...entry, content: 'other account' }])
  assert.doesNotMatch(localStorage.getItem('pockiva-journal:first'), /private words/)
  assert.deepEqual(await journal.loadJournal('first', firstKey), [entry])
  await assert.rejects(journal.loadJournal('first', secondKey))
  assert.deepEqual(await journal.loadJournal('missing', secondKey), [])
  journal.deleteJournal('first')
  assert.deepEqual(await journal.loadJournal('second', secondKey), [{ ...entry, content: 'other account' }])
  assert.throws(() => journal.deleteJournal(''))
})

test('leaves old entries unassigned until explicit recovery and merges without duplicates', async () => {
  globalThis.localStorage = new Storage()
  const dek = await key()
  localStorage.setItem('pockiva-journal', JSON.stringify([entry]))
  assert.equal(journal.hasLegacyJournal(), true)
  assert.deepEqual(await journal.loadJournal('first', dek), [])
  await journal.saveJournal('first', dek, [entry])
  assert.deepEqual(await journal.recoverLegacyJournal('first', dek), [entry])
  assert.equal(journal.hasLegacyJournal(), false)
  assert.deepEqual(await journal.loadJournal('first', dek), [entry])
})

test('preserves old entries if data is invalid, conflicts, or saving fails', async () => {
  globalThis.localStorage = new Storage()
  const dek = await key()
  localStorage.setItem('pockiva-journal', 'not json')
  await assert.rejects(journal.recoverLegacyJournal('first', dek))
  assert.equal(localStorage.getItem('pockiva-journal'), 'not json')
  localStorage.setItem('pockiva-journal', JSON.stringify([entry]))
  await journal.saveJournal('first', dek, [{ ...entry, content: 'different' }])
  await assert.rejects(journal.recoverLegacyJournal('first', dek), /conflicts/)
  assert.equal(journal.hasLegacyJournal(), true)
  journal.deleteJournal('first')
  localStorage.setItem = () => { throw new Error('storage full') }
  await assert.rejects(journal.recoverLegacyJournal('first', dek), /storage full/)
  assert.equal(journal.hasLegacyJournal(), true)
})

test('explicitly deleting older data leaves account journals untouched', async () => {
  globalThis.localStorage = new Storage()
  const dek = await key()
  await journal.saveJournal('first', dek, [entry])
  localStorage.setItem('pockiva-journal', JSON.stringify([entry]))
  journal.deleteLegacyJournal()
  assert.equal(journal.hasLegacyJournal(), false)
  assert.deepEqual(await journal.loadJournal('first', dek), [entry])
})
