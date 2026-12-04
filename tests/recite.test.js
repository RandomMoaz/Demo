import { describe, it, expect } from 'vitest'
import { skeleton, similarity, sameWord, tokens, trimExtras, align, locate, Tracker, score, groupMistakes } from '../src/lib/recite.js'
import quran from '../src/assets/quran.json'

const wordsOf = (n) => quran[n].v.flatMap(([a, text]) => text.trim().split(/\s+/).map((ar, i) => ({ ar, a, i })))
// what a speech engine writes: ordinary spelling, no Qur'anic marks
const FATIHA = 'بسم الله الرحمن الرحيم الحمد لله رب العالمين الرحمن الرحيم مالك يوم الدين اياك نعبد واياك نستعين اهدنا الصراط المستقيم صراط الذين انعمت عليهم غير المغضوب عليهم ولا الضالين'
const NAS = 'قل اعوذ برب الناس ملك الناس اله الناس من شر الوسواس الخناس الذي يوسوس في صدور الناس من الجنة والناس'
const KAWTHAR = 'انا اعطيناك الكوثر فصل لربك وانحر ان شانئك هو الابتر'

describe('comparing Quranic and everyday spelling', () => {
  it('sees through Uthmani marks and spelling', () => {
    expect(sameWord('ٱلرَّحۡمَٰنِ', 'الرحمن')).toBe(true)
    expect(sameWord('ٱلۡعَٰلَمِينَ', 'العالمين')).toBe(true)
    expect(sameWord('ٱلصِّرَٰطَ', 'الصراط')).toBe(true)
    expect(sameWord('مَٰلِكِ', 'ملك')).toBe(true) // both readings, maliki and maaliki
    expect(sameWord('شَانِئَكَ', 'شانيك')).toBe(true)
    expect(skeleton('إِيَّاكَ')).toBe(skeleton('اياك'))
  })
  it('keeps different words apart', () => {
    expect(sameWord('مِن', 'ما')).toBe(false)
    expect(sameWord('ٱلدِّينِ', 'القيامة')).toBe(false)
    expect(sameWord('ٱلنَّاسِ', 'الجنة')).toBe(false)
    expect(similarity('ربك', 'لربك')).toBeGreaterThan(0.7)
  })
  it('drops what is said around the recitation', () => {
    expect(trimExtras(tokens('أعوذ بالله من الشيطان الرجيم بسم الله الرحمن الرحيم قل اعوذ'))).toEqual(['قل', 'اعوذ'])
    expect(trimExtras(tokens('بسم الله الرحمن الرحيم الحمد لله'), { keepBasmala: true })).toEqual(tokens('بسم الله الرحمن الرحيم الحمد لله'))
    expect(trimExtras(tokens('هو الابتر صدق الله العظيم'))).toEqual(['هو', 'الابتر'])
  })
})

describe('align', () => {
  const exp = wordsOf(108).map((w) => w.ar)
  it('matches a clean recitation word for word and stops where the reciter stopped', () => {
    const steps = align(exp, tokens('انا اعطيناك الكوثر فصل'))
    expect(steps.map((s) => s.op)).toEqual(['ok', 'ok', 'ok', 'ok'])
  })
  it('finds a skipped word, a wrong word and an extra word', () => {
    expect(align(exp, tokens('انا الكوثر فصل')).map((s) => s.op)).toEqual(['ok', 'skip', 'ok', 'ok'])
    expect(align(exp, tokens('انا اعطيناك النهر فصل')).map((s) => s.op)).toEqual(['ok', 'ok', 'wrong', 'ok'])
    expect(align(exp, tokens('انا اعطيناك يعني الكوثر')).map((s) => s.op)).toEqual(['ok', 'ok', 'extra', 'ok'])
  })
  it('finds where a reciter started', () => {
    const nas = wordsOf(114).map((w) => w.ar)
    expect(locate(nas, tokens('من شر الوسواس الخناس'))).toBe(nas.findIndex((w, k) => k >= 8 && sameWord(w, 'من')))
    expect(locate(nas, tokens('كلام لا علاقة له'))).toBe(-1)
  })
})

