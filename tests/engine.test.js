import { describe, it, expect } from 'vitest'
import { analyze } from '../src/lib/data.js'
import * as vocabulary from '../src/lib/ingredients/vocabulary.js'

describe('analyze: result shape and per-ingredient behaviour', () => {
  it('keeps the fields the screen relies on', () => {
    const r = analyze('sugar, gelatin')
    expect(r.v).toBe('warn'); expect(Array.isArray(r.found)).toBe(true)
    for (const f of r.found) { expect(f.n.en && f.n.ar && f.w.en && f.w.ar).toBeTruthy(); expect(['haram', 'doubtful']).toContain(f.s) }
    expect(r.items.length).toBe(2); expect(typeof r.credible).toBe('boolean')
  })
  it('records which text each flagged rule matched', () => {
    expect(analyze('sugar, beef gelatin (bovine), salt').found.find((f) => f.id === 'gelatin').evidence).toEqual(['beef gelatin (bovine)'])
  })
  it('judges each item on its own: a source named on one item does not clean another', () => {
    expect(analyze('vegetable oil, gelatin').v).toBe('warn')
    expect(analyze('microbial rennet, animal enzymes').v).toBe('warn')
    expect(analyze('fish gelatin, pork gelatin').v).toBe('bad')
  })
  it('"pork-free" only clears pork, nothing else on the item', () => {
    expect(analyze('pork-free gelatin').v).toBe('warn')
    expect(analyze('pork-free ham').v).toBe('ok') // nothing left to flag once the claim is accepted
  })
  it('a statement can never hide an ingredient that is listed', () => {
    expect(analyze('Contains no pork. Ingredients: sugar, pork fat').v).toBe('bad')
    expect(analyze('alcohol free: sugar, wine').v).toBe('bad')
  })
  it('a halal claim on one item does not cover another dependent item', () => {
    expect(analyze('halal beef, gelatin').v).toBe('warn')
    expect(analyze('beef gelatin (halal), gelatin').v).toBe('warn')
  })
  it('policy B (WP-HS4): a halal claim is reported but never clears a source-dependent ingredient', () => {
    for (const [t, rule] of [
      ['Halal certified. Gelatin, sugar', 'gelatin'], ['Sugar, beef gelatin (halal certified)', 'gelatin'],
      ['Sugar, gelatin. Labels: Halal', 'gelatin'], ['Halal chicken, salt', 'meat'],
    ]) {
      const r = analyze(t)
      expect(r.v, t).toBe('warn'); expect(r.cert, t).toBe(true); expect(r.found.map((f) => f.id), t).toContain(rule)
    }
    expect(analyze('Microbial rennet, milk (halal)').v).toBe('ok') // a stated safe source still clears the rule
    expect(analyze('Halal. Pork, sugar').v).toBe('bad') // and a claim never lowers a haram verdict
  })
  it('negative or hedged halal wording is not reported as a halal claim (WP-HS4)', () => {
    for (const p of [
      'Not certified halal', 'Non-certified halal', 'Not halal certified', 'Halal status unknown', 'Halal certification pending',
      'Halal certification: pending', 'Halal not confirmed', 'Ask about halal', 'Halal?', 'Not suitable for halal diets',
      'Non certifié halal', 'Pas halal', 'Nicht halal', 'Kein Halal', 'No es halal', 'Sin certificación halal', 'غير معتمد حلال', 'ليس حلال',
    ]) {
      const r = analyze(`${p}. Gelatin, sugar`)
      expect(r.cert, p).toBe(false); expect(r.v, p).toBe('warn')
    }
  })
  it('a real halal claim is still reported, even next to a hedge about something else (WP-HS4)', () => {
    for (const t of ['Halal certified. Gelatin, sugar', 'Certified halal. Sugar', '100% halal. Sugar', 'حلال. سكر', 'Halal certified. Gluten status unknown. Sugar']) {
      expect(analyze(t).cert, t).toBe(true)
    }
  })
  it('colon heads are checked but never create false matches or change other results (WP-HS4)', () => {
    const ids = (t) => analyze(t).found.map((f) => f.id)
    expect(analyze('Pork-free sausage: beef, salt').v).toBe('warn'); expect(ids('Pork-free sausage: beef, salt')).not.toContain('pork')
    expect(ids('Contains no pork or alcohol: sugar, salt')).toEqual([])
    expect(analyze('Halal beef burger: beef, salt').v).toBe('warn'); expect(analyze('Halal beef burger: beef, salt').cert).toBe(true)
    expect(analyze('Gelatn dessert: sugar, water').v).toBe('warn') // the misread guard sees the head too
    expect(analyze('Nutrition facts: energy 520 kJ, fat 4 g').v).toBe('unknown')
    expect(analyze('Best before: 12.2027. Sugar, salt').v).toBe('ok')
    expect(analyze('Pork sausage: water, salt').found.find((f) => f.id === 'pork').evidence).toEqual(['pork sausage'])
    expect(analyze('Pork sausage: water, salt').items.map((i) => i.text)).toEqual(['water', 'salt']) // returned items unchanged
  })
  it('traces: haram traces are doubtful, doubtful traces are ignored', () => {
    expect(analyze('sugar, salt. May contain traces of pork').v).toBe('warn')
    expect(analyze('sugar, salt. May contain traces of gelatin').v).toBe('ok')
  })
  it('a precautionary "may contain" statement is a trace, not an ingredient, with or without a colon (WP-HS4)', () => {
    const pork = (t) => analyze(t).found.find((f) => f.id === 'pork')
    for (const t of ['May contain: traces of pork', 'May contain: pork', 'May contain traces of: pork', 'Sugar, salt. May contain: pork, milk',
      'Traces: pork', 'Traces of: pork', 'Peut contenir: porc', 'قد يحتوي على: خنزير', 'May contain traces of pork', 'Sugar, may contain pork, soy']) {
      expect(analyze(t).v, t).toBe('warn'); expect(pork(t).s, t).toBe('doubtful')
    }
  })
  it('pork listed as an ingredient stays haram next to a precautionary statement (WP-HS4)', () => {
    for (const t of ['Pork, salt. May contain: milk', 'Ingredients: sugar, pork. May contain traces of milk', 'Sugar, pork', 'May contain: milk. Pork, salt', 'Contains: pork, salt']) {
      expect(analyze(t).v, t).toBe('bad')
    }
  })
  it('a precautionary line stops at an ingredients heading on the next line (WP-HS4 review finding 1)', () => {
    for (const t of ['May contain: nuts\nIngredients: pork, salt', 'Traces: nuts\nIngredients: sugar, pork', 'May contain: nuts, ingredients: pork, salt', 'May contain: nuts\nZutaten: Zucker, Schweinefett']) {
      expect(analyze(t).v, t).toBe('bad'); expect(analyze(t).found.find((f) => f.id === 'pork').s, t).toBe('haram')
    }
    expect(analyze('May contain: nuts\nIngredients: sugar, salt').v).toBe('ok')
    expect(analyze('May contain: pork\nIngredients: sugar, salt').v).toBe('warn') // the trace itself is still a trace
  })
  it('French, German and Spanish pork words are haram, in any case or accent form (WP-HS4)', () => {
    for (const t of ['Jambon, sel, dextrose', 'Farine, saindoux, sel', 'Lardons fumés, sel', 'Schinken, Salz, Dextrose', 'Schinkenwürfel, Käse',
      'Jamón, sal', 'JAMÓN, SAL', 'Jamón, sal', 'Tocino, sal, pimentón', 'Panceta, sal']) {
      expect(analyze(t).v, t).toBe('bad'); expect(analyze(t).found.map((f) => f.id), t).toContain('pork')
    }
    expect(analyze('Sans jambon. Farine, sel').found.map((f) => f.id)).not.toContain('pork') // a free-from statement still works
    expect(analyze('Butterschmalz, Mehl').v).toBe('ok')
  })
  it('"speck": only clear German pork contexts are flagged, never ordinary English uses (WP-HS4)', () => {
    for (const t of ['Geräucherter Speck, Salz', 'Durchwachsener Speck, Zwiebeln', 'Bauchspeck, Salz', 'Frühstücksspeck, Salz', 'Speckwürfel, Zwiebeln', 'Speckstreifen, Salz']) {
      expect(analyze(t).v, t).toBe('bad')
    }
    for (const t of ['Sugar, cream, vanilla speck', 'Vanilla speck, sugar', 'A speck of pepper, salt', 'Salt, a speck of nutmeg', 'Vanilla bean specks, sugar', 'Speckled eggs: eggs, salt']) {
      expect(analyze(t).v, t).toBe('ok'); expect(analyze(t).found.map((f) => f.id), t).not.toContain('pork')
    }
    expect(analyze('Speck, Salz').found.map((f) => f.id)).not.toContain('pork') // bare "Speck" is ambiguous: left unclassified (known gap)
  })
  it('"tocino de cielo" is an egg dessert, not pork; poultry "jambon"/"jamón" is meat, not pork (WP-HS4)', () => {
    for (const t of ['Tocino de cielo: huevo, azúcar', 'Huevo, azúcar, tocino de cielo']) {
      expect(analyze(t).v, t).toBe('ok'); expect(analyze(t).found.map((f) => f.id), t).not.toContain('pork')
    }
    for (const t of ['Jambon de dinde, sel', 'Jamón de pavo, sal', 'Lardons de volaille, sel', 'Jambon de canard, sel', 'Jamón de pato, sal']) {
      expect(analyze(t).found.map((f) => f.id), t).toEqual(['meat']); expect(analyze(t).v, t).toBe('warn')
    }
    expect(analyze('Tocino, huevo, azúcar').v).toBe('bad') // plain tocino is still pork
    for (const t of ['Puten-Schinken, Salz', 'Truthahn-Schinken, Salz', 'Geflügel-Schinken, Salz']) { // review finding 4: as before WP-HS4, not pork
      expect(analyze(t).found.map((f) => f.id), t).not.toContain('pork')
    }
    expect(analyze('Schinken, Salz').v).toBe('bad')
  })
  it('"sugar alcohol" is a sweetener, not alcohol; real alcohol next to it is still haram (WP-HS4)', () => {
    for (const t of ['Sweetener (sugar alcohol), cocoa butter', 'Sugar alcohol (erythritol), water', 'Sugar-alcohol, cocoa', 'Sugar alcohols (maltitol), milk']) {
      expect(analyze(t).v, t).toBe('ok'); expect(analyze(t).found.map((f) => f.id), t).not.toContain('alcohol')
    }
    for (const t of ['Sugar, alcohol', 'Sugar alcohol, rum', 'Sugar alcohol (maltitol), ethyl alcohol']) expect(analyze(t).v, t).toBe('bad')
  })
  it('pepperoni and salami are meat of unknown source: warn (WP-HS5 T1)', () => {
    for (const t of ['Pepperoni, cheese', 'Salami, salt', 'Salami Milano, salt', 'Salamini, Salz', 'Salamino, sale', 'PEPPERONI, MOZZARELLA',
      'Pepperoni pizza: flour, tomato, cheese, pepperoni', 'Puten-Salami, Salz', 'Rinder-Salami, Salz', 'Salame, sale']) {
      expect(analyze(t).v, t).toBe('warn'); expect(analyze(t).found.map((f) => f.id), t).toContain('meat')
    }
  })
  it('a vegan or plant-based qualifier does not exempt pepperoni or salami (WP-HS5 T2, no E1)', () => {
    for (const t of ['Vegan pepperoni, cheese', 'Vegane Salami, Salz', 'Vegetarian salami: soy protein, spices', 'Plant-based pepperoni, cheese', 'Veggie pepperoni, cheese']) {
      expect(analyze(t).v, t).toBe('warn')
    }
  })
  it('pepperoni or salami with pork explicitly stated stays haram (WP-HS5 T3)', () => {
    for (const t of ['Pork pepperoni, cheese', 'Salami (Schweinefleisch, Salz)', 'Pepperoni (pork and beef), cheese', 'Plant-based pepperoni, pork',
      'Vegan pepperoni (contains pork), cheese', 'Hackfleisch (Schwein, Rind), Salz']) {
      expect(analyze(t).v, t).toBe('bad'); expect(analyze(t).found.map((f) => f.id), t).toContain('pork')
    }
  })
  it('beef pepperoni and turkey salami keep their existing meat result (WP-HS5 T4)', () => {
    for (const t of ['Beef pepperoni, cheese', 'Turkey salami, salt']) {
      expect(analyze(t).v, t).toBe('warn'); expect(analyze(t).found.map((f) => f.id), t).toEqual(['meat'])
    }
  })
  it('"ohne Fleisch" does not clear the meat rule (WP-HS5 T5, Option A)', () => {
    expect(analyze('Pepperoni-Geschmack (ohne Fleisch), Salz').v).toBe('warn')
    expect(analyze('Gemüse (ohne Fleisch), Salz').v).toBe('ok')
  })
  it('the plurals "pepperonis" and "salamis" are meat of unknown source: warn (WP-HS5 CP2 fix)', () => {
    for (const t of ['Pepperonis, cheese', 'Salamis, salt']) {
      expect(analyze(t).v, t).toBe('warn'); expect(analyze(t).found.map((f) => f.id), t).toEqual(['meat'])
    }
  })
  it('the inherited English "(no meat)" clearing is unchanged, a documented limitation (WP-HS5 T6, decision A)', () => {
    expect(analyze('Salami flavour (no meat), salt').v).toBe('ok')
  })
  it('the listed German meat terms are meat of unknown source: warn (WP-HS5 T7)', () => {
    for (const w of ['Puten-Schinken', 'Rinder-Schinken', 'Putenschinken', 'Rinderschinken', 'Truthahn-Schinken', 'Hähnchen-Schinken', 'Geflügel-Schinken',
      'Rindfleisch', 'Kalbfleisch', 'Lammfleisch', 'Hühnerfleisch', 'Geflügelfleisch', 'Hackfleisch', 'Putenbrust', 'Hähnchenbrust', 'Rinderbrühe',
      'Fleisch', 'Truthahn', 'Ente']) {
      const t = `${w}, Salz`
      expect(analyze(t).v, t).toBe('warn'); expect(analyze(t).found.map((f) => f.id), t).toEqual(['meat'])
    }
  })
  it('approved spelling variants of the listed German terms: warn (WP-HS5 T8)', () => {
    // 'Hähnchenbrust' is a decomposed umlaut: normalizeText's NFKC step composes it before any rule runs
    for (const t of ['PUTEN-SCHINKEN, SALZ', 'Hähnchenschinken, Salz', 'Geflügelschinken, Salz', 'Haehnchenschinken, Salz', 'Gefluegelschinken, Salz',
      'Gefluegelfleisch, Salz', 'Huehnerfleisch, Salz', 'Rinderbruehe, Salz', 'Haehnchenbrust, Salz', 'Puten Brust, Salz', 'Hack Fleisch, Salz',
      'Rind-Fleisch, Salz', 'Hähnchenbrust, Salz', 'Salz, Fleisch.']) {
      expect(analyze(t).v, t).toBe('warn'); expect(analyze(t).found.map((f) => f.id), t).toEqual(['meat'])
    }
  })
  it('mixed lists: a listed German meat term is still flagged next to look-alikes, claims or headings (WP-HS5 T9)', () => {
    for (const t of ['Rindfleisch, Fruchtfleisch', 'Kokosfleisch, Putenbrust', 'Hühnerei, Hähnchenbrust, Mehl', 'Fleischtomaten, Rindfleisch',
      'Putenbrust: Salz, Gewürze', 'Fruchtfleisch, Salami', 'Salami, Hühnerei', 'Vegan pepperoni, chicken']) {
      const r = analyze(t)
      expect(r.v, t).toBe('warn'); expect(r.found.map((f) => f.id), t).toEqual(['meat']); expect(r.cert, t).toBe(false)
    }
    const claimed = analyze('Halal Rindfleisch, Salz') // policy B: the claim is reported but never clears the meat rule
    expect(claimed.v).toBe('warn'); expect(claimed.found.map((f) => f.id)).toEqual(['meat']); expect(claimed.cert).toBe(true)
  })
  it('look-alikes are not flagged by the pepperoni/salami or German meat terms (WP-HS5 T10)', () => {
    for (const t of ['Fruchtfleisch, Zucker', 'Kokosfleisch, Zucker', 'Fleischtomaten, Salz', 'Fleisch-Tomaten, Salz', 'Hühnerei, Mehl', 'Geflügelgewürz, Salz',
      'Lemon rind, sugar', 'Wild rice, salt', 'Emulgente, sal', 'Peperoncini, vinegar', 'Pepperoncini peppers, water',
      'Salamander-shaped gummies: sugar, pectin', 'Gemüse (ohne Fleisch), Salz', 'Gemüsebrühe (ohne Rindfleisch), Salz']) {
      expect(analyze(t).v, t).toBe('ok'); expect(analyze(t).found, t).toEqual([])
    }
    for (const t of ['Lammsalat, Essig', 'Peperoni, Salz, Essig']) { // too few recognised words to count as a clean list; must stay unflagged
      expect(analyze(t).v, t).toBe('unknown'); expect(analyze(t).found, t).toEqual([])
    }
  })
  it('space-separated Puten Schinken keeps today\'s pork result (WP-HS5 T11a, decision B)', () => {
    const r = analyze('Puten Schinken, Salz')
    expect(r.v).toBe('bad'); expect(r.found.map((f) => f.id)).toEqual(['pork'])
  })
  it('ae/ue hyphenated Schinken stays a known over-flag (WP-HS5 T11b, D1)', () => {
    for (const t of ['Haehnchen-Schinken, Salz', 'Gefluegel-Schinken, Salz']) {
      const r = analyze(t)
      expect(r.v, t).toBe('bad'); expect(r.found.map((f) => f.id).sort(), t).toEqual(['meat', 'pork'])
    }
  })
  it('WP-HS6 rows A-E: listed German meat compounds are meat of unknown source: warn (WP-HS6 T12)', () => {
    for (const w of ['Putenfleisch', 'Hähnchenfleisch', 'Truthahnfleisch', 'Entenfleisch', 'Gänsefleisch', 'Kalbsfleisch', 'Wildfleisch',
      'Hähnchenbrustfilet', 'Putenbrustfilet', 'Hähnchenfilet', 'Putenfilet', 'Rinderfilet', 'Kalbsfilet', 'Lammfilet', 'Entenbrust',
      'Entenkeule', 'Gänsekeule', 'Hähnchenkeule', 'Putenkeule', 'Lammkeule',
      'Rinderhack', 'Rinderhackfleisch', 'Lammhack', 'Putenhack',
      'Fleischbrühe', 'Fleischextrakt', 'Rindfleischbrühe', 'Rindfleischextrakt', 'Hühnerbrühe', 'Hähnchenbrühe', 'Geflügelbrühe', 'Lammfleischbrühe', 'Rinderbrühepulver']) {
      const t = `${w}, Salz`
      expect(analyze(t).v, t).toBe('warn'); expect(analyze(t).found.map((f) => f.id), t).toEqual(['meat'])
    }
  })
  it('WP-HS6 row F: standalone German meat words are meat of unknown source: warn (WP-HS6 T13)', () => {
    for (const w of ['Pute', 'Huhn', 'Hähnchen', 'Gans', 'Kalb', 'Lamm']) {
      const t = `${w}, Salz`
      expect(analyze(t).v, t).toBe('warn'); expect(analyze(t).found.map((f) => f.id), t).toEqual(['meat'])
    }
  })
  it('WP-HS6 spelling variants and joins of rows A-F: warn (WP-HS6 T14)', () => {
    for (const t of ['Puten-Fleisch, Salz', 'Puten Fleisch, Salz', 'Putenfleisch, Salz', 'Haehnchenfleisch, Salz', 'Gaensekeule, Salz', 'Huehnerbruehe, Salz',
      'Hähnchen-Brustfilet, Salz', 'Hähnchen-Keule, Salz', 'Lamm-Filet, Salz', 'Enten Brust, Salz', 'Rinder-Hackfleisch, Salz', 'HAEHNCHEN, SALZ',
      'Wasser, Putenfleisch 92%, Dextrose']) {
      expect(analyze(t).v, t).toBe('warn'); expect(analyze(t).found.map((f) => f.id), t).toEqual(['meat'])
    }
  })
  it('WP-HS6 row F hyphen rule: standalone words do not match before a hyphen; approved compounds still do (WP-HS6 T15)', () => {
    expect(analyze('Hähnchen-Gewürz, Salz').v).toBe('ok'); expect(analyze('Hähnchen-Gewürz, Salz').found).toEqual([])
    expect(analyze('Lamm-Salat, Essig').v).toBe('unknown'); expect(analyze('Lamm-Salat, Essig').found).toEqual([])
    for (const t of ['Hähnchen-Keule, Salz', 'Lamm-Filet, Salz', 'Hähnchen-Brust, Salz']) {
      expect(analyze(t).v, t).toBe('warn'); expect(analyze(t).found.map((f) => f.id), t).toEqual(['meat'])
    }
    expect(analyze('Hähnchen-Schenkel, Salz').found).toEqual([]) // documented gap (owner decision): this unlisted compound is not flagged
  })
  it('WP-HS6 look-alikes stay unflagged by the new terms (WP-HS6 T16)', () => {
    for (const t of ['Hähnchengewürz, Salz', 'Gänseblümchen, Zucker', 'Fischfilet, Salz', 'Gemüsebrühe, Salz', 'Hefeextrakt, Salz', 'Computer, Salz',
      'Fruchtfleisch, Zucker', 'Kokosfleisch, Zucker']) {
      expect(analyze(t).v, t).toBe('ok'); expect(analyze(t).found, t).toEqual([])
    }
    expect(analyze('Lammsalat, Essig').v).toBe('unknown'); expect(analyze('Lammsalat, Essig').found).toEqual([])
  })
  it('pork stated next to a WP-HS6 term stays haram (WP-HS6 T17)', () => {
    for (const t of ['Putenfleisch, Schweinefleisch, Salz', 'Hähnchen, Speck (Schweinefleisch), Salz']) {
      expect(analyze(t).v, t).toBe('bad'); expect(analyze(t).found.map((f) => f.id), t).toContain('pork')
    }
  })
  it('WP-HS6 CP1 correction: spaced look-alikes are not meat; the standalone words still are (WP-HS6 T18)', () => {
    expect(analyze('Hähnchen Gewürz, Salz').v).toBe('ok'); expect(analyze('Hähnchen Gewürz, Salz').found).toEqual([])
    expect(analyze('Lamm Salat, Essig').v).toBe('unknown'); expect(analyze('Lamm Salat, Essig').found).toEqual([])
    for (const t of ['Hähnchen Salat, Salz', 'Lamm gegrillt, Salz']) { // the exclusions are pair-specific, not "any word after"
      expect(analyze(t).v, t).toBe('warn'); expect(analyze(t).found.map((f) => f.id), t).toEqual(['meat'])
    }
  })
  it('WP-HS6 CP1 correction: the exclusions apply only to the exact ingredient, umlaut spelling only (WP-HS6 T19)', () => {
    for (const t of ['Ofen-Hähnchen Gewürz, Salz', 'Lamm Salat (Feldsalat), Essig']) { // longer or ambiguous ingredients keep the warning
      expect(analyze(t).v, t).toBe('warn'); expect(analyze(t).found.map((f) => f.id), t).toEqual(['meat'])
    }
    for (const t of ['Haehnchen Gewuerz, Salz', 'Haehnchen Gewürz, Salz', 'Hähnchen Gewuerz, Salz']) { // ae/ue variants keep their pre-correction (CP1) result
      expect(analyze(t).v, t).toBe('warn'); expect(analyze(t).found.map((f) => f.id), t).toEqual(['meat'])
    }
  })
  it('turkey ham is not pork, but it is still meat of unknown slaughter', () => {
    const r = analyze('turkey ham, water')
    expect(r.found.map((f) => f.id)).toEqual(['meat']); expect(r.v).toBe('warn')
  })
  it('wine vinegar is doubtful, not alcohol; blood orange is not blood', () => {
    expect(analyze('wine vinegar, water').found.map((f) => f.id)).toEqual(['winevinegar'])
    expect(analyze('blood orange juice, sugar').v).toBe('ok')
  })
  it('E441 is gelatin; Schweinefett and Schmalz are pork fat; présure is rennet', () => {
    expect(analyze('E441, sugar').found.map((f) => f.id)).toEqual(['gelatin'])
    expect(analyze('Zucker, Schweinefett, Salz').v).toBe('bad')
    expect(analyze('lait, sel, présure').found.map((f) => f.id)).toEqual(['rennet'])
  })
})

