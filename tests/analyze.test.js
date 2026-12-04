import { describe, it, expect } from 'vitest'
import cases from './data/ingredient-cases.json'
import { analyze } from '../src/lib/data.js'
import { rng } from './helpers/ean.js'

const STATES = ['ok', 'warn', 'bad', 'unknown']
const counted = cases.filter((c) => !c.debatable)
const good = counted.filter((c) => !c.knownGap)
const gaps = counted.filter((c) => c.knownGap)

describe('ingredient classification: regression guard', () => {
  it.each(good.map((c) => [c.id, c]))('%s', (_id, c) => {
    expect(analyze(c.text).v).toBe(c.expected)
  })
})

// Each of these is wrong today (see tests/data/README.md). `it.fails` keeps the build green now and
// turns into a failure the moment the engine gets it right, as a reminder to delete `knownGap`.
describe.skipIf(gaps.length === 0)('known gaps (engine currently gets these wrong)', () => {
  for (const c of gaps) {
    it.fails(`${c.id} [${c.knownGap}] ${c.text.slice(0, 50)}`, () => {
      expect(analyze(c.text).v).toBe(c.expected)
    })
  }
})

const FLOORS = { // today's measured values, rounded down; raise them as the engine improves
  dev: { accuracy: 0.98, precision: 0.95, recall: 0.95, greens: 0 },
  holdout: { accuracy: 0.9, precision: 0.9, recall: 0.9, greens: 1 },
}

function evaluate(set) {
  const rows = cases.filter((c) => c.set === set && !c.debatable && !c.knownGap).map((c) => ({ ...c, got: analyze(c.text).v }))
  const matrix = Object.fromEntries(STATES.map((e) => [e, Object.fromEntries(STATES.map((g) => [g, 0]))]))
  for (const r of rows) matrix[r.expected][r.got]++
  const accuracy = rows.filter((r) => r.got === r.expected).length / rows.length
  const tp = matrix.bad.bad, fn = STATES.filter((s) => s !== 'bad').reduce((a, s) => a + matrix.bad[s], 0)
  const fp = STATES.filter((s) => s !== 'bad').reduce((a, s) => a + matrix[s].bad, 0)
  return {
    rows, matrix, accuracy, tp, fn, fp, precision: tp / (tp + fp), recall: tp / (tp + fn),
    greens: rows.filter((r) => (r.expected === 'warn' || r.expected === 'bad') && r.got === 'ok'),
  }
}

// "dev" cases were used while designing the engine, so they only guard against regressions.
// "holdout" cases were written before the engine was run on them; they are the honest accuracy signal.
describe.each(['dev', 'holdout'])('evaluation: %s set', (set) => {
  const e = evaluate(set), f = FLOORS[set]
  const line = (x) => `${x.padEnd(8)}` + STATES.map((g) => String(e.matrix[x][g]).padStart(8)).join('')
  it('prints the confusion matrix and haram precision / recall', () => {
    console.info(['', `[${set}] cases counted: ${e.rows.length} (debatable and known gaps excluded)`, 'rows = expected, columns = engine',
      ''.padEnd(8) + STATES.map((s) => s.padStart(8)).join(''), ...STATES.map(line), '',
      `accuracy          ${(e.accuracy * 100).toFixed(1)}%`,
      `haram precision   ${(e.precision * 100).toFixed(1)}%  (${e.tp} of ${e.tp + e.fp} flagged haram really are)`,
      `haram recall      ${(e.recall * 100).toFixed(1)}%  (${e.tp} of ${e.tp + e.fn} haram cases found)`,
      `false greens      ${e.greens.length}: ${e.greens.map((r) => r.id).join(', ') || 'none'}`].join('\n'))
    expect(e.rows.length).toBeGreaterThan(40)
  })
  // floors = today's measured numbers, raised by WP-HS1 (accuracy 100%, haram precision 100%,
  // recall 100%, 0 false greens; before WP-HS1: 85.7% / 70.8% / 94.4% / 2 false greens).
  // A change must not make them worse; raise the floors as the engine improves.
  it('accuracy does not drop below today', () => expect(e.accuracy).toBeGreaterThanOrEqual(1))
  it('haram precision does not drop below today', () => expect(e.precision).toBeGreaterThanOrEqual(1))
  it('haram recall does not drop below today', () => expect(e.recall).toBeGreaterThanOrEqual(1))
  it('no new false greens (a product with a flagged ingredient called clean)', () => expect(e.greens.length).toBeLessThanOrEqual(0))
})

