import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { transformWithOxc } from 'vite'

const source = await readFile(new URL('../src/lib/starterTemplate.ts', import.meta.url), 'utf8')
const { code } = await transformWithOxc(source, 'starterTemplate.ts')
const { starterAmounts, normalizedEnvelopeName, parseTemplateAmount } =
  await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)

test('presets scale the exact unallocated balance to the requested group shares', () => {
  for (const [preset, expected] of [
    ['balanced', [4000000, 2400000, 1600000]],
    ['tight', [5600000, 800000, 1600000]],
    ['debt', [4000000, 1200000, 2800000]],
  ]) {
    const amounts = starterAmounts(8000000, 2, preset)
    assert.deepEqual([
      amounts.slice(0, 4).reduce((a, b) => a + b, 0),
      amounts[4],
      amounts[5] + amounts[6],
    ], expected)
  }
})

test('parses only safe amounts with the currency precision', () => {
  assert.equal(parseTemplateAmount('80000.50', 2), 8000050)
  assert.equal(parseTemplateAmount('50', 0), 50)
  assert.equal(parseTemplateAmount('1.234', 3), 1234)
  for (const value of ['-1', '1e3', '1,000', '1.001', '', '90071992547409.92']) {
    assert.equal(parseTemplateAmount(value, 2), null)
  }
})

test('handles different currencies and rounding without inventing minor units', () => {
  for (const [total, digits] of [[250000, 2], [25000, 0], [1001, 3], [1, 2], [0, 2]]) {
    const amounts = starterAmounts(total, digits, 'balanced')
    assert.equal(amounts.reduce((a, b) => a + b, 0), total)
    assert.ok(amounts.every(Number.isSafeInteger))
  }
  assert.throws(() => starterAmounts(-1, 2, 'balanced'))
  assert.equal(normalizedEnvelopeName('  GROCERIES '), 'groceries')
})
