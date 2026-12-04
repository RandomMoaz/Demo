import { describe, it, expect } from 'vitest'
import quran from '../src/assets/quran.json'
import TEXT from '../src/assets/dailyAyat.json'
import { DAILY_AYAT, THEMES, THEME_NAMES } from '../src/lib/dailyAyat.js'
import {
  dayNumber, dateOf, ayahOfDay, pastDays, forTheme, dailyOrder, streak, toggleReflected, toggleSaved,
  plainText, clip, loadMeaning, loadTafsir, shareText, byKey,
} from '../src/lib/dailyAyah.js'
import { skeleton } from '../src/lib/recite.js'

const LANGS = ['en', 'ar', 'de', 'fr', 'es', 'ja']
const res = (body, ok = true) => ({ ok, json: async () => body })

describe('the daily ayat', () => {
  it('each has a theme, a lesson and an action in every language', () => {
    expect(DAILY_AYAT.length).toBeGreaterThanOrEqual(30)
    for (const x of DAILY_AYAT) {
      expect(THEMES, x.key).toContain(x.theme)
      for (const l of LANGS) {
        expect(x.lesson[l]?.length, `${x.key} lesson ${l}`).toBeGreaterThan(10)
        expect(x.act[l]?.length, `${x.key} act ${l}`).toBeGreaterThan(10)
      }
    }
    for (const t of THEMES) {
      expect(DAILY_AYAT.filter((x) => x.theme === t).length, t).toBeGreaterThanOrEqual(3)
      for (const l of LANGS) expect(THEME_NAMES[l][t], `${l} ${t}`).toBeTruthy()
    }
    expect(new Set(DAILY_AYAT.map((x) => x.key)).size).toBe(DAILY_AYAT.length)
  })
  it('point at the right ayah, with the exact text of the Mushaf', () => {
    for (const x of DAILY_AYAT) {
      const [s, a] = x.key.split(':').map(Number)
      const row = quran[s].v.find((v) => v[0] === a)
      expect(TEXT[x.key], `${x.key}: run node scripts/daily-ayat-text.mjs`).toEqual({ s, a, name: quran[s].n, ename: quran[s].e, v: row[1].trim(), en: row[2] || '' })
      const words = row[1].split(/\s+/).map(skeleton).join(' ')
      expect(words, `${x.key} should contain ${x.hint}`).toContain(skeleton(x.hint))
    }
  })
})

describe('ayah of the day', () => {
  it('is the same all day, changes at midnight, and shows every ayah before repeating', () => {
    const morning = new Date(2026, 11, 4, 6, 0), night = new Date(2026, 11, 4, 23, 59)
    expect(ayahOfDay(morning).key).toBe(ayahOfDay(night).key)
    expect(ayahOfDay(new Date(2026, 11, 5, 0, 1)).key).not.toBe(ayahOfDay(night).key)
    const n = DAILY_AYAT.length
    const keys = Array.from({ length: n }, (_, i) => ayahOfDay(new Date(2026, 11, 4 + i)).key)
    expect(new Set(keys).size).toBe(n)
    expect(ayahOfDay(new Date(2026, 11, 4 + n)).key).toBe(keys[0])
  })
  it('never has the same theme two days in a row, even when the cycle starts again', () => {
    const order = dailyOrder()
    for (let i = 0; i < order.length; i++) {
      expect(DAILY_AYAT[order[i]].theme).not.toBe(DAILY_AYAT[order[(i + 1) % order.length]].theme)
    }
  })
  it('counts days by the calendar, not by hours (daylight saving)', () => {
    expect(dayNumber(new Date(2026, 2, 29, 23, 30)) - dayNumber(new Date(2026, 2, 28, 0, 30))).toBe(1)
    expect(dayNumber(dateOf(dayNumber(new Date(2026, 9, 25))))).toBe(dayNumber(new Date(2026, 9, 25)))
  })
  it('lists the days before, most recent first', () => {
    const today = new Date(2026, 11, 4)
    const past = pastDays(3, today)
    expect(past.map((p) => p.date.getDate())).toEqual([3, 2, 1])
    expect(past[0].ayah.key).toBe(ayahOfDay(new Date(2026, 11, 3)).key)
  })
  it('finds an ayah for a feeling, a different one each time', () => {
    const a = forTheme('patience', 0), b = forTheme('patience', 1)
    expect(a.theme).toBe('patience')
    expect(a.key).not.toBe(b.key)
    expect(forTheme('patience', 0, a.key).key).not.toBe(a.key)
    expect(forTheme('nope')).toBeNull()
  })
})

