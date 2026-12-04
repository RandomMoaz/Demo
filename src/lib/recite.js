// Recitation tracking: follow a reciter through a surah from speech-to-text output, word by word, and find
// skipped, wrong and extra words. Works with any speech engine that gives Arabic text. Pure, no DOM.
import { normalizeArabic } from './quranNlp.js'

// the same few thousand words are compared again on every update from the speech engine: remember their forms
const SKELETONS = new Map()
const SAME = new Map()

/** A spelling-proof form for comparing Qur'anic (Uthmani) text with ordinary written Arabic from speech engines. */
export function skeleton(word) {
  let s = SKELETONS.get(word)
  if (s !== undefined) return s
  s = normalizeArabic(word)
    .replace(/[ؤ]/g, 'و') // ؤ -> و
    .replace(/[ئ]/g, 'ي') // ئ -> ي
    .replace(/[^ب-ي]/g, '') // drop alef, hamza and anything that is not a letter
  if (SKELETONS.size > 50000) SKELETONS.clear()
  SKELETONS.set(word, s)
  return s
}

/** Levenshtein distance between two strings. */
function lev(a, b) {
  if (a === b) return 0
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[b.length]
}

/** 0–1: how alike two words are once spelling differences are set aside. */
export function similarity(a, b) {
  const x = skeleton(a), y = skeleton(b)
  if (!x && !y) return normalizeArabic(a) === normalizeArabic(b) ? 1 : 0
  if (!x || !y) return 0
  return 1 - lev(x, y) / Math.max(x.length, y.length)
}

/** Same word? Short words must be spelled the same; longer ones may differ by a letter (speech engines slip). */
export function sameWord(a, b) {
  const key = a + '\u0000' + b
  let r = SAME.get(key)
  if (r !== undefined) return r
  const s = similarity(a, b)
  r = Math.min(skeleton(a).length, skeleton(b).length) <= 2 ? s === 1 : s >= 0.75
  if (SAME.size > 200000) SAME.clear()
  SAME.set(key, r)
  return r
}

export const tokens = (text) => normalizeArabic(text).split(' ').filter((w) => /[ء-ي]/.test(w))

// said around a recitation but not part of the surah's text
const OPENERS = [tokens('أعوذ بالله من الشيطان الرجيم'), tokens('بسم الله الرحمن الرحيم')]
// said after reciting (longest first): never a mistake. Not in the Qur'an as phrases, so safe to drop before matching.
const CLOSERS = ['صدق الله العظيم', 'جزاكم الله خيرا', 'جزاك الله خيرا'].map(tokens)
// "amin" after Al-Fatihah: also a word of the Qur'an (رسول أمين), so only ignored when left over after matching
const AFTERWORDS = tokens('آمين')

/** Remove the isti'adha / basmala at the start (unless the basmala is the text itself) and what is said after reciting. */
export function trimExtras(heard, { keepBasmala = false, openers = true } = {}) {
  let h = heard.slice()
  let changed = openers
  while (changed) {
    changed = false
    for (const [k, op] of OPENERS.entries()) {
      if (k === 1 && keepBasmala) continue
      if (h.length >= op.length && op.every((w, i) => sameWord(h[i], w))) { h = h.slice(op.length); changed = true }
    }
  }
  for (const c of CLOSERS) {
    if (h.length >= c.length && c.every((w, i) => sameWord(h[h.length - c.length + i], w))) { h = h.slice(0, -c.length); break }
  }
  return h
}

const COST = { sub: 1, skip: 1, extra: 0.7 } // an extra word is the cheapest guess for noise

/**
 * Align what was heard with the expected words, starting at the first expected word. The end of `expected` is free
 * (the reciter has not got there yet). Returns steps in order: { op: 'ok'|'wrong'|'skip'|'extra', e?, h? } where e
 * and h are indexes into expected and heard.
 */
export function align(expected, heard) {
  const m = expected.length, n = heard.length
  const D = Array.from({ length: n + 1 }, () => new Float64Array(m + 1))
  const B = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1)) // 1 diag, 2 extra (up), 3 skip (left)
  for (let j = 1; j <= m; j++) { D[0][j] = j * COST.skip; B[0][j] = 3 }
  for (let i = 1; i <= n; i++) { D[i][0] = i * COST.extra; B[i][0] = 2 }
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const diag = D[i - 1][j - 1] + (sameWord(heard[i - 1], expected[j - 1]) ? 0 : COST.sub)
      const up = D[i - 1][j] + COST.extra
      const left = D[i][j - 1] + COST.skip
      if (diag <= up && diag <= left) { D[i][j] = diag; B[i][j] = 1 } else if (up <= left) { D[i][j] = up; B[i][j] = 2 } else { D[i][j] = left; B[i][j] = 3 }
    }
  }
  let j = 0
  for (let k = 1; k <= m; k++) if (D[n][k] < D[n][j]) j = k // the furthest point reached at the lowest cost
  const steps = []
  let i = n
  while (i > 0 || j > 0) {
    const b = i && j ? B[i][j] : i ? 2 : 3
    if (b === 1) { steps.push({ op: sameWord(heard[i - 1], expected[j - 1]) ? 'ok' : 'wrong', e: j - 1, h: i - 1 }); i--; j-- }
    else if (b === 2) { steps.push({ op: 'extra', h: i - 1 }); i-- }
    else { steps.push({ op: 'skip', e: j - 1 }); j-- }
  }
  return steps.reverse()
}

