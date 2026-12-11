import { describe, it, expect } from 'vitest'
import { lookupProduct, lookupCodesFor, productUrl } from '../src/lib/productLookup.js'
import { validGtin } from '../src/lib/scanCodes.js'

/* WP-HS2 lookup-path tests. All Open Food Facts responses are fixtures — no live calls.
   Fixtures marked "recorded" are verbatim field subsets of real OFF API responses
   fetched on 2026-11-28 (product API, fields=product_name,brands,ingredients_text,
   ingredients_text_en,labels,lang). Fixtures marked "simulated" are OFF-shaped payloads
   built for this suite; their codes are synthetic GTINs generated below, NOT real
   product barcodes (the historical Hormel/Armour test barcodes were never recorded). */

// build a valid GTIN of any length by solving for its check digit
const gtin = (base) => { for (let d = 0; d <= 9; d++) if (validGtin(base + d)) return base + d; throw new Error('no check digit') }
const UPC = gtin('20260001122') // synthetic 12-digit UPC-A
const EAN8 = gtin('2026001') // synthetic 8-digit EAN-8

const RECORDED_NUTELLA = { // code 3017624010701, recorded 2026-11-28
  status: 1, code: '3017624010701',
  product: {
    product_name: 'Nutella', brands: 'Ferrero', lang: 'de', labels: 'Glutenfrei',
    ingredients_text: 'sugar, palm oil, hazelnuts, skimmed milk powder, fat reduced cocoa, emulsifier, vanillin',
    ingredients_text_en: 'sugar, palm oil, hazelnuts (13%), skimmed milk powder (8.7%), fat reduced cocoa (7.4%), emulsifier: lecithins (soya), vanillin',
  },
}
const RECORDED_PEANUT_BUTTER = { // UPC-A 036000291452; OFF itself reports code 0036000291452, recorded 2026-11-28
  status: 1, code: '0036000291452',
  product: {
    product_name: 'Alaska Peanut Butter - Creamy', brands: 'Alaska', lang: 'en', labels: '',
    ingredients_text: 'Roasted peanuts, sugar, salt, soya, hydrogenated edible vegetable oil (E471)',
    ingredients_text_en: 'Roasted peanuts, sugar, salt, soya, hydrogenated edible vegetable oil (E471)',
  },
}
const RECORDED_ARMOUR_LARD = { // code 0050100503505, recorded 2026-11-28 (search + product API)
  status: 1, code: '0050100503505',
  product: {
    product_name: 'Lard', brands: 'Armour', lang: 'en',
    ingredients_text: 'LARD AND HYDROGENATED LARD, BHA, PROPYL GALLATE AND CITRIC ACID ADDED TO PROTECT FLAVOR.',
    ingredients_text_en: 'LARD AND HYDROGENATED LARD, BHA, PROPYL GALLATE AND CITRIC ACID ADDED TO PROTECT FLAVOR.',
  },
}
const NOT_FOUND = { status: 0, status_verbose: 'product not found' }

// fetchFn stub: routes by the code in the URL; a route value of 'throw' is a network
// failure, 'badjson' is an unparseable body, an Error is thrown, anything else is JSON.
function stubFetch(routes) {
  const calls = []
  const fetchFn = async (url) => {
    calls.push(url)
    const code = url.match(/\/product\/(\d+)\.json/)[1]
    const body = routes[code]
    if (body === undefined) throw new Error(`no stub for ${code}`)
    if (body === 'throw') throw new Error('network down')
    return { json: async () => { if (body === 'badjson') throw new Error('not json'); return body } }
  }
  fetchFn.calls = calls
  return fetchFn
}
const codesCalled = (f) => f.calls.map((u) => u.match(/\/product\/(\d+)\.json/)[1])

describe('lookupCodesFor (GTIN forms)', () => {
  it('keeps an EAN-13 exactly as scanned', () => expect(lookupCodesFor('3017624010701')).toEqual({ original: '3017624010701', codes: ['3017624010701'] }))
  it('keeps an EAN-8 exactly as scanned', () => expect(lookupCodesFor(EAN8).codes).toEqual([EAN8]))
  it('tries the EAN-13 form of a UPC-A first, then the original UPC-A', () => expect(lookupCodesFor(UPC)).toEqual({ original: UPC, codes: [`0${UPC}`, UPC] }))
  it('reduces a GTIN-14 with a leading zero to the 13-digit form', () => expect(lookupCodesFor('03017624010701').codes).toEqual(['3017624010701']))
  it('rejects codes with a wrong check digit, wrong length, or non-digits', () => {
    for (const bad of ['3017624010702', '1234567', '12345', 'abcdefghijkl', '', '  ', null, undefined]) expect(lookupCodesFor(bad), String(bad)).toBeNull()
  })
  it('trims surrounding whitespace like the scanner does', () => expect(lookupCodesFor(' 3017624010701\n')?.original).toBe('3017624010701'))
})

