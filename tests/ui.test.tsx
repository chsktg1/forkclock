// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { App } from '../src/App'

afterEach(cleanup)
const active = () =>
  Array.from(document.querySelectorAll('[data-critical=true]'), (x) => x.getAttribute('data-operation'))
const numbers = () => ['total', 'saved'].map((id) => screen.getByTestId(id).firstChild?.textContent)
const choose = (name: string) => fireEvent.click(screen.getByRole('button', { name: new RegExp(name) }))
const slider = () => screen.getByRole('slider') as HTMLInputElement
const bar = (id: string) => document.querySelector('[data-operation="' + id + '"] .bar')!

it('plots true baseline widths, shortens B then independently shortens A', () => {
  render(<App />)
  expect(numbers()).toEqual(['10 s', '0 s'])
  expect(active()).toEqual(['A', 'M'])
  expect(['A', 'B', 'M'].map((id) => bar(id).getAttribute('width'))).toEqual(['800', '600', '200'])
  choose('Analysis agent')
  choose('Halve')
  expect(slider().value).toBe('3000')
  expect(numbers()).toEqual(['10 s', '0 s'])
  expect(screen.getByText('No wall time saved')).toBeTruthy()
  choose('Research agent')
  expect(bar('B').getAttribute('width')).toBe('600')
  choose('Halve')
  expect(slider().value).toBe('4000')
  expect(numbers()).toEqual(['8 s', '2 s'])
  expect(screen.getByText('20%')).toBeTruthy()
  expect(active()).toEqual(['B', 'M'])
  expect(bar('M').getAttribute('x')).toBe('600')
  expect(screen.getByText('The bottleneck moved')).toBeTruthy()
  choose('Reset')
  expect(numbers()).toEqual(['10 s', '0 s'])
  expect(active()).toEqual(['A', 'M'])
})

it('shows both chains at the slider threshold, changing at either side by 1 ms', () => {
  render(<App />)
  const set = (value: number) => fireEvent.change(slider(), { target: { value } })
  set(6001)
  expect(active()).toEqual(['A', 'M'])
  set(6000)
  expect(active()).toEqual(['A', 'B', 'M'])
  expect(screen.getByText('A → M · B → M')).toBeTruthy()
  expect(document.querySelectorAll('.edge')).toHaveLength(2)
  expect(numbers()).toEqual(['8 s', '2 s'])
  set(5999)
  expect(active()).toEqual(['B', 'M'])
  choose('Tie')
  expect(active()).toEqual(['A', 'B', 'M'])
})

it('switches traces, updates backoff and clears the prior edit', () => {
  render(<App />)
  const pick = (value: number) => fireEvent.change(screen.getByLabelText('Trace'), { target: { value } })
  pick(1)
  expect(active()).toEqual(['A', 'W', 'C', 'M'])
  choose('Backoff')
  choose('Halve')
  expect(numbers()).toEqual(['7.5 s', '0.5 s'])
  pick(2)
  expect(active()).toEqual(['A', 'B', 'M'])
  expect(numbers()).toEqual(['8 s', '0 s'])
})

it('retains the last valid fixture on bad import, then accepts a local file', async () => {
  render(<App />)
  const load = (spans: unknown) =>
    fireEvent.change(screen.getByLabelText('Local JSON file'), {
      target: {
        files: [{ size: 120, text: async () => JSON.stringify({ name: 'Offline fixture', spans }) }],
      },
    })
  load([{ id: 'X', durationMs: 25, dependsOn: ['Y'] }])
  expect((await screen.findByRole('alert')).textContent).toMatch(/missing predecessor Y/)
  expect(numbers()).toEqual(['10 s', '0 s'])
  load([{ id: 'X', durationMs: 25, dependsOn: [] }])
  expect(await screen.findByRole('heading', { name: 'Offline fixture' })).toBeTruthy()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(numbers()).toEqual(['0.025 s', '0 s'])
})