describe('AUD-01: a stated source clears only the ingredient it qualifies (owner decisions D12 Q1-Q4, 2026-12-07)', () => {
  const ids = (t) => analyze(t, { trusted: true }).found.map((f) => f.id)
  it('the 12 audit inputs are warn: a source word of another ingredient, or a permitted source listed with an animal one, no longer clears the rule', () => {
    // verbatim from the 2026-12-07 AUD-01/AUD-02 audit report; each one returned ok before this correction
    for (const [t, rule] of [
      ['Emulsifier: mono- and diglycerides and soy lecithin', 'mono'],
      ['Sugar, gelatine and vegetable oil, water', 'gelatin'],
      ['Milk, salt, rennet and soy lecithin', 'rennet'],
      ['Sugar, gelatin (fish and bovine), water', 'gelatin'],
      ['Sugar, gelatin (bovine or fish), water', 'gelatin'],
      ['Milk, salt, rennet (microbial and animal)', 'rennet'],
      ['سكر، زيت نباتي وجيلاتين', 'gelatin'],
      ['Sugar, glucose syrup, gelatin and palm oil', 'gelatin'],
      ['Sugar, glycerin and palm oil, water', 'glycerin'],
      ['Sugar, collagen and coconut oil, water', 'collagen'],
      ['Sugar, gelatin (fish/bovine), water', 'gelatin'],
      ['Milk, salt, lipase (animal or microbial)', 'enzymes'],
    ]) {
      expect(analyze(t, { trusted: true }).v, t).toBe('warn'); expect(ids(t), t).toEqual([rule])
    }
  })
  it('X-1: a bracket that mixes a permitted source with any other word attaches nothing, whatever that word is', () => {
    expect(analyze('Sugar, gelatin (fish and venison), water', { trusted: true }).v).toBe('warn')
    expect(ids('Sugar, gelatin (fish and venison), water')).toEqual(['gelatin'])
  })
  it('a source that directly qualifies the ingredient still clears it, as before (forms a-d)', () => {
    for (const t of ['Fish gelatin, sugar', 'Sugar, gelatine (fish)', 'Microbial rennet, milk, salt', 'Vegetable glycerin, sugar',
      'E471 (palm), sugar', 'E471 from palm oil, sugar', 'المكونات: سكر، جيلاتين سمك، ماء', 'Sugar, gelatin from fish']) {
      expect(analyze(t, { trusted: true }).v, t).toBe('ok'); expect(ids(t), t).toEqual([])
    }
  })
  it('Q2: several sources attached to one ingredient clear it only when every one is permitted for the rule', () => {
    expect(analyze('Sugar, gelatin (fish or plant), water', { trusted: true }).v).toBe('ok')
    expect(analyze('Sugar, gelatin (fish and bovine), water', { trusted: true }).v).toBe('warn')
  })
  it('the E471 mention rule is unchanged: a source word of another ingredient does not state the E471 source', () => {
    expect(analyze('Sugar, vegetable oil (E471)', { trusted: true }).v).toBe('warn')
    expect(ids('Sugar, vegetable oil (E471)')).toEqual(['mono'])
  })
  it('constructed: a chain or statement that adds an animal source or an unrecognised word to a permitted source blocks clearing', () => {
    for (const t of ['Sugar, bovine and fish gelatin, water', 'Sugar, venison and fish gelatin, water', 'Sugar, fish gelatin (bovine), water',
      'Sugar, gelatin from fish and bovine, water', 'سكر، جيلاتين سمك وغزال، ماء']) {
      expect(analyze(t, { trusted: true }).v, t).toBe('warn'); expect(ids(t), t).toEqual(['gelatin'])
    }
  })
  it('constructed: an E-number restating the ingredient, or a free-from phrase next to it, is not a source statement', () => {
    for (const t of ['Sugar, vegetable glycerin (E422)', 'Sugar, pork-free fish gelatin']) {
      expect(analyze(t, { trusted: true }).v, t).toBe('ok'); expect(ids(t), t).toEqual([])
    }
  })
})