describe('lookupProduct outcomes', () => {
  it('classifies a found product from its ingredient text (recorded Nutella fixture)', async () => {
    const f = stubFetch({ '3017624010701': RECORDED_NUTELLA })
    const o = await lookupProduct('3017624010701', { fetchFn: f })
    expect(o.kind).toBe('product'); expect(o.name).toBe('Nutella · Ferrero')
    expect(o.v).toBe('ok'); expect(o.hasIngredients).toBe(true); expect(o.conflict).toBe(false)
    expect(f.calls[0]).toBe(productUrl('3017624010701'))
  })
  it('an invalid barcode never reaches the network and never yields a verdict', async () => {
    const f = stubFetch({})
    for (const bad of ['3017624010702', '12345', 'hello', '']) {
      const o = await lookupProduct(bad, { fetchFn: f })
      expect(o.kind, bad).toBe('invalid-code')
    }
    expect(f.calls).toEqual([])
  })
  it('product not found is its own outcome, distinct from an unknown verdict', async () => {
    const f = stubFetch({ '3017624010701': NOT_FOUND })
    const o = await lookupProduct('3017624010701', { fetchFn: f })
    expect(o.kind).toBe('not-found'); expect(o.triedCodes).toEqual(['3017624010701'])
  })
  it('a network failure is a network-error, not a verdict', async () => {
    const o = await lookupProduct('3017624010701', { fetchFn: stubFetch({ '3017624010701': 'throw' }) })
    expect(o.kind).toBe('network-error')
  })
  it('a malformed response is a malformed outcome, not a verdict', async () => {
    expect((await lookupProduct('3017624010701', { fetchFn: stubFetch({ '3017624010701': 'badjson' }) })).kind).toBe('malformed')
    expect((await lookupProduct('3017624010701', { fetchFn: stubFetch({ '3017624010701': { status: 1 } }) })).kind).toBe('malformed') // status 1 but no product
    expect((await lookupProduct('3017624010701', { fetchFn: stubFetch({ '3017624010701': { status: 2 } }) })).kind).toBe('malformed')
    expect((await lookupProduct('3017624010701', { fetchFn: stubFetch({ '3017624010701': null }) })).kind).toBe('malformed')
  })
})

describe('UPC-A / EAN-13 behaviour (verified live against OFF on 2026-11-28)', () => {
  it('finds a UPC-A product under its EAN-13 form and preserves the scanned UPC-A', async () => {
    const f = stubFetch({ '0036000291452': RECORDED_PEANUT_BUTTER })
    const o = await lookupProduct('036000291452', { fetchFn: f })
    expect(o.kind).toBe('product'); expect(o.code).toBe('036000291452'); expect(o.lookupCode).toBe('0036000291452')
    expect(codesCalled(f)).toEqual(['0036000291452']) // canonical form first; no second call needed
    expect(o.v).toBe('warn') // E471 with no stated source in the recorded ingredient text
  })
  it('falls back to the original UPC-A form when the EAN-13 form is not in the database', async () => {
    const f = stubFetch({ [`0${UPC}`]: NOT_FOUND, [UPC]: RECORDED_PEANUT_BUTTER })
    const o = await lookupProduct(UPC, { fetchFn: f })
    expect(o.kind).toBe('product'); expect(o.lookupCode).toBe(UPC)
    expect(codesCalled(f)).toEqual([`0${UPC}`, UPC])
  })
  it('a UPC-A absent in both forms is not-found with both forms recorded', async () => {
    const f = stubFetch({ [`0${UPC}`]: NOT_FOUND, [UPC]: NOT_FOUND })
    const o = await lookupProduct(UPC, { fetchFn: f })
    expect(o.kind).toBe('not-found'); expect(o.triedCodes).toEqual([`0${UPC}`, UPC])
  })
  it('resolves a GTIN-14 scan to the 13-digit database form', async () => {
    const f = stubFetch({ '3017624010701': RECORDED_NUTELLA })
    const o = await lookupProduct('03017624010701', { fetchFn: f })
    expect(o.kind).toBe('product'); expect(o.lookupCode).toBe('3017624010701'); expect(o.code).toBe('03017624010701')
  })
})

describe('missing or incomplete product data never silently produces ok', () => {
  const base = { product_name: 'Plain Rice Cakes', brands: 'Somebrand', lang: 'en' }
  it('no ingredient fields at all -> unknown', async () => {
    const o = await lookupProduct('3017624010701', { fetchFn: stubFetch({ '3017624010701': { status: 1, product: { ...base } } }) })
    expect(o.kind).toBe('product'); expect(o.v).toBe('unknown'); expect(o.hasIngredients).toBe(false)
  })
  it('empty ingredient text -> unknown', async () => {
    const o = await lookupProduct('3017624010701', { fetchFn: stubFetch({ '3017624010701': { status: 1, product: { ...base, ingredients_text: '', ingredients_text_en: '' } } }) })
    expect(o.v).toBe('unknown')
  })
  it('labels alone (even a halal label) cannot make a product ok', async () => {
    const o = await lookupProduct('3017624010701', { fetchFn: stubFetch({ '3017624010701': { status: 1, product: { ...base, labels: 'en:halal' } } }) })
    expect(o.v).toBe('unknown')
  })
  it('a crowd-edited halal label does not clear gelatin (WP-HS4 policy B)', async () => {
    const p = { product_name: 'Gummies', lang: 'en', ingredients_text_en: 'Sugar, glucose syrup, gelatin', labels: 'en:halal' }
    const o = await lookupProduct('3017624010701', { fetchFn: stubFetch({ '3017624010701': { status: 1, product: p } }) })
    expect(o.v).toBe('warn'); expect(o.cert).toBe(true)
  })
  it('pepperoni in an English record is meat of unknown source, not ok (WP-HS5)', async () => {
    const p = { product_name: 'Pizza', lang: 'en', ingredients_text_en: 'Flour, tomato, cheese, pepperoni' }
    const o = await lookupProduct('3017624010701', { fetchFn: stubFetch({ '3017624010701': { status: 1, product: p } }) })
    expect(o.v).toBe('warn')
  })
  it('clean ingredients in an untrusted language only -> unknown, not ok', async () => {
    const p = { product_name: 'Biscuits', lang: 'fr', ingredients_text: 'Sucre, huile de tournesol, farine' }
    const o = await lookupProduct('3017624010701', { fetchFn: stubFetch({ '3017624010701': { status: 1, product: p } }) })
    expect(o.v).toBe('unknown'); expect(o.trusted).toBe(false)
  })
  it('a flagged ingredient is still flagged when the text is untrusted', async () => {
    const p = { product_name: 'Bonbons', lang: 'fr', ingredients_text: 'Sucre, gélatine' }
    const o = await lookupProduct('3017624010701', { fetchFn: stubFetch({ '3017624010701': { status: 1, product: p } }) })
    expect(o.v).toBe('warn')
  })
  it('non-string product fields are ignored instead of crashing', async () => {
    const p = { product_name: 42, brands: null, ingredients_text_en: ['x'], lang: 7 }
    const o = await lookupProduct('3017624010701', { fetchFn: stubFetch({ '3017624010701': { status: 1, product: p } }) })
    expect(o.kind).toBe('product'); expect(o.v).toBe('unknown'); expect(o.name).toBe('Product')
  })
})