describe('reflections and saved ayat', () => {
  const blank = { reflected: [], saved: [], seen: null }
  it('counts a streak of days, without losing it before today’s reflection', () => {
    expect(streak([10, 11, 12], 12)).toBe(3)
    expect(streak([10, 11, 12], 13)).toBe(3)
    expect(streak([10, 12], 12)).toBe(1)
    expect(streak([10, 11], 13)).toBe(0)
  })
  it('marks and unmarks', () => {
    const m = toggleReflected(5, blank)
    expect(m.reflected).toEqual([5])
    expect(toggleReflected(5, m).reflected).toEqual([])
    const s = toggleSaved('94:5', blank)
    expect(s.saved).toEqual(['94:5'])
    expect(toggleSaved('94:5', s).saved).toEqual([])
  })
})

describe('meaning and tafsir from Quran.com', () => {
  const ayah = byKey('94:5')
  it('cleans the text: no footnotes, no HTML', () => {
    expect(plainText('Indeed<sup foot_note=1>1</sup>, with <i>hardship</i> &amp; ease')).toBe('Indeed, with hardship & ease')
    expect(plainText('<h2>A</h2><p>B</p><p>C</p>')).toBe('A\n\nB\n\nC')
    expect(plainText('bestowed on them,when He saved them')).toBe('bestowed on them, when He saved them')
    expect(plainText('١٢,٥ and 3,000')).toBe('١٢,٥ and 3,000') // numbers keep their commas
    const c = clip('One. Two. Three. Four.', 12)
    expect(c.more).toBe(true)
    expect(c.text.endsWith('…')).toBe(true)
  })
  it('meaning: English from the app, German from Quran.com, nothing for Arabic, English when offline', async () => {
    expect(await loadMeaning(ayah, 'en')).toMatchObject({ text: ayah.en, lang: 'en' })
    expect(await loadMeaning(ayah, 'ar')).toBeNull()
    const urls = []
    const de = await loadMeaning(ayah, 'de', { fetchImpl: async (u) => { urls.push(u); return res({ verse: { translations: [{ resource_id: 27, text: 'Also gewiß, mit der Erschwernis ist Erleichterung,<sup foot_note=9>1</sup>' }] } }) } })
    expect(de).toEqual({ text: 'Also gewiß, mit der Erschwernis ist Erleichterung,', source: 'Bubenheim & Elyas', lang: 'de' })
    expect(urls[0]).toContain('/verses/by_key/94:5?translations=27')
    const off = await loadMeaning(ayah, 'fr', { fetchImpl: async () => { throw new TypeError('offline') } })
    expect(off.lang).toBe('en')
  })
  it('tafsir: al-Muyassar in Arabic, Ibn Kathir otherwise, with a link to read it all', async () => {
    const urls = []
    const ar = await loadTafsir(ayah, 'ar', { fetchImpl: async (u) => { urls.push(u); return res({ tafsir: { text: 'فإن مع الضيق فرجًا.' } }) } })
    expect(ar).toMatchObject({ text: 'فإن مع الضيق فرجًا.', source: 'التفسير الميسر', more: false })
    expect(urls[0]).toContain('/tafsirs/16/by_ayah/94:5')
    const en = await loadTafsir(ayah, 'ja', { fetchImpl: async () => res({ tafsir: { text: '<p>' + 'Ease. '.repeat(400) + '</p>' } }) })
    expect(en.more).toBe(true)
    expect(en.url).toBe('https://quran.com/94:5/tafsirs/en-tafisr-ibn-kathir')
    expect(await loadTafsir(ayah, 'en', { fetchImpl: async () => res({}, false) })).toBeNull()
  })
  it('shares the ayah, where it is, its meaning and the lesson', () => {
    const t = shareText(ayah, { lang: 'en', meaning: { text: ayah.en }, lesson: ayah.lesson.en, label: 'Ayah of the day' })
    expect(t).toContain(ayah.v)
    expect(t).toContain('Ash-Sharh 94:5')
    expect(t).toContain(ayah.lesson.en)
  })
})