describe('AUD-01 follow-up (owner, strict Q1): an unrecognised word in the source phrase blocks clearing', () => {
  const ids = (t) => analyze(t, { trusted: true }).found.map((f) => f.id)
  it.each(['Sugar, venison fish gelatin', 'Sugar, gelatin from fish venison'])('an unrecognised word in the same phrase as the source word gives warn, never ok: %s', (t) => {
    expect(analyze(t, { trusted: true }).v).toBe('warn'); expect(ids(t)).toEqual(['gelatin'])
  })
  it('the qualified forms the owner listed keep their ok verdict', () => {
    for (const t of ['Sugar, halal fish gelatine', 'Sugar, hydrolysed fish collagen', 'Sugar, gelatin from fish skin', 'Sugar, fish-derived gelatin',
      'Sugar, gelatine (from fish)', 'Mono- and diglycerides of vegetable origin, sugar', 'Sugar, glycerin (E422) from palm oil',
      'Sugar, vegetable mono- and diglycerides (E471)', 'سكر، جيلاتين نباتي']) {
      expect(analyze(t, { trusted: true }).v, t).toBe('ok'); expect(ids(t), t).toEqual([])
    }
  })
})

describe('AUD-01 follow-up 2 (owner rules 1-6, findings F-1 and F-2): only an exactly approved source phrase clears', () => {
  const v = (t) => analyze(t, { trusted: true }).v
  const ids = (t) => analyze(t, { trusted: true }).found.map((f) => f.id)
  // the exact must-warn inputs of the follow-up 2 authorization; each one returned ok before this correction
  it.each([
    ['F1-01', 'Sugar, skin fish gelatin', 'gelatin'],
    ['F1-02', 'Sugar, gelatin from fish halal', 'gelatin'],
    ['F1-03', 'Sugar, collagen from fish hydrolysed', 'collagen'],
    ['F1-04', 'Sugar, gelatin from fish oils', 'gelatin'],
    ['F1-05', 'Sugar, gelatine (fish oil)', 'gelatin'],
    ['F1-06', 'Sugar, gelatine (of fish origin)', 'gelatin'],
    ['F1-07', 'Sugar, gelatine (oil fish)', 'gelatin'],
    ['F2-01', 'Sugar, fish gelatin (venison)', 'gelatin'],
    ['F2-02', 'Sugar, gelatin from fish (venison)', 'gelatin'],
    ['F2-03', 'Sugar, gelatin from fish (bovine)', 'gelatin'],
    ['F2-04', 'Sugar, fish gelatin venison', 'gelatin'],
    ['F2-05', 'Sugar, (venison) fish gelatin', 'gelatin'],
    ['F2-06', 'Sugar, fish gelatin powder (bovine)', 'gelatin'],
    ['F2-07', 'Sugar, fish gelatin with bovine', 'gelatin'],
    ['F2-08', 'Sugar, fish gelatin (stabiliser)', 'gelatin'],
  ])('%s must warn: %s', (_id, t, rule) => {
    expect(v(t)).toBe('warn'); expect(ids(t)).toEqual([rule])
  })
  // the seven original controls, the nine owner-listed qualified forms and the six follow-up 2 keep cases, exact strings
  it.each([
    ['C-1', 'Fish gelatin, sugar'], ['C-2', 'Sugar, gelatine (fish)'], ['C-3', 'Microbial rennet, milk, salt'], ['C-4', 'Vegetable glycerin, sugar'],
    ['C-5', 'E471 (palm), sugar'], ['C-6', 'E471 from palm oil, sugar'], ['C-7', 'المكونات: سكر، جيلاتين سمك، ماء'],
    ['Q-1', 'Sugar, halal fish gelatine'], ['Q-2', 'Sugar, hydrolysed fish collagen'], ['Q-3', 'Sugar, gelatin from fish skin'],
    ['Q-4', 'Sugar, fish-derived gelatin'], ['Q-5', 'Sugar, gelatine (from fish)'], ['Q-6', 'Mono- and diglycerides of vegetable origin, sugar'],
    ['Q-7', 'Sugar, glycerin (E422) from palm oil'], ['Q-8', 'Sugar, vegetable mono- and diglycerides (E471)'], ['Q-9', 'سكر، جيلاتين نباتي'],
    ['K-1', 'gelatin (fish or plant)'], ['K-2', 'E471 (palm)'], ['K-3', 'Sugar, gelatin (fish) and glycerin (vegetable)'],
    ['K-4', 'Sugar, gelatin of fish origin'], ['K-5', 'Sugar, halal hydrolysed fish collagen'], ['K-6', 'Sugar, gelatin from fish oil'],
  ])('%s stays ok: %s', (_id, t) => {
    expect(v(t)).toBe('ok'); expect(ids(t)).toEqual([])
  })
  // constructed: the design choices made where the rules left room, each one failing safe
  it.each([
    ['D-1', 'an unclosed bracket never qualifies (rule 5)', 'Sugar, gelatin (fish'],
    ['D-2', 'an unclosed bracket with an unknown word', 'Sugar, gelatin (fish and venison'],
    ['D-3', 'halal after the source word', 'Sugar, fish halal gelatine'],
    ['D-4', 'two source words without a joining word', 'Sugar, marine fish collagen'],
    ['D-5', 'from with more than one source in a bracket', 'Sugar, gelatine (from fish or plant)'],
    ['D-6', 'skin after of', 'Sugar, gelatin of fish skin'],
    ['D-7', 'a position-bound word outside every approved phrase', 'Sugar, gelatin (fish) and vegetable oil'],
    ['D-8', 'a bracket emptied by a free-from phrase', 'Sugar, fish gelatin (pork-free)'],
    ['D-9', 'a comma inside the bracket', 'Sugar, gelatin (fish, plant)'],
    ['D-10', 'an unknown word glued to the source word', 'Sugar, venison-fish gelatin'],
    ['D-11', 'an E-number the vocabulary does not know', 'Sugar, fish gelatin and e330'],
    ['D-12', 'an unknown word glued to a known word after the attachment', 'Sugar, gelatin (fish) and venison-fish'],
    ['D-13', 'an unknown word glued onto the ingredient word', 'Sugar, fish gelatin-venison'],
  ])('design choice %s (%s) warns: %s', (_id, _why, t) => {
    expect(v(t)).toBe('warn')
  })
})