/** Where in `expected` the heard words most likely start (for a reciter who begins mid-surah). -1 if unclear. */
export function locate(expected, heard, from = 0) {
  const k = Math.min(4, heard.length)
  if (k < 2) return -1
  let best = -1, bestScore = 0
  for (let p = from; p <= expected.length - k; p++) {
    let s = 0
    for (let t = 0; t < k; t++) s += sameWord(heard[t], expected[p + t]) ? 1 : 0
    if (s > bestScore) { best = p; bestScore = s }
  }
  return bestScore >= Math.max(2, k - 1) ? best : -1
}

/**
 * Follows one surah. `words` are the surah's words in order ({ ar, a (ayah), i (index in ayah) }).
 * Feed it the speech engine's running text with hear(text, final); call endSession() when the engine restarts.
 * state[k] is 'pending' | 'ok' | 'wrong' | 'skip'; heard[k] holds what was heard for a wrong word.
 */
export class Tracker {
  constructor(words, { basmalaIsText = false } = {}) {
    this.words = words
    this.expected = words.map((w) => w.ar)
    this.basmalaIsText = basmalaIsText
    this.reset()
  }

  reset() {
    this.state = this.words.map(() => 'pending')
    this.heard = this.words.map(() => '')
    this.extras = 0
    this.pos = 0 // the next word the reciter should say
    this.sessionStart = 0
    this.sessionLocated = false
    this.live = { pos: 0, state: null }
    return this
  }

  /** Start following from word k (e.g. the user tapped an ayah). */
  startAt(k) { this.pos = this.sessionStart = Math.max(0, Math.min(k, this.words.length)); this.sessionLocated = true; this.live = { pos: this.pos, state: null } }

  /**
   * The running text of the current listening session. Interim text only moves the reading position on;
   * mistakes are decided when the text is final, so they do not flicker while the engine is still unsure.
   */
  hear(text, final = false) {
    let heard = tokens(text)
    if (this.sessionStart === 0 || !this.sessionLocated) heard = trimExtras(heard, { keepBasmala: this.basmalaIsText && this.sessionStart === 0 })
    else heard = trimExtras(heard, { keepBasmala: true, openers: false })
    if (!heard.length) return this.view()
    if (!this.sessionLocated && heard.length >= 3) {
      // the reciter may have started somewhere else: follow them if the start does not fit where we are
      const here = locate(this.expected, heard, this.sessionStart)
      if (here > this.sessionStart) { this.sessionStart = this.pos = here }
      this.sessionLocated = true
    }
    const state = this.state.slice(), got = this.heard.slice()
    const { pos, extras } = this.follow(this.sessionStart, heard, final, state, got, 0)
    if (final) { this.state = state; this.heard = got; this.extras += extras; this.pos = pos; this.live = { pos, state: null } }
    else this.live = { pos, state }
    return this.view()
  }