describe('product-name evidence (negative-only, WP-HS2)', () => {
  it('Hormel Bacon shape: haram name + missing ingredients -> unknown, never ok (simulated fixture)', async () => {
    const p = { product_name: 'Bacon', brands: 'Hormel', lang: 'en' } // no ingredient fields, as in the historical report
    const o = await lookupProduct('3017624010701', { fetchFn: stubFetch({ '3017624010701': { status: 1, product: p } }) })
    expect(o.v).toBe('unknown'); expect(o.nameVerdict).toBe('bad'); expect(o.hasIngredients).toBe(false)
  })
  it('conflicting evidence: haram name + clean ingredients -> unknown with the conflict reported (simulated fixture)', async () => {
    const p = { product_name: 'Bacon', brands: 'Hormel', lang: 'en', ingredients_text_en: 'Sugar, salt, spices' }
    const o = await lookupProduct('3017624010701', { fetchFn: stubFetch({ '3017624010701': { status: 1, product: p } }) })
    expect(o.v).toBe('unknown'); expect(o.conflict).toBe(true); expect(o.nameVerdict).toBe('bad')
  })
  it('the name never creates a verdict on its own: haram name + haram ingredients stays bad from the ingredients', async () => {
    const p = { product_name: 'Bacon', brands: 'Hormel', lang: 'en', ingredients_text_en: 'Pork, salt, sugar' }
    const o = await lookupProduct('3017624010701', { fetchFn: stubFetch({ '3017624010701': { status: 1, product: p } }) })
    expect(o.v).toBe('bad'); expect(o.conflict).toBe(false)
  })
  it('an ordinary name does not disturb a clean ingredient verdict', async () => {
    const o = await lookupProduct('3017624010701', { fetchFn: stubFetch({ '3017624010701': RECORDED_NUTELLA }) })
    expect(o.v).toBe('ok'); expect(o.conflict).toBe(false)
  })
})

describe('Armour Lard (recorded live OFF data, 2026-11-28)', () => {
  it('the recorded Armour lard product classifies as bad from its ingredient text', async () => {
    const o = await lookupProduct('0050100503505', { fetchFn: stubFetch({ '0050100503505': RECORDED_ARMOUR_LARD }) })
    expect(o.kind).toBe('product'); expect(o.name).toBe('Lard · Armour'); expect(o.v).toBe('bad')
  })
  it('when OFF has no record for the code the outcome is not-found (database coverage), not a classification', async () => {
    const o = await lookupProduct('0050100503505', { fetchFn: stubFetch({ '0050100503505': NOT_FOUND }) })
    expect(o.kind).toBe('not-found')
  })
})

