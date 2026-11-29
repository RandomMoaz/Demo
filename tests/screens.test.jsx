import { describe, it, expect, vi } from 'vitest'
import { renderToString } from 'react-dom/server'
import { AppProvider } from '../src/context/AppContext.jsx'
import { Scanner, Alarm, MapScreen, Salah } from '../src/screens/Features.jsx'

// A screen that uses a name it never received crashes the moment the user opens it.
// Rendering each one inside the real provider catches that without a browser.
describe.each([['Scanner', Scanner], ['Alarm', Alarm], ['Map', MapScreen], ['Salah', Salah]])('%s screen', (_name, Screen) => {
  it('renders without throwing', () => {
    const html = renderToString(<AppProvider><Screen /></AppProvider>)
    expect(html.length).toBeGreaterThan(200)
  })
})

// The camera also reads QR codes; the user must be able to see that before opening it.
import BarcodeCam from '../src/components/BarcodeCam.jsx'
import { I18N } from '../src/lib/i18n.js'

describe('QR support is visible', () => {
  it.each(['ar', 'en'])('the camera panel says QR before it is opened (%s)', (lang) => {
    expect(renderToString(<BarcodeCam lang={lang} onCode={() => {}} />)).toContain('QR')
  })
  it('every language names QR on the scanner tab', () => {
    const langs = Object.keys(I18N)
    expect(langs.length).toBeGreaterThanOrEqual(6)
    for (const l of langs) expect(I18N[l].tabBarcode, l).toContain('QR')
  })
})

/* WP-HS3 G3: the barcode result card shows the classified ingredient text, collapsible. */
import TestRenderer, { act } from 'react-test-renderer'
import { lookupProduct } from '../src/lib/productLookup.js'

vi.mock('../src/lib/productLookup.js', () => ({ lookupProduct: vi.fn() }))

const G3_ING_TEXT = 'Farine de blé, sucre, huile de palme'

async function g3LookupViaCard(root, code) {
  const buttons = root.root.findAllByType('button')
  await act(async () => { buttons[1].props.onClick() }) // first tab = barcode
  const input = root.root.findAllByType('input').find((i) => i.props.inputMode === 'numeric') // the code field (the camera adds a file input)
  await act(async () => { input.props.onChange({ target: { value: code } }) })
  const labels = Object.values(I18N).map((l) => l.bcLookup)
  const btn = root.root.findAllByType('button').find((b) => labels.includes(b.props.children))
  await act(async () => { btn.props.onClick() })
}

describe('WP-HS3 G3: classified ingredient text in the result card', () => {
  it('the ingredientsUsed label exists in all six languages', () => {
    const langs = Object.keys(I18N)
    expect(langs.length).toBe(6)
    for (const l of langs) {
      expect(typeof I18N[l].ingredientsUsed, l).toBe('string')
      expect(I18N[l].ingredientsUsed.length, l).toBeGreaterThan(0)
    }
  })
  it('a barcode result renders one collapsed details with the exact classified text', async () => {
    lookupProduct.mockResolvedValue({ kind: 'product', name: 'Test Product', v: 'unknown', found: [], cert: false, ingredientsText: G3_ING_TEXT })
    let root
    await act(async () => { root = TestRenderer.create(<AppProvider><Scanner /></AppProvider>) })
    await g3LookupViaCard(root, '3017624010701')
    const details = root.root.findAllByType('details')
    expect(details.length).toBe(1)
    expect(details[0].props.open).toBeFalsy()
    expect(Object.values(I18N).map((l) => l.ingredientsUsed)).toContain(details[0].findByType('summary').props.children)
    expect(details[0].findByType('p').props.children).toBe(G3_ING_TEXT)
    await act(async () => { root.unmount() })
  })
  it('a barcode result without ingredient text renders no details block', async () => {
    lookupProduct.mockResolvedValue({ kind: 'product', name: 'Plain', v: 'unknown', found: [], cert: false, ingredientsText: '' })
    let root
    await act(async () => { root = TestRenderer.create(<AppProvider><Scanner /></AppProvider>) })
    await g3LookupViaCard(root, '3017624010701')
    expect(root.root.findAllByType('details').length).toBe(0)
    await act(async () => { root.unmount() })
  })
})

describe('WP-HS3 G5: HTTP-error message in the scanner', () => {
  it('the bcHttp label exists in all six languages', () => {
    const langs = Object.keys(I18N)
    expect(langs.length).toBe(6)
    for (const l of langs) {
      expect(typeof I18N[l].bcHttp, l).toBe('string')
      expect(I18N[l].bcHttp.length, l).toBeGreaterThan(0)
    }
  })
  it('an http-error lookup shows the bcHttp status message and no result card', async () => {
    lookupProduct.mockResolvedValue({ kind: 'http-error', code: '3017624010701', status: 429 })
    let root
    await act(async () => { root = TestRenderer.create(<AppProvider><Scanner /></AppProvider>) })
    await g3LookupViaCard(root, '3017624010701')
    const status = root.root.findAllByType('p').find((p) => Object.values(I18N).map((l) => l.bcHttp).includes(p.props.children))
    expect(status).toBeTruthy()
    expect(root.root.findAllByType('details').length).toBe(0)
    await act(async () => { root.unmount() })
  })
})

import { MSG } from '../src/components/BarcodeCam.jsx'

describe('WP-HS3 F4: camera messages in all six languages', () => {
  const CAM_KEYS = ['open', 'close', 'starting', 'idle', 'pickImage', 'readingImage', 'imgFail', 'hint', 'qrLink', 'qrOther', 'denied', 'nocam', 'busy', 'insecure', 'error']
  it('every language carries every camera message key', () => {
    expect(Object.keys(MSG).sort()).toEqual(['ar', 'de', 'en', 'es', 'fr', 'ja'])
    for (const l of Object.keys(MSG)) {
      expect(Object.keys(MSG[l]).sort(), l).toEqual([...CAM_KEYS].sort())
      for (const k of CAM_KEYS) {
        if (k === 'qrLink') expect(typeof MSG[l][k], `${l}.${k}`).toBe('function')
        else {
          expect(typeof MSG[l][k], `${l}.${k}`).toBe('string')
          expect(MSG[l][k].length, `${l}.${k}`).toBeGreaterThan(0)
        }
      }
    }
  })
  it('qrLink interpolates the host and keeps the QR warning in every language', () => {
    for (const l of Object.keys(MSG)) {
      const s = MSG[l].qrLink('example.com')
      expect(s, l).toContain('example.com')
      expect(s, l).toContain('QR')
    }
  })
  it('each new language renders its own camera panel text instead of the English fallback', () => {
    for (const l of ['de', 'fr', 'es', 'ja']) {
      const html = renderToString(<BarcodeCam lang={l} onCode={() => {}} />)
      expect(html, l).toContain(MSG[l].idle)
      expect(html, l).toContain('QR')
      expect(html, l).not.toContain(MSG.en.idle)
    }
  })
})