describe('properties that must always hold', () => {
  // a new sentence, so the word cannot become part of a "may contain traces of ..." list that the text already ends with
  const addSentence = (t, w) => `${t.replace(/[.\s]+$/, '')}. ${w}`
  const solid = good.filter((c) => !/[():;]/.test(c.text) && c.text.includes(','))
  const order = (a, b) => a.localeCompare(b)

  it('the verdict does not depend on the order of the ingredients', () => {
    const r = rng(5)
    for (const c of solid) {
      const parts = c.text.split(',').map((s) => s.trim())
      for (let k = 0; k < 4; k++) {
        const shuffled = [...parts].sort(() => r() - 0.5).join(', ')
        expect(analyze(shuffled).v, `${c.id}: ${shuffled}`).toBe(analyze(c.text).v)
      }
    }
  })
  it('repeating the same ingredient list changes nothing', () => {
    for (const c of good.filter((c) => c.expected !== 'unknown')) {
      const once = analyze(c.text), twice = analyze(`${c.text}, ${c.text}`)
      expect(twice.v, c.id).toBe(once.v)
      expect(twice.found.map((f) => f.id).sort(order)).toEqual(once.found.map((f) => f.id).sort(order))
    }
  })
  it('adding pork never makes a verdict better', () => {
    for (const c of good.filter((c) => c.text.trim().length > 3)) expect(analyze(addSentence(c.text, 'pork')).v, c.id).toBe('bad')
  })
  it('adding gelatin to a clean product never leaves it clean', () => {
    // includes texts with a halal claim: under WP-HS4 policy B a claim never clears a source-dependent ingredient
    for (const c of good.filter((c) => c.expected === 'ok')) expect(analyze(addSentence(c.text, 'gelatin')).v, c.id).not.toBe('ok')
  })
  it('writing an E-number with a hyphen or dash does not change the verdict (WP-HS4)', () => {
    for (const c of ['120', '441', '471', '904', '920', '422', '542', '631', '472e']) {
      const plain = analyze(`Sugar, E${c}`).v
      expect(plain, c).toBe('warn')
      expect(analyze(`Sugar, E-${c}`).v, `E-${c}`).toBe(plain)
      expect(analyze(`Sugar, E–${c}`).v, `E–${c}`).toBe(plain)
    }
  })
  it('letter case does not matter', () => {
    for (const c of good) expect(analyze(c.text.toUpperCase()).v, c.id).toBe(analyze(c.text).v)
  })
  it('never throws and always returns a known state, whatever the input', () => {
    const r = rng(11), junk = ['', ' ', '\n\t', 'ٱلْـ', '🥩🍷', '(((((', ')))', 'E'.repeat(5000), 'a,'.repeat(3000), '\u0000\u0001', '<script>alert(1)</script>']
    for (let i = 0; i < 300; i++) junk.push(Array.from({ length: 1 + Math.floor(r() * 80) }, () => String.fromCharCode(32 + Math.floor(r() * 2000))).join(''))
    for (const t of junk) { const out = analyze(t); expect(STATES).toContain(out.v); expect(Array.isArray(out.found)).toBe(true) }
    for (const t of [null, undefined, 42, {}, []]) expect(STATES).toContain(analyze(t).v)
  })
  it('an unreadable source can never produce a clean verdict', () => {
    for (const c of good.filter((c) => c.expected === 'ok')) expect(analyze(c.text, { trusted: false }).v, c.id).toBe('unknown')
  })
  it('a flagged ingredient is still flagged when the text source is untrusted', () => {
    expect(analyze('Sugar, pork', { trusted: false }).v).toBe('bad')
    expect(analyze('Sugar, gelatin', { trusted: false }).v).toBe('warn')
  })
  it('a halal claim never lowers a haram verdict', () => {
    expect(analyze('Halal certified. Sugar, pork fat').v).toBe('bad')
    expect(analyze('Halal. Wine, sugar').v).toBe('bad')
  })
  it('a halal claim is reported as a claim, not as verification', () => {
    expect(analyze('Halal beef, salt').cert).toBe(true)
    expect(analyze('Not halal beef, salt').cert).toBe(false)
  })
})

