// Tajweed rules read from the Uthmani text itself. The text (Madinah mushaf orthography, as in Tanzil / KFGQPC) already
// marks most rules: a letter with a sukun is pronounced clearly, a nun with no mark is hidden or merged, the "open"
// tanween (ٗ ٖ ٞ) means ikhfa or idgham, a small meem (ۢ ۭ) means iqlab, the maddah (ٓ) a long madd, ٱ a hamzat al-wasl.
// So the colours follow the mushaf, not guesses. Pure, no DOM.

export const RULES = ['madd', 'madd2', 'ghunnah', 'ikhfa', 'idgham', 'idghamNo', 'iqlab', 'qalqalah', 'silent']

const SUKUN = 'ۡ'
const SILENT_MARK = /[ْ۟۠]/ // round zero / rectangular zero over a letter that is not read
const SHADDA = 'ّ'
const VOWEL = /[ً-ِٖٗٞ]/
const TANWEEN_OPEN = /[ٖٗٞ]/
const IQLAB = /[ۭۢ]/
const MADDAH = 'ٓ'
const SILAH = /[ۥۦ]/

const IKHFA = new Set('تثجدذزسشصضطظفقك')
const IDGHAM = new Set('ينمو')
const IDGHAM_NO = new Set('لر')
const QALQALAH = new Set('قطبجد')
const CARRIERS = new Set('اى') // the alif / ya written after a tanween and not read

const isLetter = (ch) => /[ء-غف-يٱـ]/.test(ch)

/** Split a word into letters, each with the marks written on it: [{ ch, marks, text }]. */
export function clusters(word) {
  const out = []
  for (const ch of word) {
    if (isLetter(ch) || !out.length) out.push({ ch, marks: '', text: ch })
    else { const c = out[out.length - 1]; c.marks += ch; c.text += ch }
  }
  return out
}

/**
 * The rules in one ayah. Returns one entry per word: [{ t: text, r: rule | null }] — neighbouring letters with the
 * same rule are joined, so a word is drawn in as few pieces as possible.
 */
export function tajweedAyah(text) {
  const words = String(text).trim().split(/\s+/).map(clusters)
  const flat = []
  words.forEach((cs, w) => cs.forEach((c, i) => flat.push({ ...c, w, i })))
  const rule = new Array(flat.length).fill(null)

  const silent = (k) => {
    const c = flat[k]
    if (SILENT_MARK.test(c.marks)) return true
    if (c.ch === 'ٱ') return k > 0 // hamzat al-wasl is read only when the ayah starts with it
    // lam shamsiyya: ٱل + a letter with shadda, the lam itself unmarked
    if (c.ch === 'ل' && !c.marks && flat[k - 1]?.ch === 'ٱ' && flat[k + 1]?.marks.includes(SHADDA) && flat[k + 1].w === c.w) return true
    return false
  }
  // the next letter that is actually read
  const next = (k) => {
    for (let j = k + 1; j < flat.length; j++) {
      const c = flat[j]
      if (c.ch === 'ـ' || !isLetter(c.ch)) continue
      if (silent(j)) continue
      if (CARRIERS.has(c.ch) && !c.marks) continue
      return c
    }
    return null
  }

  flat.forEach((c, k) => {
    const m = c.marks
    if (silent(k)) { rule[k] = 'silent'; return }
    if ((c.ch === 'ن' || c.ch === 'م') && m.includes(SHADDA)) { rule[k] = 'ghunnah'; return }
    if (m.includes(MADDAH)) { rule[k] = 'madd'; return }
    const n = next(k)
    // the last letter of an ayah is read with a stop: its iqlab sign only applies when carrying on to the next ayah
    if (IQLAB.test(m)) { rule[k] = n ? 'iqlab' : QALQALAH.has(c.ch) ? 'qalqalah' : null; return }
    // nun with no mark at all, or an "open" tanween: hidden or merged into the next letter
    const bareNun = c.ch === 'ن' && !VOWEL.test(m) && !m.includes(SUKUN) && !m.includes(SHADDA)
    if ((bareNun || TANWEEN_OPEN.test(m)) && n) {
      if (IKHFA.has(n.ch)) { rule[k] = 'ikhfa'; return }
      if (IDGHAM.has(n.ch)) { rule[k] = 'idgham'; return }
      if (IDGHAM_NO.has(n.ch)) { rule[k] = 'idghamNo'; return }
      if (n.ch === 'ب') { rule[k] = 'iqlab'; return }
    }
    // meem with no sukun before ba: ikhfa shafawi
    if (c.ch === 'م' && !VOWEL.test(m) && !m.includes(SUKUN) && !m.includes(SHADDA) && n?.ch === 'ب') { rule[k] = 'ikhfa'; return }
    if (QALQALAH.has(c.ch) && (m.includes(SUKUN) || !n)) { rule[k] = 'qalqalah'; return }
    if (SILAH.test(m)) { rule[k] = 'madd2' }
  })

  return words.map((cs, w) => {
    const segs = []
    flat.forEach((c, k) => {
      if (c.w !== w) return
      const last = segs[segs.length - 1]
      if (last && last.r === rule[k]) last.t += c.text
      else segs.push({ t: c.text, r: rule[k] })
    })
    return segs
  })
}

/** Which rules appear in a list of ayah texts (for a legend that shows only what is on the page). */
export function rulesIn(texts) {
  const seen = new Set()
  for (const t of texts) for (const w of tajweedAyah(t)) for (const s of w) if (s.r) seen.add(s.r)
  return RULES.filter((r) => seen.has(r))
}