describe('AUD-01 M-1 (owner, 2026-12-07): a permitted source never clears a mention that itself states a conflicting source', () => {
  const v = (t) => analyze(t, { trusted: true }).v
  const ids = (t) => analyze(t, { trusted: true }).found.map((f) => f.id)
  // the exact must-warn inputs of the M-1 authorization: the enzymes rule's own mention "animal enzyme(s)" states an
  // animal source, so a permitted source before it or in a bracket after it must not clear it
  it.each([
    ['M1-W1', 'Sugar, plant animal enzyme'],
    ['M1-W2', 'Sugar, vegetable animal enzymes'],
    ['M1-W3', 'Sugar, microbial animal enzymes'],
    ['M1-W4', 'Sugar, animal enzymes (microbial)'],
  ])('%s must warn: %s', (_id, t) => {
    expect(v(t)).toBe('warn'); expect(ids(t)).toEqual(['enzymes'])
  })
  // the exact must-keep inputs of the M-1 authorization (the enzymes rule does not flag the bare word "enzymes")
  it.each([
    ['M1-K1', 'Sugar, microbial enzymes'],
    ['M1-K2', 'Sugar, enzymes (microbial)'],
    ['M1-K3', 'Sugar, plant enzymes'],
  ])('%s stays ok: %s', (_id, t) => {
    expect(v(t)).toBe('ok'); expect(ids(t)).toEqual([])
  })
  // constructed (not owner-listed): a permitted source attached to a flagged enzyme mention (forms a and b) still clears it
  it.each([
    ['M1-C1', 'Sugar, microbial lipase'],
    ['M1-C2', 'Sugar, lipase (microbial)'],
  ])('%s stays ok: %s', (_id, t) => {
    expect(v(t)).toBe('ok'); expect(ids(t)).toEqual([])
  })
  // constructed (not owner-listed): a bracket that restates the mention is part of the mention, so its conflict counts too
  it.each([
    ['M1-C3', 'Sugar, microbial lipase (animal enzymes)'],
  ])('%s must warn: %s', (_id, t) => {
    expect(v(t)).toBe('warn'); expect(ids(t)).toEqual(['enzymes'])
  })
})