describe('WP-HS3 G1: ingredient-field selection', () => {
  const RECORDED_PRINCE = { // code 7622210449283, recorded live 2026-11-28; English field vandalized in OFF itself
    status: 1, code: '7622210449283',
    product: {
      product_name: 'Prince', brands: 'LU, Prince', lang: 'fr', labels: 'en:Charte LU Harmony, Triman',
      ingredients_text_en: '实验-Ingredients-EN',
      ingredients_text: 'Céréale 50 % (Farine de blé 34,8 %, farine de blé complet 15,2 %), sucre, huiles végétales (palme, colza), cacao maigre en poudre 4,5 %, sirop de glucose, amidon de blé, poudres à lever (carbonates d\u2019ammonium, carbonates de sodium), émulsifiant (lécithines de soja), sel, lait écrémé en poudre, perméat de lactosérum (de lait), arômes. Peut contenir œuf.',
    },
  }
  it('Prince: the corrupted English field is ignored and the usable French text is selected, untrusted', async () => {
    const f = stubFetch({ '7622210449283': RECORDED_PRINCE })
    const o = await lookupProduct('7622210449283', { fetchFn: f })
    expect(o.kind).toBe('product')
    expect(o.ingredientsSource).toBe('ingredients_text')
    expect(o.ingredientsText).toBe(RECORDED_PRINCE.product.ingredients_text)
    expect(o.trusted).toBe(false)
    expect(o.hasIngredients).toBe(true)
    expect(o.v).toBe('unknown')
    expect(o.found.map((x) => x.id)).not.toContain('alcohol')
  })
  it('Nutella: a usable English field is still preferred and stays ok', async () => {
    const f = stubFetch({ '3017624010701': RECORDED_NUTELLA })
    const o = await lookupProduct('3017624010701', { fetchFn: f })
    expect(o.v).toBe('ok')
    expect(o.ingredientsSource).toBe('ingredients_text_en')
    expect(o.ingredientsText).toBe(RECORDED_NUTELLA.product.ingredients_text_en)
    expect(o.trusted).toBe(true)
  })
  it('Armour Lard stays bad under both barcode forms', async () => {
    for (const code of ['0050100503505', '050100503505']) {
      const f = stubFetch({ '0050100503505': RECORDED_ARMOUR_LARD })
      const o = await lookupProduct(code, { fetchFn: f })
      expect(o.kind, code).toBe('product')
      expect(o.v, code).toBe('bad')
    }
  })
  it('gélatine regression: a corrupted English field cannot hide a flagged fallback text', async () => {
    const f = stubFetch({ '3017624010701': { status: 1, code: '3017624010701', product: { product_name: 'Bonbon', lang: 'fr', labels: '', ingredients_text_en: 'zzzz qqqq xxxx', ingredients_text: 'Gélatine de porc, sucre, eau' } } })
    const o = await lookupProduct('3017624010701', { fetchFn: f })
    expect(o.ingredientsSource).toBe('ingredients_text')
    expect(o.found.length).toBeGreaterThan(0)
    expect(o.v).not.toBe('ok')
    expect(o.v).not.toBe('unknown')
  })
  it('gelatin isolated: a corrupted English field cannot hide a gelatin-only fallback', async () => {
    const f = stubFetch({ '3017624010701': { status: 1, code: '3017624010701', product: { product_name: 'Bonbon', lang: 'fr', labels: '', ingredients_text_en: 'zzzz qqqq xxxx', ingredients_text: 'Gélatine, sucre, eau' } } })
    const o = await lookupProduct('3017624010701', { fetchFn: f })
    expect(o.ingredientsSource).toBe('ingredients_text')
    expect(o.ingredientsText).toBe('Gélatine, sucre, eau')
    expect(o.trusted).toBe(false)
    expect(o.found.map((x) => x.id)).toContain('gelatin')
    expect(o.found.map((x) => x.id)).not.toContain('pork')
    expect(o.v).toBe('warn')
  })
  it('two unusable fields: selection order is kept for flags, but trust is gone and ok is impossible', async () => {
    const junkEn = 'qwerty asdfgh zxcvbn poiuyt lkjhgf mmmmm nnnnn'
    const f = stubFetch({ '3017624010701': { status: 1, code: '3017624010701', product: { product_name: 'Mystery', lang: 'de', labels: '', ingredients_text_en: junkEn, ingredients_text: 'zzzz xxxx yyyy wwww' } } })
    const o = await lookupProduct('3017624010701', { fetchFn: f })
    expect(o.ingredientsSource).toBe('ingredients_text_en')
    expect(o.ingredientsText).toBe(junkEn)
    expect(o.hasIngredients).toBe(true)
    expect(o.trusted).toBe(false)
    expect(o.v).not.toBe('ok')
  })
  it('an unusable text containing vodka is never trusted, but the bad flag still surfaces', async () => {
    const f = stubFetch({ '3017624010701': { status: 1, code: '3017624010701', product: { product_name: 'Drink', lang: 'en', labels: '', ingredients_text_en: 'xxxx vodka yyyy zzzz', ingredients_text: '' } } })
    const o = await lookupProduct('3017624010701', { fetchFn: f })
    expect(o.trusted).toBe(false)
    expect(o.v).toBe('bad')
    expect(o.found.map((x) => x.id)).toContain('alcohol')
  })
  it('a comma-structured text without vocabulary cannot produce ok', async () => {
    const f = stubFetch({ '3017624010701': { status: 1, code: '3017624010701', product: { product_name: 'Plain', lang: 'en', labels: '', ingredients_text_en: 'abc, def, ghi', ingredients_text: '' } } })
    const o = await lookupProduct('3017624010701', { fetchFn: f })
    expect(o.v).toBe('unknown')
  })
  it('an unusable generic field with lang en is no longer trusted', async () => {
    const f = stubFetch({ '3017624010701': { status: 1, code: '3017624010701', product: { product_name: 'Plain', lang: 'en', labels: '', ingredients_text_en: '', ingredients_text: 'zzzz xxxx yyyy wwww' } } })
    const o = await lookupProduct('3017624010701', { fetchFn: f })
    expect(o.ingredientsSource).toBe('ingredients_text')
    expect(o.trusted).toBe(false)
    expect(o.v).not.toBe('ok')
  })
  it('a usable generic field with lang en keeps its trust (the tightening is about usability, not source)', async () => {
    const f = stubFetch({ '3017624010701': { status: 1, code: '3017624010701', product: { product_name: 'Plain', lang: 'en', labels: '', ingredients_text_en: '', ingredients_text: 'Sugar, water, salt' } } })
    const o = await lookupProduct('3017624010701', { fetchFn: f })
    expect(o.trusted).toBe(true)
    expect(o.v).toBe('ok')
  })
  it('no ingredient field at all keeps the current safe behaviour', async () => {
    const f = stubFetch({ '3017624010701': { status: 1, code: '3017624010701', product: { product_name: 'Plain', lang: 'en', labels: '' } } })
    const o = await lookupProduct('3017624010701', { fetchFn: f })
    expect(o.hasIngredients).toBe(false)
    expect(o.ingredientsText).toBe('')
    expect(o.ingredientsSource).toBeNull()
    expect(o.v).toBe('unknown')
  })
})

