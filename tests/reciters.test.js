import { describe, it, expect, beforeEach } from 'vitest'
import { fromQdc, activeAt, wordSpan, ayahSpan } from '../src/lib/recitation.js'
import { loadReciters, loadRecitation, reciterName, qdcUrl, BUILT_IN, resetReciters } from '../src/lib/reciters.js'

// shaped exactly like api.qurancdn.com/api/qdc/audio/reciters/6/audio_files?chapter=1&segments=true (first two ayat)
const QDC = {
  audio_files: [{
    id: 1, chapter_id: 1, duration: 48000, format: 'mp3',
    audio_url: 'https://download.quranicaudio.com/qdc/khalil_al_husary/murattal/1.mp3',
    verse_timings: [
      { verse_key: '1:1', timestamp_from: 0, timestamp_to: 5220, duration: -5220, segments: [[1, 0, 540], [2, 540, 1350], [3, 1350, 2356], [4, 2356, 4810]] },
      { verse_key: '1:2', timestamp_from: 5220, timestamp_to: 11570, duration: -6350, segments: [[1, 5220.0, 6690.0], [2, 6690.0, 7570.0], [3, 7570.0, 8130.0], [4, 8130.0, 10530.0]] },
    ],
  }],
}
const res = (body, ok = true) => ({ ok, status: ok ? 200 : 503, json: async () => body })

describe('Quran.com timings', () => {
  it('become a surah file the player understands', () => {
    const f = fromQdc(QDC, 1)
    expect(f).toMatchObject({ surah: 1, kind: 'surah', audio: QDC.audio_files[0].audio_url })
    expect(f.ayahs[2]).toEqual({ from: 5220, to: 11570, words: [[1, 5220, 6690], [2, 6690, 7570], [3, 7570, 8130], [4, 8130, 10530]] })
    expect(activeAt(f, 6000)).toEqual({ ayah: 2, word: 1 })
    expect(activeAt(f, 2400)).toEqual({ ayah: 1, word: 4 })
    expect(wordSpan(f, 2, 3)).toEqual([7570, 8130])
    expect(ayahSpan(f, 2)).toEqual([5220, 11570])
  })
  it('give nothing when there is no audio or no timings', () => {
    expect(fromQdc({}, 1)).toBeNull()
    expect(fromQdc({ audio_files: [{ audio_url: 'x.mp3', verse_timings: [] }] }, 1)).toBeNull()
    expect(fromQdc({ audio_files: [{ verse_timings: QDC.audio_files[0].verse_timings }] }, 1)).toBeNull()
  })
  it('skip ayat of another surah', () => {
    const json = { audio_files: [{ ...QDC.audio_files[0], verse_timings: [...QDC.audio_files[0].verse_timings, { verse_key: '2:1', timestamp_from: 0, timestamp_to: 1, segments: [] }] }] }
    expect(Object.keys(fromQdc(json, 1).ayahs)).toEqual(['1', '2'])
  })
})

describe('reciters', () => {
  beforeEach(() => resetReciters())

  it('include Al-Husary from quran.com/reciters/6 for every surah', async () => {
    const list = await loadReciters({ fetchImpl: async () => res([], false) })
    const h = list.find((r) => r.slug === 'husary')
    expect(h.qdc).toBe(6)
    expect(h.surahs).toHaveLength(114)
    expect(reciterName(h, 'ar')).toBe('محمود خليل الحصري')
    expect(reciterName(h, 'en')).toBe('Mahmoud Khalil Al-Husary')
    expect(reciterName(h, 'xx')).toBe('Mahmoud Khalil Al-Husary')
    expect(reciterName(h, 'en', true)).toBe('Al-Husary')
    expect(reciterName(h, 'de', true)).toBe('Al-Husary')
  })
  it('list installed reciters first, so an offline copy is the default', async () => {
    const installed = [{ slug: 'alafasy', name: 'Mishary Alafasy', kind: 'ayah', surahs: [1, 114] }]
    const list = await loadReciters({ fetchImpl: async () => res(installed) })
    expect(list.map((r) => r.slug)).toEqual(['alafasy', ...BUILT_IN.map((b) => b.slug)])
    expect(reciterName(list[0], 'ar')).toBe('Mishary Alafasy')
  })
  it('load a built-in surah from the Quran.com API, once', async () => {
    const urls = []
    const fetchImpl = async (u) => { urls.push(u); return u.includes('index.json') ? res([], false) : res(QDC) }
    const a = await loadRecitation('husary', 1, { fetchImpl })
    const b = await loadRecitation('husary', 1, { fetchImpl })
    expect(a).toBe(b)
    expect(a.audio).toContain('download.quranicaudio.com')
    expect(urls.filter((u) => u === qdcUrl(6, 1))).toHaveLength(1)
  })
  it('try again after a failed load instead of remembering the failure', async () => {
    let up = false
    const fetchImpl = async (u) => (u.includes('index.json') ? res([], false) : up ? res(QDC) : res({}, false))
    expect(await loadRecitation('husary', 1, { fetchImpl })).toBeNull()
    up = true
    expect((await loadRecitation('husary', 1, { fetchImpl }))?.kind).toBe('surah')
  })
  it('survive the network being down altogether', async () => {
    const fetchImpl = async () => { throw new TypeError('Failed to fetch') }
    expect(await loadRecitation('husary', 2, { fetchImpl })).toBeNull()
    expect((await loadReciters({ fetchImpl })).map((r) => r.slug)).toEqual(['husary'])
  })
})