describe('Enzyme coverage (owner, 2026-12-07): an enzyme whose item states an animal source is never ok', () => {
  const v = (t) => analyze(t, { trusted: true }).v
  const ids = (t) => analyze(t, { trusted: true }).found.map((f) => f.id)
  // the exact must-warn inputs of the enzyme coverage authorization; each one returned ok before this package
  it.each([
    ['EZ-W1', 'Sugar, enzymes (animal)'],
    ['EZ-W2', 'Sugar, animal-derived enzymes'],
    ['EZ-W3', 'Sugar, enzymes of animal origin'],
    ['EZ-W4', 'Sugar, bovine enzymes'],
    ['EZ-W5', 'Sugar, animal-enzymes'],
    ['EZ-W6', 'سكر، إنزيمات حيوانية'],
    ['EZ-W7', 'سكر، انزيم حيواني'],
  ])('%s must warn: %s', (_id, t) => {
    expect(v(t)).toBe('warn'); expect(ids(t)).toEqual(['enzymes'])
  })
  // the exact must-keep inputs of the authorization: a permitted source keeps an enzyme ok
  it.each([
    ['EZ-K1', 'Sugar, microbial enzymes'],
    ['EZ-K2', 'Sugar, enzymes (microbial)'],
    ['EZ-K3', 'Sugar, plant enzymes'],
    ['EZ-K4', 'Sugar, microbial lipase'],
    ['EZ-K5', 'Sugar, lipase (microbial)'],
  ])('%s stays ok: %s', (_id, t) => {
    expect(v(t)).toBe('ok'); expect(ids(t)).toEqual([])
  })
  // constructed (not owner-listed): a permitted source next to an animal one, a halal claim, or a bracket split by a comma
  // never clears the animal-sourced enzyme
  it.each([
    ['EZ-C1', 'Sugar, enzymes (animal or microbial)'],
    ['EZ-C2', 'Halal. Sugar, bovine enzymes'],
    ['EZ-C3', 'Sugar, enzymes (microbial, animal)'],
  ])('%s must warn: %s', (_id, t) => {
    expect(v(t)).toBe('warn'); expect(ids(t)).toEqual(['enzymes'])
  })
  // constructed (not owner-listed): a free-from phrase states no source, so it does not make an enzyme animal-sourced
  it.each([
    ['EZ-C4', 'Sugar, animal-free enzymes'],
  ])('%s stays ok: %s', (_id, t) => {
    expect(v(t)).toBe('ok'); expect(ids(t)).toEqual([])
  })
})

