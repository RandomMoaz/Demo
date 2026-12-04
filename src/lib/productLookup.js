/* Product lookup path (WP-HS2): GTIN validation -> Open Food Facts -> classification.
   Pure and injectable (fetchFn) so the whole path is unit-testable with fixtures;
   the Scanner screen is only a thin adapter over lookupProduct().

   Safety rules:
   - A code is looked up only when it is a valid GTIN (check digit verified first).
     A malformed code can never produce a product verdict.
   - A found product is not automatically classifiable: with no ingredient text the
     verdict is "unknown", never "ok". Labels alone cannot make a product "ok".
   - The product name is used as negative-only evidence (WP-HS2 owner brief: full
     name-based classification is a separate policy decision, deferred). If the name
     itself classifies as haram (e.g. "Bacon") while the ingredient evidence says
     clean, the verdict is downgraded to "unknown" and the conflict is reported —
     the name can veto a clean verdict, never create or raise one. */
import { validGtin } from './scanCodes.js'
import { analyze } from './data.js'

const FIELDS = 'product_name,brands,ingredients_text,ingredients_text_en,labels,lang'
export const productUrl = (code) => `https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${FIELDS}`

/**
 * Lookup forms for a raw code, in the order they should be tried.
 * Returns null when the code is not a valid GTIN at all.
 * The original scanned value is always preserved in `original`.
 * - UPC-A (12 digits): Open Food Facts stores it under its EAN-13 form (a leading 0 —
 *   the same GTIN, not a different product). Verified live 2026-11-28: querying
 *   036000291452 and 0036000291452 returns the same product, with OFF itself reporting
 *   "code": "0036000291452". The EAN-13 form is tried first, the original second.
 * - GTIN-14: databases use the 13-digit form when the indicator digit is 0
 *   (same convention as scanCodes.js).
 * - EAN-13 / EAN-8: used exactly as scanned.
 */
export function lookupCodesFor(raw) {
  const s = String(raw ?? '').trim()
  if (!validGtin(s)) return null
  if (s.length === 12) return { original: s, codes: [`0${s}`, s] }
  if (s.length === 14) return { original: s, codes: [s[0] === '0' ? s.slice(1) : s] }
  return { original: s, codes: [s] }
}

/* Ingredient-field selection (WP-HS3 G1). Open Food Facts records sometimes carry a
   corrupted or placeholder ingredients_text_en (e.g. Prince 7622210449283, whose English
   field is the vandalized string "实验-Ingredients-EN") that is non-empty and therefore
   used to shadow a perfectly usable ingredients_text — and, worse, its mere presence
   made the outcome "trusted". A field is USABLE when it actually looks like an
   ingredient list: at least 8 characters and at least one list/ingredient signal
   (list punctuation, an E-number, or a common ingredient word in EN/FR/AR). Length or
   word count alone never makes a text usable.
   Selection: usable English first, else usable generic, else — so flags in the text
   still surface — the first non-empty field in the old order. But trust now requires
   usability: an unusable selected text is always analyzed untrusted, so it can never
   produce "ok" (WP-HS1: untrusted text never yields a clean verdict), while bad/warn
   flags inside it still appear. With no ingredient text at all, the previous
   language-based trust is kept (the no-ingredients guard below caps the verdict). */
const INGREDIENT_SIGNALS = /\b(sugar|salt|water|oil|oils|flour|milk|wheat|cocoa|cacao|lecithin|gelatin|gelatine|gélatine|sucre|farine|lait|huile|huiles|sel|eau|blé|céréale)\b/i
const INGREDIENT_SIGNALS_AR = /(سكر|ملح|ماء|زيت|زيوت|دقيق|حليب|قمح|جيلاتين)/
export function usableIngredientText(v) {
  const t = (typeof v === 'string' ? v : '').trim()
  if (t.length < 8) return false
  return /[,;:]/.test(t) || /\bE\s?\d{3,4}\b/i.test(t) || INGREDIENT_SIGNALS.test(t) || INGREDIENT_SIGNALS_AR.test(t)
}