describe('WP-HS3 G2: whole-lookup 15s deadline with real abort', () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  // a fetch that hangs forever unless its signal aborts it — like a stalled network
  const hangingFetch = (capture) => (url, { signal } = {}) => new Promise((_, reject) => {
    capture.calls.push(url)
    capture.signal = signal
    if (signal) signal.addEventListener('abort', () => reject(new Error('AbortError')))
  })
  it('the deadline really aborts the in-flight request and maps to network-error', async () => {
    const capture = { calls: [] }
    const o = await lookupProduct('3017624010701', { fetchFn: hangingFetch(capture), timeoutMs: 30 })
    expect(o.kind).toBe('network-error')
    expect(capture.signal.aborted).toBe(true)
  })
  it('a lookup that succeeds before the deadline is normal, with no ghost abort afterwards', async () => {
    let seenSignal
    const slow = async (url, { signal } = {}) => { seenSignal = signal; await sleep(15); return { json: async () => RECORDED_NUTELLA } }
    const o = await lookupProduct('3017624010701', { fetchFn: slow, timeoutMs: 60 })
    expect(o.kind).toBe('product')
    expect(o.v).toBe('ok')
    await sleep(90) // well past the deadline: the cleared timer must never fire
    expect(seenSignal.aborted).toBe(false)
  })
  it('a hung first UPC-A form ends the whole lookup: one call, no alternative form attempted', async () => {
    const capture = { calls: [] }
    const o = await lookupProduct('036000291452', { fetchFn: hangingFetch(capture), timeoutMs: 30 })
    expect(o.kind).toBe('network-error')
    expect(capture.calls.length).toBe(1)
    expect(capture.calls[0]).toBe(productUrl('0036000291452'))
  })
  it('an abort during res.json() is a network-error, not a malformed response', async () => {
    let seenSignal
    const f = async (url, { signal } = {}) => {
      seenSignal = signal
      return { json: () => new Promise((_, reject) => { if (signal) signal.addEventListener('abort', () => reject(new Error('AbortError'))) }) }
    }
    const o = await lookupProduct('3017624010701', { fetchFn: f, timeoutMs: 30 })
    expect(o.kind).toBe('network-error')
    expect(seenSignal.aborted).toBe(true)
  })
  it('two independent lookups share neither signal nor timer', async () => {
    const capA = { calls: [] }
    const a = await lookupProduct('3017624010701', { fetchFn: hangingFetch(capA), timeoutMs: 30 })
    expect(a.kind).toBe('network-error')
    let sigB
    const b = await lookupProduct('3017624010701', { fetchFn: async (url, { signal } = {}) => { sigB = signal; return { json: async () => RECORDED_NUTELLA } }, timeoutMs: 1000 })
    expect(b.kind).toBe('product')
    expect(sigB).not.toBe(capA.signal)
    expect(sigB.aborted).toBe(false)
  })
  it('an invalid timeoutMs falls back to the 15s default instead of aborting immediately', async () => {
    for (const bad of [0, -5, NaN, Infinity, 'fast', null]) {
      const o = await lookupProduct('3017624010701', { fetchFn: stubFetch({ '3017624010701': RECORDED_NUTELLA }), timeoutMs: bad })
      expect(o.kind, String(bad)).toBe('product')
      expect(o.v, String(bad)).toBe('ok')
    }
  })
  it('without AbortController the lookup fails safe as network-error and never fetches', async () => {
    const RealAC = globalThis.AbortController
    globalThis.AbortController = undefined
    try {
      const f = stubFetch({ '3017624010701': RECORDED_NUTELLA })
      const o = await lookupProduct('3017624010701', { fetchFn: f })
      expect(o.kind).toBe('network-error')
      expect(f.calls.length).toBe(0)
    } finally {
      globalThis.AbortController = RealAC
    }
  })
  it('a non-cooperative fetch that ignores the signal and resolves late still gets network-error, never a verdict', async () => {
    let seenSignal
    const stubborn = async (url, { signal } = {}) => {
      seenSignal = signal
      await sleep(80) // deliberately ignores the signal; resolves after the 30ms deadline with a valid product
      return { json: async () => RECORDED_NUTELLA }
    }
    const o = await lookupProduct('3017624010701', { fetchFn: stubborn, timeoutMs: 30 })
    expect(seenSignal.aborted).toBe(true) // the deadline fired and the abort was signalled
    expect(o.kind).toBe('network-error') // the late success cannot override the timeout
    expect(o.v).toBeUndefined()
  })
})