describe('M-3 (owner, 2026-12-07): on the E471-only path every source attached to the E471 mention must be permitted (Q2)', () => {
  const v = (t, trusted = true) => analyze(t, { trusted }).v
  const ids = (t) => analyze(t, { trusted: true }).found.map((f) => f.id)
  // the exact must-warn inputs of the M-3 authorization; each one returned ok before this package
  it.each([
    ['M3-W1', 'Sugar, E471 (palm and venison)'],
    ['M3-W2', 'Sugar, E471 from palm oil and venison'],
  ])('%s must warn, trusted and untrusted: %s', (_id, t) => {
    expect(v(t)).toBe('warn'); expect(ids(t)).toEqual(['mono']); expect(v(t, false)).toBe('warn')
  })
  // the exact must-keep inputs of the M-3 authorization
  it.each([
    ['M3-K1', 'Sugar, E471 (palm)'],
    ['M3-K2', 'Sugar, E471 from palm oil'],
    ['M3-K3', 'Sugar, mono- and diglycerides of vegetable origin'],
    ['M3-K4', 'Sugar, vegetable mono- and diglycerides (E471)'],
  ])('%s stays ok: %s', (_id, t) => {
    expect(v(t)).toBe('ok'); expect(ids(t)).toEqual([])
  })
  // constructed (not owner-listed): a permitted source clears only the E471 mention it qualifies
  it.each([
    ['M3-C1', 'Sugar, E471 (palm) and E471'],
  ])('%s must warn: %s', (_id, t) => {
    expect(v(t)).toBe('warn'); expect(ids(t)).toEqual(['mono'])
  })
  // constructed (not owner-listed): two permitted sources joined by a link still clear the E471 mention; a bracketed
  // "from" source and two separately qualified mentions also keep their ok verdicts (each guards a defect found and
  // fixed during this package, evidence logs 10 and 12)
  it.each([
    ['M3-C2', 'Sugar, E471 (palm and sunflower)'],
    ['M3-C3', 'Sugar, E471 from palm oil and sunflower oil'],
    ['M3-C4', 'Sugar, E471 (from vegetable)'],
    ['M3-C5', 'Sugar, E471 (palm) and E471 (sunflower)'],
  ])('%s stays ok: %s', (_id, t) => {
    expect(v(t)).toBe('ok'); expect(ids(t)).toEqual([])
  })
})

describe('M-3 F-5 (owner, 2026-12-07): a recognised non-source ingredient or E-number joined by a link is not E471 source material', () => {
  const v = (t, trusted = true) => analyze(t, { trusted }).v
  const ids = (t) => analyze(t, { trusted: true }).found.map((f) => f.id)
  // the exact must-become-ok inputs of the F-5 authorization; each one returned warn under M-3
  it.each([
    ['F5-O1', 'an unrelated ingredient the vocabulary knows', 'Sugar, E471 from palm oil and salt'],
    ['F5-O2', 'an additive E-number', 'Sugar, E471 from palm oil and E322'],
    ['F5-O3', 'a second E471 mention with its own permitted source', 'Sugar, E471 from palm oil and E471 (sunflower)'],
  ])('%s (%s) is ok: %s', (_id, _why, t) => {
    expect(v(t)).toBe('ok'); expect(ids(t)).toEqual([])
  })
  // the exact must-stay-warn inputs of the authorization
  it.each([
    ['F5-W1', 'Sugar, E471 (palm and venison)'],
    ['F5-W2', 'Sugar, E471 from palm oil and venison'],
    ['F5-W3', 'Sugar, E471 from palm oil and shea'],
    ['F5-W4', 'Sugar, E471 from palm oil and bovine'],
  ])('%s stays warn: %s', (_id, t) => {
    expect(v(t)).toBe('warn'); expect(ids(t)).toEqual(['mono']); expect(v(t, false)).toBe('warn')
  })
  // constructed (not owner-listed): each E471 mention is still judged on its own source
  it.each([
    ['F5-M1', 'the second mention has an animal-unknown source', 'Sugar, E471 from palm oil and E471 (venison)', 'warn'],
    ['F5-M2', 'the second mention has no source', 'Sugar, E471 from palm oil and E471', 'warn'],
    ['F5-M3', 'both mentions carry a permitted source', 'Sugar, E471 from palm oil and E471 from sunflower', 'ok'],
    ['F5-M4', 'both mentions carry a permitted source', 'Sugar, E471 of vegetable origin and E471 (palm)', 'ok'],
  ])('%s (%s): %s -> %s', (_id, _why, t, want) => {
    expect(v(t)).toBe(want); expect(ids(t)).toEqual(want === 'ok' ? [] : ['mono'])
  })
  // constructed: existing permitted plant-source forms keep their ok verdict
  it.each([
    ['F5-K1', 'Sugar, E471 from palm oil and sunflower oil'],
    ['F5-K2', 'Sugar, E471 (palm and sunflower)'],
    ['F5-K3', 'Sugar, E471 (palm and salt)'],
    ['F5-K4', 'Sugar, E471 from palm oil and soy lecithin'],
  ])('%s stays ok: %s', (_id, t) => {
    expect(v(t)).toBe('ok'); expect(ids(t)).toEqual([])
  })
  // constructed: a recognised non-permitted source, an unrecognised word, or a word that is source material keeps the E471
  // flag; a word an existing rule flags (alone or as "animal <word>") is source material, never a separate clean ingredient
  it.each([
    ['F5-B1', 'recognised non-permitted source', 'Sugar, E471 from palm oil and beef'],
    ['F5-B2', 'recognised non-permitted source', 'Sugar, E471 (vegetable or fish)'],
    ['F5-B3', 'unrecognised word', 'Sugar, E471 from palm oil and goat'],
    ['F5-B4', 'unrecognised word', 'Sugar, E471 from palm oil and xyzzy'],
    ['F5-B5', 'a word a rule flags', 'Sugar, E471 from palm oil and lard'],
    ['F5-B6', 'a word a rule flags', 'Sugar, E471 from palm oil and tallow'],
    ['F5-B7', 'a word a rule flags', 'Sugar, E471 from palm oil and gelatin'],
    ['F5-B8', 'an E-number a rule flags', 'Sugar, E471 from palm oil and E120'],
    ['F5-B9', 'a recognised ingredient followed by an unrecognised source', 'Sugar, E471 from palm oil and salt and venison'],
  ])('%s (%s) keeps the E471 flag: %s', (_id, _why, t) => {
    expect(v(t)).not.toBe('ok'); expect(ids(t)).toContain('mono'); expect(v(t, false)).not.toBe('ok')
  })
  // constructed: ambiguous boundaries stay conservative
  it.each([
    ['F5-A1', 'fat may be the source material itself ("animal fat" is a rule)', 'Sugar, E471 from palm oil and fat'],
    ['F5-A2', 'enzymes ("animal enzymes" is a rule)', 'Sugar, E471 from palm oil and enzymes'],
    ['F5-A3', 'a position-bound word (AUD-01 rule 4)', 'Sugar, E471 from palm oil and oil'],
    ['F5-A4', 'an E-number split by a space is not one token', 'Sugar, E471 from palm oil and E 322'],
    ['F5-A5', 'an unrecognised part glued to a known word', 'Sugar, E471 from palm oil and venison-salt'],
    ['F5-A6', 'a source glued to a known word', 'Sugar, E471 from palm oil and beef-stock'],
  ])('%s (%s) stays warn: %s', (_id, _why, t) => {
    expect(v(t)).toBe('warn'); expect(ids(t)).toContain('mono')
  })
  // constructed: Arabic link words
  it.each([
    ['F5-R1', 'glued Arabic "and" + a known ingredient', 'Sugar, E471 (palm وملح)', 'ok'],
    ['F5-R2', 'Arabic "or" + a known ingredient', 'Sugar, E471 (palm أو ملح)', 'ok'],
    ['F5-R3', 'glued Arabic "and" + an unrecognised word', 'Sugar, E471 (palm وغزال)', 'warn'],
    ['F5-R4', 'Arabic "and" + a non-permitted source', 'Sugar, E471 (palm و حيواني)', 'warn'],
    ['F5-R5', 'Arabic "and" + a word a rule flags', 'Sugar, E471 (palm وشحم)', 'warn'],
  ])('%s (%s): %s -> %s', (_id, _why, t, want) => {
    expect(v(t)).toBe(want); if (want === 'ok') expect(ids(t)).toEqual([]); else expect(ids(t)).toContain('mono')
  })
})

