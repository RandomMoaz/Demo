import { describe, it, expect } from 'vitest'
import quran from '../src/assets/quran.json'
import { tajweedAyah, rulesIn, clusters, RULES } from '../src/lib/tajweed.js'

const ayah = (s, a) => quran[s].v.find((v) => v[0] === a)[1]
// "letters=rule" for every coloured piece of an ayah, word by word
const marked = (s, a) => tajweedAyah(ayah(s, a)).map((w) => w.filter((x) => x.r).map((x) => `${x.t}=${x.r}`))
// marks may be stored in either order (shadda + fatha): compare in canonical order
const has = (s, a, piece) => marked(s, a).flat().map((x) => x.normalize('NFC')).includes(piece.normalize('NFC'))

describe('tajweed from the Uthmani text', () => {
  it('keeps every letter and mark, so the ayah reads exactly as before', () => {
    for (const [s, a] of [[1, 7], [2, 19], [2, 255], [112, 4]]) {
      const words = tajweedAyah(ayah(s, a)).map((w) => w.map((x) => x.t).join(''))
      expect(words.join(' ')).toBe(ayah(s, a).trim())
    }
    expect(clusters('قُلۡ').map((c) => c.ch)).toEqual(['ق', 'ل'])
  })
  it('ghunnah on a doubled nun or meem', () => {
    expect(has(114, 4, 'نَّ=ghunnah')).toBe(true)
    expect(has(2, 3, 'مَّ=ghunnah')).toBe(true)
  })
  it('nun and tanween: ikhfa, idgham with and without ghunnah, iqlab', () => {
    expect(has(113, 2, 'ن=ikhfa')).toBe(true) // مِن شَرِّ
    expect(has(2, 10, 'ضٞ=ikhfa')).toBe(true) // مَرَضٞ فَزَادَهُمُ
    expect(has(2, 19, 'دٞ=idgham')).toBe(true) // وَرَعۡدٞ وَبَرۡقٞ
    expect(has(2, 19, 'قٞ=idgham')).toBe(true) // وَبَرۡقٞ يَجۡعَلُونَ
    expect(has(2, 2, 'دٗ=idghamNo')).toBe(true) // هُدٗى لِّلۡمُتَّقِينَ
    expect(has(2, 5, 'ن=idghamNo')).toBe(true) // مِّن رَّبِّهِمۡ
    expect(has(2, 19, 'طُۢ=iqlab')).toBe(true) // مُحِيطُۢ بِٱلۡكَٰفِرِينَ
  })
  it('meem before ba is hidden (ikhfa shafawi); with a sukun it is clear', () => {
    expect(has(105, 4, 'م=ikhfa')).toBe(true) // تَرۡمِيهِم بِحِجَارَةٖ
    expect(marked(1, 7)[2]).toEqual([]) // أَنۡعَمۡتَ: نۡ and مۡ read clearly
  })
  it('qalqalah on a still ق ط ب ج د, and on the last letter when stopping', () => {
    expect(has(2, 3, 'قۡ=qalqalah')).toBe(true)
    expect(has(112, 1, 'دٌ=qalqalah')).toBe(true)
    expect(has(113, 2, 'قَ=qalqalah')).toBe(true)
    expect(has(112, 4, 'دُۢ=qalqalah')).toBe(true) // the iqlab sign at the end of a surah is for carrying on
  })
  it('long madd on the maddah, madd as-silah on the small waw', () => {
    expect(has(1, 7, 'آ=madd')).toBe(true)
    expect(has(2, 19, 'يٓ=madd')).toBe(true)
    expect(has(112, 4, 'هُۥ=madd2')).toBe(true)
  })
  it('letters that are written but not read', () => {
    expect(marked(1, 1)[1][0]).toBe('ٱل=silent') // ٱللَّهِ after بِسۡمِ
    expect(marked(112, 2)[0].join()).not.toContain('ٱ=') // an ayah that starts with hamzat al-wasl reads it
    expect(has(2, 10, 'اْ=silent')).toBe(true) // كَانُواْ
    expect(has(2, 5, 'وْ=silent')).toBe(true) // أُوْلَـٰٓئِكَ
  })
  it('lists only the rules on the page', () => {
    expect(rulesIn([ayah(108, 1), ayah(108, 2), ayah(108, 3)]).every((r) => RULES.includes(r))).toBe(true)
    expect(rulesIn(quran[2].v.map((v) => v[1]))).toEqual(RULES)
  })
  it('handles the whole Qur’an without losing a letter', () => {
    for (const s of Object.values(quran)) for (const [, text] of s.v) {
      expect(tajweedAyah(text).map((w) => w.map((x) => x.t).join('')).join(' ')).toBe(text.trim().split(/\s+/).join(' '))
    }
  })
})