describe('WP-HS3 G5: HTTP errors are distinct from network/malformed outcomes', () => {
  const htmlError = (status) => {
    let jsonCalls = 0
    return { status, json: async () => { jsonCalls++; throw new Error('Unexpected token < in JSON') }, jsonCalls: () => jsonCalls }
  }
  const withStatus = (status, data) => ({ status, json: async () => data })

  it('429 with an HTML body returns http-error with the status, and the body is never parsed', async () => {
    const res = htmlError(429)
    const o = await lookupProduct('3017624010701', { fetchFn: async () => res })
    expect(o).toEqual({ kind: 'http-error', code: '3017624010701', status: 429 })
    expect(res.jsonCalls()).toBe(0)
  })
  it('500 with an HTML body returns http-error with the status, and the body is never parsed', async () => {
    const res = htmlError(500)
    const o = await lookupProduct('3017624010701', { fetchFn: async () => res })
    expect(o).toEqual({ kind: 'http-error', code: '3017624010701', status: 500 })
    expect(res.jsonCalls()).toBe(0)
  })
  it('an HTTP error on the first UPC-A form stops the lookup: exactly one fetch, no alternate form', async () => {
    let calls = 0
    const o = await lookupProduct('036000291452', { fetchFn: async () => { calls++; return htmlError(503) } })
    expect(o.kind).toBe('http-error')
    expect(o.status).toBe(503)
    expect(calls).toBe(1)
  })
  it('an explicit 200 with OFF status 0 keeps the current behaviour: next form tried, then not-found', async () => {
    const seen = []
    const o = await lookupProduct('036000291452', { fetchFn: async (url) => { seen.push(url); return withStatus(200, NOT_FOUND) } })
    expect(o.kind).toBe('not-found')
    expect(o.triedCodes).toEqual(['0036000291452', '036000291452'])
    expect(seen.length).toBe(2)
  })
  it('an explicit 200 with OFF status 1 keeps the product behaviour', async () => {
    const o = await lookupProduct('3017624010701', { fetchFn: async () => withStatus(200, RECORDED_NUTELLA) })
    expect(o.kind).toBe('product')
    expect(o.v).toBe('ok')
  })
  it('a response without a numeric status keeps the current behaviour', async () => {
    const f = stubFetch({ '3017624010701': RECORDED_NUTELLA })
    const o = await lookupProduct('3017624010701', { fetchFn: f })
    expect(o.kind).toBe('product')
    expect(o.v).toBe('ok')
  })
})

describe('AUD-01: on the Barcode path a source word of another ingredient no longer clears a flag', () => {
  // an OFF-shaped offline record (HTTP 200, OFF status 1, every requested field) carrying an audit input verbatim
  const record = (product) => async () => ({
    status: 200,
    json: async () => ({ status: 1, code: '3017624010701', product: { product_name: 'Test Product', brands: 'Test Brand', labels: '', ...product } }),
  })
  it('English records with the audit inputs A01-2 and A01-4 are trusted and warn, never ok', async () => {
    for (const t of ['Sugar, gelatine and vegetable oil, water', 'Sugar, gelatin (fish and bovine), water']) {
      const o = await lookupProduct('3017624010701', { fetchFn: record({ lang: 'en', ingredients_text: t, ingredients_text_en: t }) })
      expect(o.kind, t).toBe('product'); expect(o.trusted, t).toBe(true)
      expect(o.v, t).toBe('warn'); expect(o.found.map((f) => f.id), t).toEqual(['gelatin'])
    }
  })
  it('an Arabic record with the audit input A01-7 is trusted and warns, never ok', async () => {
    const t = 'سكر، زيت نباتي وجيلاتين'
    const o = await lookupProduct('3017624010701', { fetchFn: record({ lang: 'ar', ingredients_text: t, ingredients_text_en: '' }) })
    expect(o.kind).toBe('product'); expect(o.trusted).toBe(true)
    expect(o.v).toBe('warn'); expect(o.found.map((f) => f.id)).toEqual(['gelatin'])
  })
  it('a source that qualifies the ingredient itself still lets an English record be ok', async () => {
    const t = 'Sugar, gelatine (fish)'
    const o = await lookupProduct('3017624010701', { fetchFn: record({ lang: 'en', ingredients_text: t, ingredients_text_en: t }) })
    expect(o.kind).toBe('product'); expect(o.trusted).toBe(true); expect(o.v).toBe('ok')
  })
  it.each(['Sugar, venison fish gelatin', 'Sugar, gelatin from fish venison'])('follow-up (strict Q1): an English record with an unrecognised word in the source phrase is trusted and warns, never ok: %s', async (t) => {
    const o = await lookupProduct('3017624010701', { fetchFn: record({ lang: 'en', ingredients_text: t, ingredients_text_en: t }) })
    expect(o.kind).toBe('product'); expect(o.trusted).toBe(true)
    expect(o.v).toBe('warn'); expect(o.found.map((f) => f.id)).toEqual(['gelatin'])
  })
})

describe('AUD-01 follow-up 2: Barcode-path regressions for F-1 and F-2', () => {
  // a deterministic offline OFF record (HTTP 200, OFF status 1, every requested field); every fetch call is recorded
  async function lookup(t) {
    const calls = []
    const product = { product_name: 'Test Product', brands: 'Test Brand', labels: '', lang: 'en', ingredients_text: t, ingredients_text_en: t }
    const fetchFn = async (url) => { calls.push(url); return { status: 200, json: async () => ({ status: 1, code: '3017624010701', product }) } }
    return { o: await lookupProduct('3017624010701', { fetchFn }), calls }
  }
  it.each([
    ['F1-01', 'Sugar, skin fish gelatin'],
    ['F2-01', 'Sugar, fish gelatin (venison)'],
  ])('%s through lookupProduct: a trusted English record warns, never ok: %s', async (_id, t) => {
    const { o, calls } = await lookup(t)
    expect(calls).toEqual([productUrl('3017624010701')])
    expect(o.kind).toBe('product'); expect(o.ingredientsSource).toBe('ingredients_text_en'); expect(o.trusted).toBe(true)
    expect(o.conflict).toBe(false); expect(o.v).toBe('warn'); expect(o.found.map((f) => f.id)).toEqual(['gelatin'])
  })
})