describe('alcohol rule: Unicode word boundaries (Prince lactosérum fix)', () => {
  // Prince (7622210449283) — the real French ingredient text recorded from Open Food
  // Facts on 2026-11-28. Its whey ingredient "lactosérum" ends in "rum"; the old
  // ASCII \b treated é as a word boundary and flagged it as alcohol.
  const PRINCE_FR = 'Céréale 50 % (Farine de blé 34,8 %, farine de blé complet 15,2 %), sucre, huiles végétales (palme, colza), cacao maigre en poudre 4,5 %, sirop de glucose, amidon de blé, poudres à lever (carbonates d\u2019ammonium, carbonates de sodium), émulsifiant (lécithines de soja), sel, lait écrémé en poudre, perméat de lactosérum (de lait), arômes. Peut contenir œuf.'
  const alcoholFlag = (t, opts) => analyze(t, opts).found.some((f) => f.id === 'alcohol')
  it('lactosérum (whey) is not alcohol: the rum inside it is not a word', () => {
    for (const t of ['lactosérum', 'perméat de lactosérum (de lait)', 'protéines de lactosérum', 'lactosérum,', 'au lactosérum.']) {
      expect(alcoholFlag(t), t).toBe(false)
      expect(analyze(t).v, t).not.toBe('bad')
    }
  })
  it('real rum is still haram, at any boundary or case', () => {
    for (const t of ['rum', 'rum cake', '(rum)', 'RUM', 'Dark rum, sugar']) expect(analyze(t).v, t).toBe('bad')
  })
  it('other alcohol terms still match at real boundaries', () => {
    for (const t of ['beer', 'alcool', 'ethanol', 'mirin']) expect(analyze(t).v, t).toBe('bad')
  })
  it('crumb keeps no alcohol flag (rum inside an ASCII word was already safe)', () => {
    expect(alcoholFlag('crumb')).toBe(false)
    expect(alcoholFlag('ginger')).toBe(false)
  })
  it('the full Prince French ingredient text is unknown, with no alcohol flag', () => {
    const r = analyze(PRINCE_FR, { trusted: false })
    expect(r.found.some((f) => f.id === 'alcohol')).toBe(false)
    expect(r.v).toBe('unknown')
  })
})

