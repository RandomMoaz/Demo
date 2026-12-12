/* WP-E1 (AUD-03; review findings F1/F2; owner decisions D3-B and D4-D): ingredient text analysed through the
   Scanner's shared Photo/Paste textarea is never trusted, so it can be bad, warn or unknown but never ok, whatever
   the tab, the language, the OCR confidence, any edit or any claim in it. Only the barcode path can produce ok.
   These tests drive the real Scanner screen. A spy around the real engine records every analyze() call: each
   textarea analysis must be exactly one call with the exact entered text and { trusted: false }. Clean controls
   (inputs the engine calls ok when explicitly trusted) keep the tests meaningful without depending on the open
   AUD-01/AUD-02 engine defects. Below-55 persistence and Discard are WP-E2 scope and are not asserted here. */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import TestRenderer, { act } from 'react-test-renderer'
import { AppProvider } from '../src/context/AppContext.jsx'
import { Scanner } from '../src/screens/Features.jsx'
import BarcodeCam from '../src/components/BarcodeCam.jsx'
import { I18N } from '../src/lib/i18n.js'
import { analyze } from '../src/lib/data.js'
import { lookupProduct } from '../src/lib/productLookup.js'

const ocr = vi.hoisted(() => ({ onResult: null }))
vi.mock('../src/components/IngredientOCR.jsx', () => ({ default: (props) => { ocr.onResult = props.onResult; return null } }))
vi.mock('../src/lib/productLookup.js', () => ({ lookupProduct: vi.fn() }))
// the real engine, wrapped in a spy so every call is visible; verdicts come from the real implementation
vi.mock('../src/lib/data.js', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, analyze: vi.fn(actual.analyze) }
})

const labels = (key) => Object.values(I18N).map((l) => l[key])
const PHOTO = ['Photo', 'صورة']
const NOT_OK = ['bad', 'warn', 'unknown']
// clean controls: no flagged, unknown or source-dependent words, so they do not depend on the open engine defects
const CLEAN = ['Sugar, salt, flour', 'Ingredients: sugar, palm oil, salt, water', 'Halal certified. Sugar, salt, flour']
const buttonsBy = (root, texts) => root.root.findAll((n) => n.type === 'button' && texts.includes(n.props.children))
const verdictNodes = (root) => root.root.findAll((n) => n.type === 'div' && typeof n.props.className === 'string' && /^verdict /.test(n.props.className))

async function mount() {
  let root
  await act(async () => { root = TestRenderer.create(<AppProvider><Scanner /></AppProvider>) })
  return root
}
async function unmount(root) { await act(async () => { root.unmount() }) }
async function selectTab(root, texts) {
  const [b] = buttonsBy(root, texts)
  expect(b, `tab ${texts[0]}`).toBeTruthy()
  await act(async () => { b.props.onClick() })
}
async function typeText(root, value) {
  const ta = root.root.findByType('textarea')
  await act(async () => { ta.props.onChange({ target: { value } }) })
}
function analyzeButton(root) {
  const [btn] = buttonsBy(root, labels('analyze'))
  expect(btn, 'Analyze button').toBeTruthy()
  return btn
}
function verdictOf(root) {
  const v = verdictNodes(root)
  expect(v.length).toBe(1)
  return v[0].props.className.slice('verdict '.length)
}
function expectCleanControl(text) {
  expect(analyze(text, { trusted: true }).v, `clean control: the engine calls this ok when explicitly trusted: ${text}`).toBe('ok')
}
// Press Analyze: exactly one engine call, with the exact entered text and { trusted: false }; never ok.
async function analyzeUntrusted(root, text) {
  const btn = analyzeButton(root)
  expect(btn.props.disabled).toBe(false)
  const before = analyze.mock.calls.length
  await act(async () => { btn.props.onClick() })
  expect(analyze.mock.calls.slice(before), `engine call for: ${text}`).toEqual([[text, { trusted: false }]])
  const v = verdictOf(root)
  expect(v, text).not.toBe('ok')
  expect(NOT_OK, text).toContain(v)
  return v
}
async function pasteVerdict(text) {
  const root = await mount()
  await selectTab(root, labels('tabPaste'))
  await typeText(root, text)
  const v = await analyzeUntrusted(root, text)
  await unmount(root)
  return v
}
async function expectNeverOk(texts, { cleanControl = false } = {}) {
  for (const t of texts) {
    if (cleanControl) expectCleanControl(t)
    await pasteVerdict(t)
  }
}
async function ocrRead(root, text, conf) {
  expect(typeof ocr.onResult, 'IngredientOCR is rendered on the Photo tab').toBe('function')
  await act(async () => { ocr.onResult({ text, conf }) })
  expect(root.root.findByType('textarea').props.value).toBe(text)
}
async function photoSession(text, conf) {
  const root = await mount()
  await selectTab(root, PHOTO)
  await ocrRead(root, text, conf)
  return root
}