describe('AUD-01 M-1: Barcode-path regressions for a conflicting source inside the ingredient mention', () => {
  // only the Open Food Facts HTTP call is replaced (no live calls in tests): a deterministic offline record with HTTP 200,
  // OFF status 1 and every requested field. lookupProduct, field selection, trust, the parser and the engine all run for real
  async function lookup(t) {
    const calls = []
    const product = { product_name: 'Test Product', brands: 'Test Brand', labels: '', lang: 'en', ingredients_text: t, ingredients_text_en: t }
    const fetchFn = async (url) => { calls.push(url); return { status: 200, json: async () => ({ status: 1, code: '3017624010701', product }) } }
    return { o: await lookupProduct('3017624010701', { fetchFn }), calls }
  }
  it.each([
    ['M1-W1', 'Sugar, plant animal enzyme'],
    ['M1-W4', 'Sugar, animal enzymes (microbial)'],
  ])('%s through lookupProduct: a trusted English record warns, never ok: %s', async (_id, t) => {
    const { o, calls } = await lookup(t)
    expect(calls).toEqual([productUrl('3017624010701')])
    expect(o.kind).toBe('product'); expect(o.ingredientsSource).toBe('ingredients_text_en'); expect(o.trusted).toBe(true)
    expect(o.conflict).toBe(false); expect(o.v).toBe('warn'); expect(o.found.map((f) => f.id)).toEqual(['enzymes'])
  })
})

describe('Enzyme coverage: Barcode-path regressions for an enzyme with an explicitly stated animal source', () => {
  // only the Open Food Facts HTTP call is replaced (no live calls in tests): a deterministic offline record with HTTP 200,
  // OFF status 1 and every requested field. lookupProduct, field selection, trust, the parser and the engine all run for real.
  // The Arabic record follows the existing A01-7 pattern: lang 'ar', the text in ingredients_text, no English field.
  async function lookup(t, lang) {
    const calls = []
    const product = { product_name: 'Test Product', brands: 'Test Brand', labels: '', lang, ingredients_text: t, ingredients_text_en: lang === 'en' ? t : '' }
    const fetchFn = async (url) => { calls.push(url); return { status: 200, json: async () => ({ status: 1, code: '3017624010701', product }) } }
    return { o: await lookupProduct('3017624010701', { fetchFn }), calls }
  }
  it.each([
    ['EZ-W1', 'Sugar, enzymes (animal)', 'en', 'ingredients_text_en'],
    ['EZ-W7', 'سكر، انزيم حيواني', 'ar', 'ingredients_text'],
  ])('%s through lookupProduct: a trusted record warns, never ok: %s', async (_id, t, lang, field) => {
    const { o, calls } = await lookup(t, lang)
    expect(calls).toEqual([productUrl('3017624010701')])
    expect(o.kind).toBe('product'); expect(o.ingredientsSource).toBe(field); expect(o.trusted).toBe(true)
    expect(o.conflict).toBe(false); expect(o.v).toBe('warn'); expect(o.found.map((f) => f.id)).toEqual(['enzymes'])
  })
})

describe('M-3: Barcode-path regressions for an E471 mention with a permitted and a non-permitted attached source', () => {
  // only the Open Food Facts HTTP call is replaced (no live calls in tests): a deterministic offline English record with
  // HTTP 200, OFF status 1 and every requested field. lookupProduct, field selection, trust, the parser and the engine
  // all run for real.
  async function lookup(t) {
    const calls = []
    const product = { product_name: 'Test Product', brands: 'Test Brand', labels: '', lang: 'en', ingredients_text: t, ingredients_text_en: t }
    const fetchFn = async (url) => { calls.push(url); return { status: 200, json: async () => ({ status: 1, code: '3017624010701', product }) } }
    return { o: await lookupProduct('3017624010701', { fetchFn }), calls }
  }
  it.each([
    ['M3-W1', 'Sugar, E471 (palm and venison)'],
    ['M3-W2', 'Sugar, E471 from palm oil and venison'],
  ])('%s through lookupProduct: a trusted record warns, never ok: %s', async (_id, t) => {
    const { o, calls } = await lookup(t)
    expect(calls).toEqual([productUrl('3017624010701')])
    expect(o.kind).toBe('product'); expect(o.ingredientsSource).toBe('ingredients_text_en'); expect(o.trusted).toBe(true)
    expect(o.conflict).toBe(false); expect(o.v).toBe('warn'); expect(o.found.map((f) => f.id)).toEqual(['mono'])
  })
  it.each([
    ['M3-K1', 'Sugar, E471 (palm)'],
    ['M3-K2', 'Sugar, E471 from palm oil'],
  ])('%s through lookupProduct: the qualified E471 stays ok: %s', async (_id, t) => {
    const { o } = await lookup(t)
    expect(o.kind).toBe('product'); expect(o.trusted).toBe(true); expect(o.v).toBe('ok'); expect(o.found).toEqual([])
  })
})