function selectIngredients(p, str) {
  const en = str(p.ingredients_text_en)
  const any = str(p.ingredients_text)
  if (usableIngredientText(en)) return { text: en, source: 'ingredients_text_en', usable: true }
  if (usableIngredientText(any)) return { text: any, source: 'ingredients_text', usable: true }
  if (en.trim()) return { text: en, source: 'ingredients_text_en', usable: false }
  if (any.trim()) return { text: any, source: 'ingredients_text', usable: false }
  return { text: '', source: null, usable: false }
}

function productOutcome(norm, lookupCode, p) {
  const str = (v) => (typeof v === 'string' ? v : '')
  const name = [str(p.product_name), str(p.brands)].filter((v) => v.trim()).join(' · ') || 'Product'
  const sel = selectIngredients(p, str)
  const hasIngredients = Boolean(sel.text.trim())
  // a clean verdict is only trusted when the selected ingredient text is usable and
  // is English or Arabic (WP-HS1 classification itself is untouched)
  const trusted = hasIngredients
    ? sel.usable && (sel.source === 'ingredients_text_en' || ['en', 'ar'].includes(p.lang))
    : ['en', 'ar'].includes(p.lang)
  const base = analyze([sel.text, str(p.labels)].filter(Boolean).join('. '), { trusted })
  const nameVerdict = analyze(name).v
  const conflict = nameVerdict === 'bad' && base.v === 'ok'
  let v = base.v
  if (conflict) v = 'unknown' // conflicting evidence is reported, never silently clean
  if (!hasIngredients && v === 'ok') v = 'unknown' // missing data never silently produces ok
  return {
    kind: 'product', code: norm.original, lookupCode, name,
    v, found: base.found, cert: base.cert,
    nameVerdict, conflict, hasIngredients, trusted,
    ingredientsText: sel.text, ingredientsSource: sel.source,
  }
}

/**
 * Look a product up by barcode.
 * Outcomes: { kind: 'invalid-code' } | { kind: 'network-error' } | { kind: 'malformed' } | { kind: 'http-error', status }
 *         | { kind: 'not-found', triedCodes } | { kind: 'product', ... }
 * 'not-found' (the database has no such code) is deliberately a different outcome
 * from a product whose classification is 'unknown' (found, but not enough data).
 */
export async function lookupProduct(raw, { fetchFn, timeoutMs } = {}) {
  const norm = lookupCodesFor(raw)
  if (!norm) return { kind: 'invalid-code', code: String(raw ?? '').trim() }
  // WP-HS3 G2: one deadline for the WHOLE lookup, across every barcode form.
  // An invalid or non-positive timeoutMs falls back to the 15s default; without
  // AbortController there is no way to enforce a deadline, so the lookup fails
  // safe as a network-error instead of running unbounded.
  const ms = typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 15000
  if (typeof AbortController !== 'function') return { kind: 'network-error', code: norm.original }
  const doFetch = fetchFn || ((url, opts) => fetch(url, opts))
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  try {
    for (const code of norm.codes) {
      if (controller.signal.aborted) return { kind: 'network-error', code: norm.original } // never start another form after the deadline
      let res
      try { res = await doFetch(productUrl(code), { signal: controller.signal }) } catch { return { kind: 'network-error', code: norm.original } }
      if (typeof res.status === 'number' && (res.status < 200 || res.status >= 300)) return { kind: 'http-error', code: norm.original, status: res.status } // WP-HS3 G5: an HTTP-level failure is not a verdict, is never parsed, and never falls through to another form
      let d
      try { d = await res.json() } catch { return { kind: controller.signal.aborted ? 'network-error' : 'malformed', code: norm.original } }
      if (controller.signal.aborted) return { kind: 'network-error', code: norm.original } // a late response after the deadline is not a verdict
      if (d && d.status === 1 && d.product && typeof d.product === 'object') return productOutcome(norm, code, d.product)
      if (d && d.status === 0) continue // not under this form; try the next one
      return { kind: 'malformed', code: norm.original }
    }
    return { kind: 'not-found', code: norm.original, triedCodes: norm.codes }
  } finally {
    clearTimeout(timer)
  }
}