beforeEach(() => { analyze.mockClear(); lookupProduct.mockReset(); ocr.onResult = null })

describe('WP-E1 / D3-B + D4-D: textarea analysis is never ok; only the barcode path can produce ok', () => {
  it('1. clean English pasted text never produces ok', async () => {
    await expectNeverOk(CLEAN, { cleanControl: true })
  })

  it('2. AUD-03 language examples never produce ok', async () => {
    await expectNeverOk(['Sucre, vin rouge, sel', 'Sucre, bière, sel', 'Zucker, Wein, Salz', 'Azúcar, vino, sal', 'Azúcar, ron, sal',
      'Zucker, Wildschwein, Salz', 'Ingredients: sugar, maiale, strutto, vino', 'Sugar, flour, salt, babi'])
  })

  it('3. AUD-01 mixed-source examples pasted never produce ok', async () => {
    await expectNeverOk(['Sugar, gelatine and vegetable oil, water', 'Sugar, glucose syrup, gelatin and palm oil', 'Milk, salt, rennet and soy lecithin',
      'Emulsifier: mono- and diglycerides and soy lecithin', 'Sugar, glycerin and palm oil, water', 'Sugar, collagen and coconut oil, water',
      'Sugar, gelatin (fish and bovine), water', 'Sugar, gelatin (bovine or fish), water', 'Sugar, gelatin (fish/bovine), water',
      'Milk, salt, rennet (microbial and animal)', 'Milk, salt, lipase (animal or microbial)', 'سكر، زيت نباتي وجيلاتين'])
  })

  it('4. AUD-02 unrecognised-ingredient examples pasted never produce ok', async () => {
    await expectNeverOk(['Sugar, cream, chocolate, cognac', 'Sugar, cocoa butter, bourbon, vanilla', 'Steak and ale pie: flour, steak, ale, onion',
      'Wild boar, salt, pepper', 'Pasta, tomato, meatballs, cheese', 'Pizza: flour, tomato, cheese, sausage', 'Bread, mortadella, cheese',
      'Venison, salt, pepper', 'Goose fat, potatoes, salt', 'Steak, salt, pepper', 'Rabbit, carrot, onion'])
  })

  it('5. Sugar plus pork keeps bad', async () => {
    expect(await pasteVerdict('Sugar, pork')).toBe('bad')
    expect(await pasteVerdict('Halal certified. Sugar, pork')).toBe('bad')
  })

  it('6. Sugar plus gelatin keeps warn', async () => {
    expect(await pasteVerdict('Sugar, gelatin')).toBe('warn')
  })

  it('7. high-confidence OCR text analysed through the Paste tab never produces ok', async () => {
    expectCleanControl('Sugar, salt, flour')
    for (const text of ['Sugar, salt, flour', 'Zucker, Wein, Salz', 'Sugar, gelatine and vegetable oil, water']) {
      const root = await photoSession(text, 95)
      await selectTab(root, labels('tabPaste'))
      expect(root.root.findByType('textarea').props.value).toBe(text) // the OCR text is carried, unedited, to the Paste tab
      await analyzeUntrusted(root, text)
      await unmount(root)
    }
  })

  it('8. a mocked barcode lookup returning ok still renders ok (barcode path unchanged)', async () => {
    lookupProduct.mockResolvedValue({ kind: 'product', name: 'Test Product', v: 'ok', found: [], cert: false, ingredientsText: 'Sugar, salt' })
    const root = await mount()
    await selectTab(root, labels('tabBarcode'))
    const input = root.root.findAllByType('input').find((i) => i.props.inputMode === 'numeric')
    await act(async () => { input.props.onChange({ target: { value: '3017624010701' } }) })
    const [lookupBtn] = buttonsBy(root, labels('bcLookup'))
    await act(async () => { lookupBtn.props.onClick() })
    expect(lookupProduct).toHaveBeenCalledWith('3017624010701')
    expect(verdictOf(root)).toBe('ok')
    await unmount(root)
  })

  it('9. route A: text entered on Paste, then analysed on Photo, never produces ok', async () => {
    for (const text of CLEAN) {
      expectCleanControl(text)
      const root = await mount()
      await selectTab(root, labels('tabPaste'))
      await typeText(root, text)
      await selectTab(root, PHOTO)
      expect(typeof ocr.onResult, 'the Photo tab is showing').toBe('function')
      expect(root.root.findByType('textarea').props.value).toBe(text)
      await analyzeUntrusted(root, text)
      await unmount(root)
    }
  })

  it('10. route B: text typed on Photo without any photo never produces ok', async () => {
    for (const text of CLEAN) {
      expectCleanControl(text)
      const root = await mount()
      await selectTab(root, PHOTO)
      expect(typeof ocr.onResult, 'the Photo tab is showing; no OCR read takes place').toBe('function')
      await typeText(root, text)
      await analyzeUntrusted(root, text)
      await unmount(root)
    }
  })

  it('11. route C: unedited OCR text at confidence 95 and 100, analysed on Photo, never produces ok', async () => {
    for (const conf of [95, 100]) {
      for (const text of CLEAN) {
        expectCleanControl(text)
        const root = await photoSession(text, conf)
        await analyzeUntrusted(root, text)
        await unmount(root)
      }
    }
  })

  it('12. route D: OCR text edited, cleared and retyped, or reverted never produces ok', async () => {
    const text = 'Sugar, salt, flour'
    expectCleanControl(text)
    const variants = [
      ['one-character edit', async (root) => { await typeText(root, `${text}.`); return `${text}.` }],
      ['clear and retype', async (root) => { await typeText(root, ''); await typeText(root, text); return text }],
      ['exact revert', async (root) => { await typeText(root, `${text}, water`); await typeText(root, text); return text }],
    ]
    for (const [name, edit] of variants) {
      const root = await photoSession(text, 95)
      const entered = await edit(root)
      expect(root.root.findByType('textarea').props.value, name).toBe(entered)
      await analyzeUntrusted(root, entered)
      await unmount(root)
    }
  })

  it('13. a new photo replaces the text, and its OCR text still never produces ok', async () => {
    const first = 'Sugar, salt, flour', second = 'Ingredients: sugar, palm oil, salt, water'
    expectCleanControl(second)
    const root = await photoSession(first, 95)
    await typeText(root, `${first}, edited`)
    await ocrRead(root, second, 99) // the textarea now holds OCR read 2
    await analyzeUntrusted(root, second)
    await unmount(root)
  })

  it('14. leaving and re-entering the Scanner starts a fresh local session; typed text still never produces ok', async () => {
    const first = await photoSession('Sugar, salt, flour', 95)
    await unmount(first)
    ocr.onResult = null
    const root = await mount()
    expect(ocr.onResult, 'the Photo tab is not showing after re-entry').toBe(null)
    expect(root.root.findAll((n) => n.type === 'p' && labels('pasteLead').includes(n.props.children)).length, 'the Paste tab is showing').toBe(1)
    expect(root.root.findByType('textarea').props.value).toBe('')
    expect(analyzeButton(root).props.disabled).toBe(true)
    expect(verdictNodes(root).length).toBe(0)
    const text = 'Sugar, salt, flour'
    expectCleanControl(text)
    await typeText(root, text)
    await analyzeUntrusted(root, text)
    await unmount(root)
  })

  it('15. flags from OCR text on the Photo tab are kept: pork bad, gelatin warn, a halal claim does not clear pork', async () => {
    for (const [text, expected] of [['Sugar, pork', 'bad'], ['Sugar, gelatin', 'warn'], ['Halal certified. Sugar, pork', 'bad']]) {
      const root = await photoSession(text, 95)
      expect(await analyzeUntrusted(root, text), text).toBe(expected)
      await unmount(root)
    }
  })

  it('16. barcode entry paths reach the lookup and can still render ok, without using the textarea analysis', async () => {
    const SENTINEL = 'Sentinel textarea text, sugar, salt'
    lookupProduct.mockResolvedValue({ kind: 'product', name: 'Test Product', v: 'ok', found: [], cert: false, ingredientsText: 'Sugar, salt' })
    // Leave text in the shared textarea, then use the Barcode tab. A barcode flow must not go through the textarea's
    // show(): no engine call may carry the textarea text. (The real productLookup legitimately calls the engine
    // itself; those calls carry the product's own ingredient text and name, as checked in the last step.)
    async function barcodeScreen() {
      const root = await mount()
      await selectTab(root, labels('tabPaste'))
      await typeText(root, SENTINEL)
      await selectTab(root, labels('tabBarcode'))
      return root
    }
    const codeInput = (root) => root.root.findAllByType('input').find((i) => i.props.inputMode === 'numeric')
    async function expectBarcodeOk(root, name, before, code) {
      expect(lookupProduct, name).toHaveBeenLastCalledWith(code)
      const calls = analyze.mock.calls.slice(before)
      expect(calls.filter(([t]) => t === SENTINEL), `${name}: the textarea analysis path is not used`).toEqual([])
      expect(verdictOf(root), name).toBe('ok')
      expect(root.root.findAll((n) => n.type === 'div' && n.props.children === 'Test Product').length, `${name}: the card shows the looked-up product`).toBe(1)
      return calls
    }
    const paths = [
      ['manual entry + Enter', '3017624010701', async (root, code) => {
        await act(async () => { codeInput(root).props.onChange({ target: { value: code } }) })
        await act(async () => { await codeInput(root).props.onKeyDown({ key: 'Enter' }) })
      }],
      ['manual entry + Look up button', '3017624010701', async (root, code) => {
        await act(async () => { codeInput(root).props.onChange({ target: { value: code } }) })
        const [btn] = buttonsBy(root, labels('bcLookup'))
        await act(async () => { await btn.props.onClick() })
      }],
      ['sample-code button', '5000159407236', async (root, code) => {
        const [btn] = buttonsBy(root, [code])
        expect(btn, 'sample-code button').toBeTruthy()
        await act(async () => { btn.props.onClick() })
      }],
      ['real BarcodeCam onCode (camera scan / barcode image)', '7622210449283', async (root, code) => {
        const cam = root.root.findByType(BarcodeCam)
        await act(async () => { cam.props.onCode(code) })
        expect(codeInput(root).props.value).toBe(code)
      }],
    ]
    for (const [name, code, enter] of paths) {
      const root = await barcodeScreen()
      const before = analyze.mock.calls.length
      await enter(root, code)
      await expectBarcodeOk(root, name, before, code)
      await unmount(root)
    }

    // The real productLookup, with an offline fixture instead of the network: its own engine calls are recorded
    // by the same spy, carry the product's ingredient text with its own trust, and are not textarea calls.
    const actual = await vi.importActual('../src/lib/productLookup.js')
    const fixtureFetch = async () => ({ status: 200, json: async () => ({ status: 1, product: { product_name: 'Test Product', lang: 'en', ingredients_text_en: 'Sugar, salt, flour', labels: '' } }) })
    lookupProduct.mockImplementation((code) => actual.lookupProduct(code, { fetchFn: fixtureFetch }))
    const root = await barcodeScreen()
    const before = analyze.mock.calls.length
    await act(async () => { codeInput(root).props.onChange({ target: { value: '3017624010701' } }) })
    const [btn] = buttonsBy(root, labels('bcLookup'))
    await act(async () => { await btn.props.onClick() })
    const calls = await expectBarcodeOk(root, 'real productLookup with offline fixture', before, '3017624010701')
    expect(calls, 'productLookup analysed the product ingredient text itself, trusted by its own rule').toContainEqual(['Sugar, salt, flour', { trusted: true }])
    await unmount(root)
  })
})