describe('M-3 F-5: Barcode-path regressions for a recognised non-source ingredient or E-number joined to an E471 source', () => {
  // only the Open Food Facts HTTP call is replaced (no live calls in tests): a deterministic offline English record with
  // HTTP 200, OFF status 1 and every requested field. lookupProduct, field selection, trust, the parser and the engine
  // all run for real.
  async function lookup(t) {
    const calls = []
    const product = { product_name: 'Test Product', brands: 'Test Brand', labels: '', lang: 'en', ingredients_text: t, ingredients_text_en: t }
    const fetchFn = async (url) => { calls.push(url); return { status: 200, json: async () => ({ status: 1, code: '3017624010701', product }) } }
    return { o: await lookupProduct('3017624010701', { fetchFn }), calls }
  }
  it.each([
    ['F5-O1', 'Sugar, E471 from palm oil and salt'],
    ['F5-O2', 'Sugar, E471 from palm oil and E322'],
  ])('%s through lookupProduct: a trusted record is ok: %s', async (_id, t) => {
    const { o, calls } = await lookup(t)
    expect(calls).toEqual([productUrl('3017624010701')])
    expect(o.kind).toBe('product'); expect(o.ingredientsSource).toBe('ingredients_text_en'); expect(o.trusted).toBe(true)
    expect(o.conflict).toBe(false); expect(o.v).toBe('ok'); expect(o.found).toEqual([])
  })
  it.each([
    ['F5-W2', 'Sugar, E471 from palm oil and venison'],
    ['F5-W4', 'Sugar, E471 from palm oil and bovine'],
  ])('%s through lookupProduct: still warns: %s', async (_id, t) => {
    const { o } = await lookup(t)
    expect(o.kind).toBe('product'); expect(o.trusted).toBe(true); expect(o.conflict).toBe(false)
    expect(o.v).toBe('warn'); expect(o.found.map((f) => f.id)).toEqual(['mono'])
  })
})

describe('M-3 F-5 option B: Barcode-path regressions for an owner-listed exclusion word joined to an E471 source', () => {
  // only the Open Food Facts HTTP call is replaced (no live calls in tests); lookupProduct, trust, parser and engine run for real
  async function lookup(t) {
    const product = { product_name: 'Test Product', brands: 'Test Brand', labels: '', lang: 'en', ingredients_text: t, ingredients_text_en: t }
    return lookupProduct('3017624010701', { fetchFn: async () => ({ status: 200, json: async () => ({ status: 1, code: '3017624010701', product }) }) })
  }
  it.each([
    ['FB-G1-7', 'Sugar, E471 from palm oil and graisse'],
    ['FB-G1-15', 'Sugar, E471 from palm oil and دهون'],
    ['FB-G3-1', 'Sugar, E471 from palm oil and bone'],
  ])('%s through lookupProduct: a trusted record still warns: %s', async (_id, t) => {
    const o = await lookup(t)
    expect(o.kind).toBe('product'); expect(o.trusted).toBe(true); expect(o.conflict).toBe(false)
    expect(o.v).toBe('warn'); expect(o.found.map((f) => f.id)).toEqual(['mono'])
  })
})

describe('F-01 + F-03 correction: Barcode-path regressions for a word after a joined ingredient and a stem-only compound joined to an E471 source', () => {
  // only the Open Food Facts HTTP call is replaced (no live calls in tests): a deterministic offline English record with
  // HTTP 200, OFF status 1 and every requested field. lookupProduct, field selection, trust, the parser and the engine run for real.
  async function lookup(t) {
    const calls = []
    const product = { product_name: 'Test Product', brands: 'Test Brand', labels: '', lang: 'en', ingredients_text: t, ingredients_text_en: t }
    const fetchFn = async (url) => { calls.push(url); return { status: 200, json: async () => ({ status: 1, code: '3017624010701', product }) } }
    return { o: await lookupProduct('3017624010701', { fetchFn }), calls }
  }
  it.each([
    ['F3-W1', 'Sugar, E471 from palm oil and salt venison'],
    ['F1-W4a', 'Sugar, E471 from palm oil and tunafat'],
  ])('%s through lookupProduct: a trusted record warns: %s', async (_id, t) => {
    const { o, calls } = await lookup(t)
    expect(calls).toEqual([productUrl('3017624010701')])
    expect(o.kind).toBe('product'); expect(o.ingredientsSource).toBe('ingredients_text_en'); expect(o.trusted).toBe(true)
    expect(o.conflict).toBe(false); expect(o.v).toBe('warn'); expect(o.found.map((f) => f.id)).toEqual(['mono'])
  })
  it.each([
    ['F13-O6', 'Sugar, E471 from palm oil and skimmed milk'],
  ])('%s through lookupProduct: a trusted record stays ok: %s', async (_id, t) => {
    const { o } = await lookup(t)
    expect(o.kind).toBe('product'); expect(o.trusted).toBe(true); expect(o.conflict).toBe(false)
    expect(o.v).toBe('ok'); expect(o.found).toEqual([])
  })
})

describe('F-A1: Barcode-path regression for two adjacent link words after an E471 source', () => {
  // only the Open Food Facts HTTP call is replaced (no live calls in tests): a deterministic offline English record with
  // HTTP 200, OFF status 1 and every requested field. lookupProduct, field selection, trust, the parser and the engine run for real.
  async function lookup(t) {
    const calls = []
    const product = { product_name: 'Test Product', brands: 'Test Brand', labels: '', lang: 'en', ingredients_text: t, ingredients_text_en: t }
    const fetchFn = async (url) => { calls.push(url); return { status: 200, json: async () => ({ status: 1, code: '3017624010701', product }) } }
    return { o: await lookupProduct('3017624010701', { fetchFn }), calls }
  }
  it.each([
    ['FA1-1', 'Sugar, E471 from palm oil and and salt'],
    ['FA1-8', 'Sugar, E471 (palm و و ملح)'],
  ])('%s through lookupProduct: a trusted record keeps the Option B mono warning: %s', async (_id, t) => {
    const { o, calls } = await lookup(t)
    expect(calls).toEqual([productUrl('3017624010701')])
    expect(o.kind).toBe('product'); expect(o.ingredientsSource).toBe('ingredients_text_en'); expect(o.trusted).toBe(true)
    expect(o.conflict).toBe(false); expect(o.v).toBe('warn'); expect(o.found.map((f) => f.id)).toEqual(['mono'])
  })
})
