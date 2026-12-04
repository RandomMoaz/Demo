import { describe, it, expect } from 'vitest'
import { renderToString } from 'react-dom/server'
import { AppProvider } from '../src/context/AppContext.jsx'
import AyahScreen, { AyahCard, ayahText } from '../src/screens/AyahScreen.jsx'
import { ayahOfDay } from '../src/lib/dailyAyah.js'

describe('آية وعبرة screens', () => {
  it('the Home card shows today’s ayah and its lesson', () => {
    const html = renderToString(<AppProvider><AyahCard /></AppProvider>)
    const today = ayahOfDay()
    expect(html).toContain(today.v)
    expect(html).toContain(today.lesson.en.slice(0, 30).replace(/’/g, '’'))
  })
  it('the screen renders with the lesson, today’s action, themes and the days before', () => {
    const html = renderToString(<AppProvider><AyahScreen /></AppProvider>)
    const today = ayahOfDay()
    expect(html).toContain(today.v.split(' ')[0])
    expect(html).toContain('The lesson')
    expect(html).toContain('For today')
    expect(html).toContain('An ayah for how you feel')
    expect(html).toContain('The days before')
  })
  it('has every text in every language', () => {
    const keys = Object.keys(ayahText('en')).sort()
    for (const l of ['ar', 'de', 'fr', 'es', 'ja']) expect(Object.keys(ayahText(l)).sort(), l).toEqual(keys)
  })
})
