import { describe, it, expect } from 'vitest'
import { renderToString } from 'react-dom/server'
import { comingUp, counts, dayOffset } from '../src/lib/reminders.js'
import { AppProvider } from '../src/context/AppContext.jsx'
import Reminders, { remindersText } from '../src/screens/Reminders.jsx'
import { I18N } from '../src/lib/i18n.js'
import { PERSONAS, FEATURES } from '../src/lib/data.js'

const NOW = new Date(2026, 10, 28, 12, 0) // Saturday noon
const LOC = { lat: 51.5175, lng: -0.0652 }
const day = (d) => new Date(2026, 10, 28 + d)
const occ = (id, d, extra = {}) => ({ ev: { id, ic: '📅', name: { en: id } }, start: day(d), end: day(d), days: d, ...extra })

describe('coming up: one list for alarms and special days', () => {
  it('puts alarms and reminded days in time order', () => {
    const alarms = [
      { id: 'a1', prayer: null, time: '18:30', repeat: 'daily', days: [], on: true },
      { id: 'a2', prayer: null, time: '07:00', repeat: 'daily', days: [], on: true },
    ]
    const list = comingUp({ alarms, occasions: [occ('arafah', 3), occ('ashura', 1)], remind: new Set(['arafah', 'ashura']), loc: LOC, now: NOW })
    // tonight's alarm, then tomorrow: the day itself begins at midnight, before tomorrow's 07:00 alarm
    expect(list.map((x) => x.id)).toEqual(['a1', 'ashura', 'a2', 'arafah'])
    expect(list[0].when.getHours()).toBe(18)
    expect(list[2].when.getDate()).toBe(29) // 07:00 has passed today, so tomorrow
  })
  it('leaves out alarms that are off, days without a reminder, and days too far away', () => {
    const alarms = [{ id: 'off', prayer: null, time: '18:30', repeat: 'daily', days: [], on: false }]
    const list = comingUp({ alarms, occasions: [occ('a', 2), occ('b', 2), occ('far', 90)], remind: new Set(['a', 'far']), loc: LOC, now: NOW })
    expect(list.map((x) => x.id)).toEqual(['a'])
  })
  it('shows a day under way today before anything later today, and a snoozed alarm on top', () => {
    const alarms = [{ id: 'eve', prayer: null, time: '12:30', repeat: 'daily', days: [], on: true }]
    const snoozed = { alarm: { id: 'fajr1', prayer: 'fajr' }, until: NOW.getTime() + 5 * 60000 }
    const list = comingUp({ alarms, occasions: [occ('dhulhijjah', -2, { end: day(5) })], remind: new Set(['dhulhijjah']), snoozed, loc: LOC, now: NOW })
    expect(list.map((x) => x.type)).toEqual(['day', 'snooze', 'alarm'])
  })
  it('ignores a snooze that has already run out, and keeps the list short', () => {
    const alarms = Array.from({ length: 6 }, (_, i) => ({ id: `x${i}`, prayer: null, time: `1${3 + i}:00`, repeat: 'daily', days: [], on: true }))
    const list = comingUp({ alarms, snoozed: { alarm: { id: 's' }, until: NOW.getTime() - 1 }, loc: LOC, now: NOW })
    expect(list).toHaveLength(4)
    expect(list[0].id).toBe('x0')
  })
  it('keeps the nearest special day in view when daily alarms fill the list', () => {
    const alarms = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'].map((k, i) => ({ id: i + 1, prayer: k, repeat: 'daily', days: [], on: true }))
    const list = comingUp({ alarms, occasions: [occ('arafah', 10), occ('ashura', 20)], remind: new Set(['arafah', 'ashura']), loc: LOC, now: NOW })
    expect(list).toHaveLength(4)
    expect(list.slice(0, 3).every((x) => x.type === 'alarm')).toBe(true)
    expect(list[3].id).toBe('arafah')
  })
  it('counts what is on', () => {
    const n = counts({ alarms: [{ on: true }, { on: false }, {}], occasions: [occ('a', 1), occ('b', 2)], remind: new Set(['a', 'gone']) })
    expect(n).toEqual({ alarms: 2, days: 1 })
  })
  it('says today, tomorrow or how many days', () => {
    expect(dayOffset(new Date(2026, 10, 28, 23, 0), NOW)).toBe('today')
    expect(dayOffset(new Date(2026, 10, 29, 0, 30), NOW)).toBe('tomorrow')
    expect(dayOffset(new Date(2026, 11, 2), NOW)).toBe(4)
  })
})

describe('the Alarms & reminders section', () => {
  it.each(['alarms', 'days'])('renders with the %s tab open', (tab) => {
    const html = renderToString(<AppProvider><Reminders initialTab={tab} /></AppProvider>)
    expect(html).toContain('role="tablist"')
    expect(html).toContain(`id="rm-panel-${tab}"`)
    expect(html).toContain('Coming up')
  })
  it('has its words in every language', () => {
    const keys = Object.keys(remindersText('en'))
    for (const l of Object.keys(I18N)) {
      expect(Object.keys(remindersText(l)), l).toEqual(keys)
      expect(I18N[l].tiles.reminders, l).toHaveLength(2)
    }
  })
  it('is one tile on Home instead of two', () => {
    for (const p of ['new', 'adult']) {
      expect(PERSONAS[p].daily).toContain('reminders')
      expect(PERSONAS[p].daily).not.toContain('fajr')
      expect(PERSONAS[p].daily).not.toContain('events')
    }
    expect(FEATURES.reminders.screen).toBe('alarm')
  })
})
