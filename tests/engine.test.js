import { describe, it, expect } from 'vitest'
import { analyze } from '../src/lib/data.js'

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