describe('Tracker', () => {
  it('follows a perfect recitation of Al-Fatihah, said with the isti’adha first', () => {
    const t = new Tracker(wordsOf(1), { basmalaIsText: true })
    const v = t.hear('أعوذ بالله من الشيطان الرجيم ' + FATIHA, true)
    expect(v.finished).toBe(true)
    expect(v.mistakes).toEqual([])
    expect(score(v)).toBe(100)
  })
  it('marks a skipped word and a wrong word, and keeps going', () => {
    const t = new Tracker(wordsOf(1), { basmalaIsText: true })
    const v = t.hear(FATIHA.replace('رب العالمين', 'العالمين').replace('يوم الدين', 'يوم القيامة'), true)
    expect(v.mistakes.map((m) => [m.type, m.a])).toEqual([['skip', 2], ['wrong', 4]])
    expect(v.mistakes[1].heard).toBe('القيامه')
    expect(v.finished).toBe(true)
    expect(score(v)).toBe(Math.round((27 / 29) * 100))
  })
  it('moves on with interim text but only flags mistakes once the text is final', () => {
    const t = new Tracker(wordsOf(108))
    let v = t.hear('انا اعطيناك النهر')
    expect(v.pos).toBe(2)
    expect(v.mistakes).toEqual([])
    v = t.hear('انا اعطيناك النهر', true)
    expect(v.mistakes.map((m) => m.type)).toEqual(['wrong'])
    expect(v.pos).toBe(3)
  })
  it('does not count what people say after reciting as mistakes', () => {
    const t = new Tracker(wordsOf(108))
    const v = t.hear('انا اعطيناك جزاك الله خيرا', true)
    expect(v.mistakes).toEqual([])
    expect(v.pos).toBe(2)
    const f = new Tracker(wordsOf(1), { basmalaIsText: true })
    expect(f.hear(FATIHA + ' آمين', true).mistakes).toEqual([])
  })
  it('marks a wrong last word red even when it sounds nothing like the right one', () => {
    const t = new Tracker(wordsOf(108))
    const v = t.hear('انا اعطيناك كتاب', true)
    expect(v.mistakes.map((m) => [m.type, m.heard])).toEqual([['wrong', 'كتاب']])
    expect(v.pos).toBe(3)
  })
  it('marks a whole skipped ayah, however long, and keeps following', () => {
    const words = wordsOf(67)
    const t = new Tracker(words)
    const ayah = (a) => words.filter((w) => w.a === a).map((w) => w.ar).join(' ')
    const v = t.hear([1, 2, 4].map(ayah).join(' '), true)
    const skipped = v.mistakes.filter((m) => m.type === 'skip')
    expect(new Set(skipped.map((m) => m.a))).toEqual(new Set([3]))
    expect(skipped).toHaveLength(words.filter((w) => w.a === 3).length)
    expect(v.extras).toBe(0)
    expect(v.pos).toBe(words.findIndex((w) => w.a === 5))
  })
  it('marks a skipped ayah while still listening, once the next ayah is clearly under way', () => {
    const words = wordsOf(67)
    const t = new Tracker(words)
    const ayah = (a) => words.filter((w) => w.a === a).map((w) => w.ar).join(' ')
    const v = t.hear([1, 2].map(ayah).join(' ') + ' ' + ayah(4).split(' ').slice(0, 5).join(' '))
    expect(v.state[words.findIndex((w) => w.a === 3)]).toBe('skip')
  })
  it('lists a skipped ayah once in the summary, named as a whole ayah', () => {
    const words = wordsOf(67)
    const t = new Tracker(words)
    const ayah = (a) => words.filter((w) => w.a === a).map((w) => w.ar).join(' ')
    const v = t.hear([1, 2, 4].map(ayah).join(' ').replace('الذي', 'التي'), true)
    const g = groupMistakes(v.mistakes, words)
    const skip = g.filter((m) => m.type === 'skip')
    expect(skip).toHaveLength(1)
    expect(skip[0]).toMatchObject({ ayat: [3, 3], a: 3, count: words.filter((w) => w.a === 3).length })
    expect(skip[0].expected.endsWith('…')).toBe(true)
    // a part of an ayah is not called a whole ayah
    const f = new Tracker(wordsOf(1), { basmalaIsText: true })
    const part = groupMistakes(f.hear(FATIHA.replace('اياك نعبد واياك نستعين', 'اياك نستعين'), true).mistakes, wordsOf(1))
    expect(part.filter((m) => m.type === 'skip').map((m) => [m.count, m.ayat])).toEqual([[2, undefined]])
  })
  it('does not punish going back to repeat a few words', () => {
    const t = new Tracker(wordsOf(112))
    const v = t.hear('قل هو الله احد الله الصمد الله الصمد', true)
    expect(v.mistakes).toEqual([])
    expect(v.pos).toBe(6)
  })
  it('keeps أمين when it is the word of the ayah', () => {
    const words = wordsOf(26)
    const t = new Tracker(words)
    const k = words.findIndex((w) => w.a === 107)
    t.startAt(k)
    const v = t.hear(words.filter((w) => w.a === 107).map((w) => w.ar).join(' '), true)
    expect(v.mistakes).toEqual([])
    expect(v.pos).toBe(k + words.filter((w) => w.a === 107).length)
  })
  it('carries on across listening sessions', () => {
    const t = new Tracker(wordsOf(114))
    t.hear('قل اعوذ برب الناس', true)
    t.endSession()
    const v = t.hear(NAS.split(' ').slice(4).join(' '), true)
    expect(v.finished).toBe(true)
    expect(v.mistakes).toEqual([])
  })
  it('follows a reciter who starts in the middle, without counting the start as skipped', () => {
    const t = new Tracker(wordsOf(114))
    const v = t.hear('من شر الوسواس الخناس الذي يوسوس', true)
    expect(v.mistakes).toEqual([])
    expect(v.state.slice(0, 8).every((s) => s === 'pending')).toBe(true)
    expect(v.done).toBe(6)
  })
  it('can be told where to start', () => {
    const t = new Tracker(wordsOf(108))
    t.startAt(3)
    expect(t.hear('فصل لربك وانحر', true).pos).toBe(6)
  })
  it('ignores the basmala before surahs where it is not part of the text, and noise words', () => {
    const t = new Tracker(wordsOf(108))
    const v = t.hear('بسم الله الرحمن الرحيم ' + KAWTHAR + ' صدق الله العظيم', true)
    expect(v.finished).toBe(true)
    expect(v.mistakes).toEqual([])
    expect(v.extras).toBe(0)
  })
  it('starts again cleanly', () => {
    const t = new Tracker(wordsOf(108))
    t.hear(KAWTHAR, true)
    expect(t.reset().view().done).toBe(0)
  })
})