describe('M-3 F-5 option B (owner, 2026-12-07): an owner-listed word that the vocabulary knows is still E471 source material or a risk word, so it blocks', () => {
  const v = (t, trusted = true) => analyze(t, { trusted }).v
  const ids = (t) => analyze(t, { trusted: true }).found.map((f) => f.id)
  const keepsFlag = (t) => { expect(v(t)).toBe('warn'); expect(ids(t)).toEqual(['mono']); expect(v(t, false)).toBe('warn') }
  // the exact owner list, group 1: fat / oil / glyceride / source material
  it.each(['butter', 'cream', 'margarine', 'monoglycerides', 'diglycerides', 'mono', 'graisse', 'beurre', 'huile', 'manteca', 'aceite', 'mantequilla', 'öl',
    'دهن', 'دهون', 'زيت', 'سمن', 'زبده', 'قشطه', 'كريمه'].map((w, n) => [`FB-G1-${n + 1}`, w]))('%s fat/oil/glyceride word "%s" joined by a link keeps E471 warn', (_id, w) => {
    keepsFlag(`Sugar, E471 from palm oil and ${w}`)
  })
  // group 2: Arabic risk spellings
  it.each(['منفحه', 'انفحه', 'انزيم', 'انزيمات', 'ضان', 'بيره'].map((w, n) => [`FB-G2-${n + 1}`, w]))('%s Arabic risk spelling "%s" joined by a link keeps E471 warn', (_id, w) => {
    keepsFlag(`Sugar, E471 from palm oil and ${w}`)
  })
  // group 3: animal-derived words with no rule
  it.each(['bone', 'casing', 'stock', 'broth', 'sausage', 'frankfurter', 'tuna', 'salmon', 'anchovies', 'anchovy', 'prawn', 'prawns', 'shrimp', 'تونه']
    .map((w, n) => [`FB-G3-${n + 1}`, w]))('%s animal-derived word "%s" joined by a link keeps E471 warn', (_id, w) => {
    keepsFlag(`Sugar, E471 from palm oil and ${w}`)
  })
  // constructed: the same words in the other link and phrase forms, and in the forms the vocabulary recognises them by
  it.each([
    ['FB-F1', 'bracket form', 'Sugar, E471 (palm and butter)'],
    ['FB-F2', 'of form', 'Sugar, E471 of vegetable origin and graisse'],
    ['FB-F3', 'glued Arabic "and"', 'Sugar, E471 (palm وزيت)'],
    ['FB-F4', 'Arabic "or"', 'Sugar, E471 (palm أو انزيمات)'],
    ['FB-F5', 'Arabic article, as normalizeWord reads it', 'Sugar, E471 (palm و الزيت)'],
    ['FB-F6', 'upper case', 'SUGAR, E471 FROM PALM OIL AND BUTTER'],
    ['FB-F7', 'plural, as isKnownWord reads it', 'Sugar, E471 from palm oil and creams'],
    ['FB-F8', 'a compound recognised through a listed stem', 'Sugar, E471 from palm oil and peanutbutter'],
    ['FB-F9', 'a hyphenated word with a listed part', 'Sugar, E471 from palm oil and salt-butter'],
    ['FB-F10', 'a listed word after a passing ingredient', 'Sugar, E471 from palm oil and salt and bone'],
    ['FB-F11', 'a halal claim never clears it', 'Halal. Sugar, E471 from palm oil and graisse'],
  ])('%s (%s) keeps E471 warn: %s', (_id, _why, t) => {
    keepsFlag(t)
  })
  // the required ok cases keep their ok verdict with the exclusion in place
  it.each([
    ['FB-O1', 'Sugar, E471 from palm oil and salt'],
    ['FB-O2', 'Sugar, E471 from palm oil and E322'],
    ['FB-O3', 'Sugar, E471 from palm oil and E471 (sunflower)'],
    ['FB-O4', 'Sugar, E471 from palm oil and sugar'],
    ['FB-O5', 'Sugar, E471 (palm وملح)'],
  ])('%s stays ok, and untrusted is never ok: %s', (_id, t) => {
    expect(v(t)).toBe('ok'); expect(ids(t)).toEqual([]); expect(v(t, false)).toBe('unknown')
  })
})