describe('§B boundary fix: removal and halal-claim patterns use Unicode letter boundaries', () => {
  // The old ASCII \b treated an accented or other non-ASCII letter as a word break, so a negation,
  // safe-source, alcohol-free, flavour or halal phrase glued to such a letter fired and removed a
  // real flag (or set the halal claim). Expected values = the current output for the same text
  // with an ASCII letter in place of the non-ASCII one.
  const ids = (t) => analyze(t).found.map((f) => f.id)
  it('a negation glued to a non-ASCII letter does not remove pork', () => {
    for (const t of ['Sugar, water, xáno pork', 'Sugar, pork freeé', 'Sugar, pork-freeé', 'Sugar, 中no pork', 'Sugar, لno pork']) {
      expect(analyze(t).v, t).toBe('bad')
      expect(ids(t), t).toEqual(['pork'])
    }
    // the separate, real "no pork" is still removed; the glued "contains" no longer swallows "or gelatin"
    expect(analyze('Sugar, xécontains no pork or gelatin').v).toBe('warn')
    expect(ids('Sugar, xécontains no pork or gelatin')).toEqual(['gelatin'])
  })
  it('a halal word glued to a non-ASCII letter is not a halal claim', () => {
    for (const t of ['Gelatin, sugar, xéhalal', 'Gelatin, sugar, halalé']) {
      const r = analyze(t)
      expect(r.cert, t).toBe(false)
      expect(r.v, t).toBe('warn')
      expect(ids(t), t).toEqual(['gelatin'])
    }
  })
  it('the meat-ham rewrite does not drop ham when the meat word is glued to a non-ASCII letter', () => {
    expect(analyze('Sugar, xébeef ham').v).toBe('bad')
    expect(ids('Sugar, xébeef ham')).toContain('pork')
  })
  it('the wine-vinegar rewrite does not fire next to a non-ASCII letter', () => {
    expect(analyze('Sugar, wine vinegaré').v).toBe('bad') // was warn: the rewrite hid the alcohol flag
    expect(ids('Sugar, wine vinegaré')).toEqual(['alcohol'])
    expect(analyze('Sugar, xéwine vinegar').v).toBe('ok') // "xéwine" is not the word wine, as for the alcohol rule
    expect(ids('Sugar, xéwine vinegar')).toEqual([])
  })
  it('safe-source, alcohol-free and flavour removals do not fire next to a non-ASCII letter', () => {
    for (const [t, v, f] of [
      ['Sugar, alcohol-freeé', 'bad', ['alcohol']],
      ['Sugar, xéfish gelatin', 'warn', ['gelatin']],
      ['Sugar, xémicrobial lipase', 'warn', ['enzymes']],
      ['Sugar, E471 from palm oilé', 'warn', ['mono']],
      ['Non-alcoholic. Sugar, rum flavouré', 'bad', ['alcohol']],
    ]) {
      expect(analyze(t).v, t).toBe(v)
      expect(ids(t), t).toEqual(f)
    }
  })
  it('a non-ASCII neighbour now behaves exactly like an ASCII-letter neighbour', () => {
    for (const [t, ctl] of [
      ['Sugar, water, xáno pork', 'Sugar, water, xano pork'], ['Sugar, pork freeé', 'Sugar, pork freex'],
      ['Gelatin, sugar, xéhalal', 'Gelatin, sugar, xehalal'], ['Sugar, wine vinegaré', 'Sugar, wine vinegarx'],
      ['Sugar, xéwine vinegar', 'Sugar, xewine vinegar'], ['Sugar, alcohol-freeé', 'Sugar, alcohol-freex'],
      ['Sugar, xéfish gelatin', 'Sugar, xefish gelatin'], ['Sugar, xémicrobial lipase', 'Sugar, xemicrobial lipase'],
      ['Sugar, E471 from palm oilé', 'Sugar, E471 from palm oilx'], ['Non-alcoholic. Sugar, rum flavouré', 'Non-alcoholic. Sugar, rum flavourx'],
      ['Sugar, xécontains no pork or gelatin', 'Sugar, xecontains no pork or gelatin'],
    ]) {
      const a = analyze(t), b = analyze(ctl)
      expect(a.v, t).toBe(b.v)
      expect(a.found.map((f) => f.id), t).toEqual(b.found.map((f) => f.id))
      expect(a.cert, t).toBe(b.cert)
    }
  })
  it('NOT_HALAL is deliberately unchanged: a glued "not halal" still blocks the halal claim', () => {
    expect(analyze('Gelatin, xénot halal').cert).toBe(false)
    expect(analyze('Gelatin, xénot halal').v).toBe('warn')
    expect(analyze('Not halal beef, salt').cert).toBe(false)
    expect(analyze('Not halal beef, salt').v).toBe('warn')
  })
  it('real negations, safe sources, alcohol-free wording and halal claims still work', () => {
    for (const [t, v, f, cert] of [
      ['Sugar, no pork', 'ok', [], false],
      ['Sugar, pork-free', 'ok', [], false],
      ['Sugar, pork free', 'ok', [], false],
      ['Contains no pork or gelatin. Sugar, salt', 'ok', [], false],
      ['Chicken flavour (no meat), salt', 'ok', [], false],
      ['Jalapeño flavour (no meat), salt', 'ok', [], false],
      ['Fish gelatin, sugar', 'ok', [], false],
      ['Microbial rennet, milk, salt', 'ok', [], false],
      ['Vegetable glycerin, sugar', 'ok', [], false],
      ['Blood orange juice, sugar', 'ok', [], false],
      ['E471 (palm), sugar', 'ok', [], false],
      ['E471 from palm oil, sugar', 'ok', [], false],
      ['Microbial lipase, milk', 'ok', [], false],
      ['Alcohol-free. Sugar, water', 'ok', [], false],
      ['Non-alcoholic rum flavour, sugar', 'ok', [], false],
      ['0% alcohol, sugar', 'ok', [], false],
      ['Halal beef, salt', 'warn', ['meat'], true],
      ['Halal certified. Gelatin, sugar', 'warn', ['gelatin'], true],
      ['Turkey ham, salt', 'warn', ['meat'], false],
      ['Wine vinegar, sugar', 'warn', ['winevinegar'], false],
      ['Balsamic vinegar, salt', 'warn', ['winevinegar'], false],
      ['حلال. جيلاتين، سكر', 'warn', ['gelatin'], true],
      ['بدون كحول. سكر', 'ok', [], false],
      ['خالي من الخنزير. سكر', 'ok', [], false],
    ]) {
      const r = analyze(t)
      expect(r.v, t).toBe(v)
      expect(r.found.map((x) => x.id), t).toEqual(f)
      expect(r.cert, t).toBe(cert)
    }
  })
  it('the non-alcoholic gate uses Unicode boundaries: a glued non-ASCII letter cannot switch on the flavour removal', () => {
    // "non-alcoholicé" / "énon-alcoholic" are not the phrase "non-alcoholic", so "rum flavour" stays flagged.
    // Before this fix the gate used ASCII \b: "non-alcoholicé. rum flavour" returned ok with no flags.
    for (const [t, ctl] of [
      ['Sugar, non-alcoholicé. rum flavour', 'Sugar, non-alcoholicx. rum flavour'],
      ['Sugar, énon-alcoholic. rum flavour', 'Sugar, xnon-alcoholic. rum flavour'],
    ]) {
      const a = analyze(t), b = analyze(ctl)
      expect(a.v, t).not.toBe('ok')
      expect(ids(t), t).toContain('alcohol')
      expect(a.v, t).toBe(b.v)
      expect(ids(t), t).toEqual(ids(ctl))
    }
    expect(analyze('Non-alcoholic. Sugar, rum flavour').v).toBe('ok') // the real phrase still switches it on
  })
})