  /**
   * Match `heard` against the text from word `start`, writing into state/got. When the reciter leaves out an ayah
   * (or more), the words after the gap fit further on: everything in between is marked skipped and matching goes on
   * from there. Returns { pos, extras }.
   */
  follow(start, heard, final, state, got, depth) {
    const window = this.expected.slice(start, start + heard.length * 2 + 12)
    const steps = align(window, heard)

    // three heard words in a row that do not fit here: did the reciter jump ahead?
    if (depth < 8) {
      const okAt = new Array(heard.length).fill(false)
      for (const s of steps) if (s.op === 'ok') okAt[s.h] = true
      for (let h = 0; h + 2 < heard.length; h++) {
        if (okAt[h] || okAt[h + 1] || okAt[h + 2]) continue
        // where the reciter had got to before these words
        let reached = start
        for (const s of steps) if (s.h != null && s.h < h && s.e != null && s.op !== 'extra') reached = Math.max(reached, start + s.e + 1)
        const tail = heard.slice(h)
        if (!final && tail.length < 4) break // the engine may still change these words
        if (this.repeats(tail, reached)) break // going back over words already said: not a mistake
        const p = this.find(tail, reached + 1)
        if (p < 0) break
        // keep what came before the jump, mark the gap, carry on after it
        const before = this.follow(start, heard.slice(0, h), true, state, got, depth + 1)
        for (let k = before.pos; k < p; k++) if (state[k] === 'pending' || state[k] === 'skip') { state[k] = 'skip'; got[k] = '' }
        const after = this.follow(p, tail, final, state, got, depth + 1)
        return { pos: after.pos, extras: before.extras + after.extras }
      }
    }

    let pos = start, extras = 0, lastOk = -1
    steps.forEach((s, idx) => { if (s.op === 'ok') lastOk = idx })
    steps.forEach((s, idx) => {
      if (s.op === 'extra') { if (final) extras++; return }
      const k = start + s.e
      if (s.op === 'ok') { state[k] = 'ok'; got[k] = ''; pos = k + 1; return }
      // a wrong or skipped word only counts once the reciter has gone past it (or the text is final)
      if (idx > lastOk && !final) return
      if (s.op === 'wrong') { state[k] = 'wrong'; got[k] = heard[s.h]; pos = k + 1 }
      else if (idx < lastOk) state[k] = 'skip'
    })
    // the last words said, with nothing after them to show what they were meant to be. Once final they are wrong
    // attempts at the next words, unless the reciter was repeating, or saying "amin"
    if (final) {
      let t = steps.length
      while (t > 0 && steps[t - 1].op === 'extra') t--
      const tail = steps.slice(t).map((s) => heard[s.h])
      const amin = tail.length === AFTERWORDS.length && AFTERWORDS.every((w, i) => sameWord(tail[i], w))
      if (tail.length && !amin && !this.repeats(tail, pos)) {
        if (tail.length <= 3) {
          for (const said of tail) { if (pos >= this.words.length) break; state[pos] = 'wrong'; got[pos] = said; pos++; extras-- }
        } else if (pos < this.words.length) {
          // a whole phrase that fits nowhere: show where it went wrong, on the next word
          state[pos] = 'wrong'; got[pos] = tail.slice(0, 3).join(' ') + ' …'; pos++; extras--
        }
      }
    }
    return { pos, extras }
  }

  /** Is `said` the reciter going back over words just before `pos` (repeating to get it right)? */
  repeats(said, pos) {
    const k = Math.min(3, said.length)
    if (!k || pos === 0) return false
    for (let p = Math.max(0, pos - 40); p < pos; p++) {
      let n = 0
      for (let i = 0; i < k && p + i < this.expected.length; i++) if (sameWord(said[i], this.expected[p + i])) n++
      if (n === k) return true
    }
    return false
  }

  /** Where `said` fits further on, from word `from` (at most a few pages ahead). -1 if nowhere. */
  find(said, from) {
    const k = Math.min(4, said.length)
    if (k < 3) return -1
    const need = k === 3 ? 3 : k - 1 // of four words one may be misheard; three must all fit
    const last = Math.min(this.expected.length - k, from + 800)
    for (let p = from; p <= last; p++) {
      // cheap first look: one of the first two words must be there
      if (!sameWord(said[0], this.expected[p]) && !sameWord(said[1], this.expected[p + 1])) continue
      let n = 0
      for (let i = 0; i < k; i++) if (sameWord(said[i], this.expected[p + i])) n++
      if (n >= need) return p
    }
    return -1
  }

  /** The engine stopped and will start a fresh session: the next text continues from where we are. */
  endSession() { this.live = { pos: this.pos, state: null }; this.sessionStart = this.pos; this.sessionLocated = true }

  view() {
    const state = this.live.state || this.state
    const done = state.filter((s) => s !== 'pending').length
    const mistakes = []
    state.forEach((s, k) => { if (s === 'wrong' || s === 'skip') mistakes.push({ k, type: s, expected: this.words[k].ar, heard: this.heard[k], a: this.words[k].a }) })
    return { state, heard: this.heard, pos: this.live.pos ?? this.pos, done, total: this.words.length, mistakes, extras: this.extras, finished: done === this.words.length }
  }
}

/**
 * Mistakes for the summary: a run of skipped words becomes one entry. Whole skipped ayat are named as such.
 * Returns [{ type, k, a, expected, heard?, count, ayat? }] where ayat = [from, to] when every word of them was skipped.
 */
export function groupMistakes(mistakes, words) {
  const out = []
  for (const m of mistakes) {
    const prev = out[out.length - 1]
    if (m.type === 'skip' && prev?.type === 'skip' && prev.k + prev.count === m.k) { prev.count++; continue }
    out.push({ ...m, count: 1 })
  }
  for (const g of out) {
    if (g.type !== 'skip' || g.count === 1) continue
    const first = words[g.k], last = words[g.k + g.count - 1]
    const startsAyah = first.i === 0
    const endsAyah = !words[g.k + g.count] || words[g.k + g.count].a !== last.a
    if (startsAyah && endsAyah) g.ayat = [first.a, last.a]
    const shown = words.slice(g.k, g.k + Math.min(g.count, 4)).map((w) => w.ar).join(' ')
    g.expected = g.count > 4 ? `${shown} …` : shown
  }
  return out
}

/** Accuracy for a finished (or stopped) recitation: share of recited words that were right. */
export function score(view) {
  const ok = view.state.filter((s) => s === 'ok').length
  const tried = view.state.filter((s) => s !== 'pending').length
  return tried ? Math.round((ok / tried) * 100) : 0
}