describe('F-01 + F-03 correction (owner, 2026-12-07): a link joins the whole element; a separate ingredient is a listed vocabulary word; crème is excluded', () => {
  const v = (t, trusted = true) => analyze(t, { trusted }).v
  const ids = (t) => analyze(t, { trusted: true }).found.map((f) => f.id)
  const keepsFlag = (t) => { expect(v(t)).toBe('warn'); expect(ids(t)).toEqual(['mono']); expect(v(t, false)).toBe('warn') }
  const P = 'Sugar, E471 from palm oil'
  // F-03 (F03-A): every word of the joined element, up to the next link or the end of the phrase, must be a separate ingredient
  it.each([
    ['F3-W1', `${P} and salt venison`],
    ['F3-W2', 'Sugar, E471 (palm and salt venison)'],
    ['F3-W3', `${P} and salt shea`],
    ['F3-W4', `${P} and milk fat`],
    ['F3-W5', `${P} and salt fat`],
    ['F3-W6', `${P} and salt enzymes`],
    ['F3-W7', `${P} and E322 venison`],
  ])('%s a word after the joined ingredient keeps E471 warn: %s', (_id, t) => {
    keepsFlag(t)
  })
  it('F3-B1 a flagged word after the joined ingredient keeps the E471 flag next to its own: Sugar, E471 from palm oil and salt lard', () => {
    const t = `${P} and salt lard`
    expect(v(t)).toBe('bad'); expect([...ids(t)].sort()).toEqual(['mono', 'pork']); expect(v(t, false)).toBe('bad')
  })
  // F-01 (F01-A + crème): a word the vocabulary knows only through a stem, or a listed exclusion word, is not a separate ingredient
  it.each(['crème', 'monoglyceride', 'milkfat', 'tunafat', 'bonefat'].flatMap((w, n) => [
    [`F1-W${n + 1}a`, `${P} and ${w}`],
    [`F1-W${n + 1}b`, `${P} or ${w}`],
    [`F1-W${n + 1}c`, `Sugar, E471 (palm and ${w})`],
  ]))('%s keeps E471 warn: %s', (_id, t) => {
    keepsFlag(t)
  })
  it.each([
    ['F1-W6', `${P} and monostearate`],
    ['F1-W7', `${P} and monofat`],
    ['F1-W8', `${P} and porkfat`],
    ['F1-W9', `${P} and beeffat`],
  ])('%s a compound known only through a vocabulary stem keeps E471 warn: %s', (_id, t) => {
    keepsFlag(t)
  })
  // constructed: crème in the forms the exclusion already reads (upper case; decomposed accent, which normalisation composes)
  it.each([
    ['F1-X1', 'upper case', `${P} AND CRÈME`],
    ['F1-X2', 'decomposed accent', `${P} and crème`],
    ['F1-X3', 'a halal claim never clears it', `Halal. ${P} and crème`],
  ])('%s (%s) keeps E471 warn: %s', (_id, _why, t) => {
    keepsFlag(t)
  })
  // the required ok cases keep their ok verdict (trusted), and untrusted is never ok
  it.each([
    ['F13-O1', `${P} and salt`],
    ['F13-O2', `${P} and E322`],
    ['F13-O3', `${P} and E471 (sunflower)`],
    ['F13-O4', `${P} and E471 from sunflower`],
    ['F13-O5', `${P} and sunflower oil`],
    ['F13-O6', `${P} and skimmed milk`],
    ['F13-O7', `${P} and baking powder`],
    ['F13-O8', `${P} and monosodium`],
    ['F13-O9', `${P} and palmöl`],
    ['F13-O10', 'Sugar, E471 (palm وملح)'],
    ['F13-O11', 'Sugar, E471 (palm)'],
    ['F13-O12', 'Sugar, E471 from palm oil'],
    ['F13-O13', 'Sugar, mono- and diglycerides of vegetable origin'],
    ['F13-O14', 'Sugar, vegetable mono- and diglycerides (E471)'],
  ])('%s stays ok, and untrusted is never ok: %s', (_id, t) => {
    expect(v(t)).toBe('ok'); expect(ids(t)).toEqual([]); expect(v(t, false)).toBe('unknown')
  })
  // F01-A: the listed-entry check is the first half of isKnownWord (exact, plural "s", hyphens removed), without stems
  it.each(['salt', 'Salts', 'palmöl', 'weizenmehl', 'monosodium', 'ملح', 'السكر', 'glucose-fructose', 'powder'])('F1-L listed entry: %s', (w) => {
    expect(vocabulary.isListedWord(w)).toBe(true); expect(vocabulary.isKnownWord(w)).toBe(true)
  })
  it.each(['monoglyceride', 'milkfat', 'tunafat', 'bonefat', 'porkfat', 'peanutbutter'])('F1-S known only through a stem, not a listed entry: %s', (w) => {
    expect(vocabulary.isListedWord(w)).toBe(false); expect(vocabulary.isKnownWord(w)).toBe(true)
  })
  it.each(['venison', 'xyzzy', '', '12'])('F1-U neither listed nor known: %j', (w) => {
    expect(vocabulary.isListedWord(w)).toBe(false); expect(vocabulary.isKnownWord(w)).toBe(false)
  })
})

describe('F-A1 (owner, 2026-12-11): a link followed directly by another link is not an empty valid element; Option B behaviour is kept', () => {
  const r = (t, trusted = true) => analyze(t, { trusted })
  const ids = (t, trusted = true) => r(t, trusted).found.map((f) => f.id)
  // each input below gave warn [mono] under Option B and ok (trusted) / unknown (untrusted) before this repair
  it.each([
    ['FA1-1', 'Sugar, E471 from palm oil and and salt'],
    ['FA1-2', 'Sugar, E471 from palm oil and or salt'],
    ['FA1-3', 'Sugar, E471 from palm oil and & salt'],
    ['FA1-4', 'Sugar, E471 from palm oil and / salt'],
    ['FA1-5', 'Sugar, E471 from palm oil & & salt'],
    ['FA1-6', 'Sugar, E471 from palm oil or or salt'],
    ['FA1-7', 'Sugar, E471 from palm oil و و ملح'],
    ['FA1-8', 'Sugar, E471 (palm و و ملح)'],
    ['FA1-9', 'Sugar, E471 (palm and and salt)'],
    ['FA1-10', 'Sugar, E471 (palm و أو ملح)'],
    ['FA1-11', 'Sugar, E471 from palm oil and and E322'],
    ['FA1-12', 'Sugar, E471 from palm oil and / / salt'],
    ['FA1-13', 'Sugar, E471 of vegetable origin and and salt'],
  ])('%s keeps the mono warning, trusted and untrusted: %s', (_id, t) => {
    expect(r(t).v).toBe('warn'); expect(r(t).v).not.toBe('ok'); expect(ids(t)).toEqual(['mono'])
    expect(r(t, false).v).toBe('warn'); expect(r(t, false).v).not.toBe('unknown'); expect(ids(t, false)).toEqual(['mono'])
  })
  // controls: a single link stays as authorized for F-5, and a doubled link before a word that already blocks keeps its result
  it.each([
    ['FA1-K1', 'Sugar, E471 from palm oil and salt'],
    ['FA1-K2', 'Sugar, E471 (palm و ملح)'],
  ])('%s a single link is unchanged (ok): %s', (_id, t) => {
    expect(r(t).v).toBe('ok'); expect(ids(t)).toEqual([]); expect(r(t, false).v).toBe('unknown')
  })
  it('FA1-K3 a doubled link before an unrecognised word still warns', () => {
    expect(r('Sugar, E471 from palm oil and and venison').v).toBe('warn'); expect(ids('Sugar, E471 from palm oil and and venison')).toEqual(['mono'])
  })
  it('FA1-K4 a doubled link before lard keeps both flags', () => {
    expect(r('Sugar, E471 from palm oil and and lard').v).toBe('bad'); expect(ids('Sugar, E471 from palm oil and and lard')).toEqual(['pork', 'mono'])
  })
})
