import { describe, it, expect, vi, beforeEach } from 'vitest'
import { judgePhoto, judgeHalalText, judgeMosqueText, judgeLocation, nearbyDuplicates, photoAgeDays, evaluate, readExif } from '../src/lib/placeCheck.js'

const P = (className, probability) => ({ className, probability })
const PIN = { lat: 51.5175, lng: -0.0652 } // East London Mosque

describe('what the photo shows', () => {
  it('passes a mosque, a prayer hall, and a dome with support', () => {
    expect(judgePhoto('mosque', [P('mosque', 0.62), P('palace', 0.1)]).result).toBe('pass')
    expect(judgePhoto('mosque', [P('prayer rug, prayer mat', 0.3), P('window shade', 0.1)]).result).toBe('pass')
    expect(judgePhoto('mosque', [P('dome', 0.4), P('palace', 0.25)]).result).toBe('pass')
  })
  it('stays unsure about an ordinary building', () => {
    expect(judgePhoto('mosque', [P('apartment building', 0.3), P('street sign', 0.1)]).result).toBe('unsure')
  })
  it('leaves a minaret read as a church to the reviewer', () => {
    // what MobileNet said for a real minaret photo
    expect(judgePhoto('mosque', [P('bell cote, bell cot', 0.28), P('church, church building', 0.21), P('monastery', 0.21), P('castle', 0.08)]).result).toBe('unsure')
    expect(judgePhoto('mosque', [P('church, church building', 0.71)]).result).toBe('unsure')
  })
  it('fails what the model is sure is something else', () => {
    expect(judgePhoto('mosque', [P('pizza, pizza pie', 0.6)]).result).toBe('fail')
    expect(judgePhoto('mosque', [P('web site, website, internet site, site', 0.8)]).result).toBe('fail')
    expect(judgePhoto('restaurant', [P('monitor', 0.5)]).result).toBe('fail')
    expect(judgePhoto('restaurant', [P('church, church building', 0.5)]).result).toBe('fail')
  })
  it('fails a photo that is not of a place at all', () => {
    expect(judgePhoto('mosque', [P('tabby, tabby cat', 0.55), P('tiger cat', 0.2), P('Egyptian cat', 0.1)]).result).toBe('fail')
    expect(judgePhoto('restaurant', [P('sports car, sport car', 0.7)]).result).toBe('fail')
    // not sure enough, or a building in the top 5: stays with the reviewer
    expect(judgePhoto('mosque', [P('tabby, tabby cat', 0.3), P('tiger cat', 0.2)]).result).toBe('unsure')
    expect(judgePhoto('mosque', [P('tabby, tabby cat', 0.6), P('window screen', 0.05)]).result).toBe('unsure')
  })
  it('passes a restaurant front, a meal and a menu', () => {
    expect(judgePhoto('restaurant', [P('restaurant, eating house, eating place, eatery', 0.4)]).result).toBe('pass')
    expect(judgePhoto('restaurant', [P('cheeseburger', 0.5), P('plate', 0.2)]).result).toBe('pass')
    expect(judgePhoto('restaurant', [P('menu', 0.3)]).hits).toEqual(['menu'])
  })
})

describe('what the photo says', () => {
  it('finds halal on a sign or a certificate', () => {
    expect(judgeHalalText('100% HALAL • Grill House')).toEqual({ result: 'pass', why: 'sign' })
    expect(judgeHalalText('مطعم حلال')).toMatchObject({ result: 'pass' })
    expect(judgeHalalText('', { status: 'valid' })).toEqual({ result: 'pass', why: 'certificate' })
    expect(judgeHalalText('', { status: 'expired' })).toEqual({ result: 'unsure', why: 'expired' })
    expect(judgeHalalText('Pizza Express')).toEqual({ result: 'unsure', why: 'none' })
  })
  it('recognises a mosque sign in several languages', () => {
    for (const t of ['EAST LONDON MOSQUE', 'Masjid Al-Noor', 'مسجد التقوى', 'Fatih Camii', 'Moschee']) expect(judgeMosqueText(t).result).toBe('pass')
    expect(judgeMosqueText('Corner Shop').result).toBe('unsure')
  })
})

describe('where it is', () => {
  it('passes a user or a photo close to the pin', () => {
    expect(judgeLocation({ pin: PIN, device: { lat: 51.5178, lng: -0.0650 } })).toMatchObject({ result: 'pass', photoM: null })
    expect(judgeLocation({ pin: PIN, photoGps: { lat: 51.5176, lng: -0.0655 } }).result).toBe('pass')
  })
  it('lets people add a place from elsewhere, but not with a photo taken far away', () => {
    expect(judgeLocation({ pin: PIN, device: { lat: 51.45, lng: -0.2 } }).result).toBe('unsure')
    expect(judgeLocation({ pin: PIN, photoGps: { lat: 48.85, lng: 2.35 } }).result).toBe('fail')
    expect(judgeLocation({ pin: PIN }).result).toBe('unsure')
  })
  it('finds the same kind of place already on the map', () => {
    const places = [{ id: 'a', kind: 'mosque', lat: 51.5176, lng: -0.0653 }, { id: 'b', kind: 'food', lat: 51.5175, lng: -0.0652 }, { id: 'c', kind: 'mosque', lat: 51.52, lng: -0.07 }]
    expect(nearbyDuplicates('mosque', PIN, places).map((p) => p.id)).toEqual(['a'])
    expect(nearbyDuplicates('restaurant', PIN, places).map((p) => p.id)).toEqual(['b'])
  })
  it('knows how old the photo is', () => {
    expect(photoAgeDays(new Date(2026, 10, 1), new Date(2026, 10, 28))).toBe(27)
    expect(photoAgeDays(null)).toBeNull()
  })
})

describe('the verdict', () => {
  const here = { result: 'pass' }
  it('likely: a clear photo, near the pin (and halal shown, for a restaurant)', () => {
    expect(evaluate('mosque', { photo: { result: 'pass' }, location: here, ageDays: 0 })).toMatchObject({ verdict: 'likely', canSend: true })
    expect(evaluate('restaurant', { photo: { result: 'pass' }, halal: { result: 'pass' }, location: here, ageDays: 0 }).verdict).toBe('likely')
  })
  it('a restaurant photo without any halal sign goes to review as unsure', () => {
    expect(evaluate('restaurant', { photo: { result: 'pass' }, halal: { result: 'unsure' }, location: here }).verdict).toBe('unsure')
  })
  it('a mosque sign makes up for an unclear photo', () => {
    expect(evaluate('mosque', { photo: { result: 'unsure' }, sign: { result: 'pass' }, location: here, ageDays: 1 }).verdict).toBe('likely')
  })
  it('a photo of something else cannot be sent', () => {
    expect(evaluate('mosque', { photo: { result: 'fail' }, location: here })).toMatchObject({ verdict: 'unlikely', canSend: false })
  })
  it('a photo taken far away is flagged but can still go to review', () => {
    expect(evaluate('mosque', { photo: { result: 'pass' }, location: { result: 'fail' } })).toMatchObject({ verdict: 'unlikely', canSend: true })
  })
})

/* a minimal JPEG with an EXIF block: IFD0 -> Exif IFD (DateTimeOriginal) and GPS IFD (51°31'3"N, 0°3'54.72"W) */
function jpegWithExif() {
  const b = [], u16 = (n) => b.push(n & 255, (n >> 8) & 255), u32 = (n) => { u16(n & 0xffff); u16(n >>> 16) }
  // TIFF header, little endian, IFD0 at 8
  b.push(0x49, 0x49); u16(42); u32(8)
  // IFD0 (2 entries) at 8: ExifIFD -> 38, GPS IFD -> 76
  u16(2); u16(0x8769); u16(4); u32(1); u32(38); u16(0x8825); u16(4); u32(1); u32(76); u32(0)
  // Exif IFD at 38 (1 entry): DateTimeOriginal ascii(20) at 56
  u16(1); u16(0x9003); u16(2); u32(20); u32(56); u32(0)
  for (const ch of '2026:11:20 09:15:00\0') b.push(ch.charCodeAt(0))
  // GPS IFD at 76 (4 entries): 1 LatRef, 2 Lat (rational x3 at 130), 3 LngRef, 4 Lng (at 154)
  u16(4)
  u16(1); u16(2); u32(2); b.push(78, 0, 0, 0)
  u16(2); u16(5); u32(3); u32(130)
  u16(3); u16(2); u32(2); b.push(87, 0, 0, 0)
  u16(4); u16(5); u32(3); u32(154)
  u32(0)
  for (const [n, d] of [[51, 1], [31, 1], [3, 1], [0, 1], [3, 1], [5472, 100]]) { u32(n); u32(d) }
  const tiff = Uint8Array.from(b)
  const app1 = [0xff, 0xe1, 0, 0, 0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]
  const len = app1.length - 2
  app1[2] = len >> 8; app1[3] = len & 255
  return Uint8Array.from([0xff, 0xd8, ...app1, 0xff, 0xd9]).buffer
}

describe('reading the photo’s own data (EXIF)', () => {
  it('finds where and when the photo was taken', () => {
    const { gps, taken } = readExif(jpegWithExif())
    expect(gps.lat).toBeCloseTo(51.5175, 4)
    expect(gps.lng).toBeCloseTo(-0.0652, 4)
    expect(taken).toEqual(new Date(2026, 10, 20, 9, 15, 0))
  })
  it('returns nothing for photos without EXIF or that are not JPEG', () => {
    expect(readExif(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]).buffer)).toEqual({ gps: null, taken: null })
    expect(readExif(Uint8Array.from([0x89, 0x50, 0x4e, 0x47]).buffer)).toEqual({ gps: null, taken: null })
  })
})

describe('submitting (places API client)', () => {
  const store = new Map()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) })
    vi.resetModules()
  })
  const input = { kind: 'mosque', name: 'Masjid Al-Noor', lat: 51.5, lng: -0.1, check: { verdict: 'likely' }, lang: 'en' }
  const photo = { blob: new Blob(['x'], { type: 'image/jpeg' }), thumb: 'data:,' }

  it('keeps the submission on the device when no API is set up', async () => {
    vi.stubEnv('VITE_PLACES_API', '')
    const m = await import('../src/lib/placeSubmit.js')
    const s = await m.submitPlace(input, photo)
    expect(s.status).toBe('queued')
    expect(m.loadSubmissions()).toHaveLength(1)
    expect(await m.fetchCommunityPlaces({ s: 0, w: 0, n: 1, e: 1 })).toEqual([])
  })
  it('sends to the API: photo and data as a form, then tracks the review', async () => {
    vi.stubEnv('VITE_PLACES_API', 'https://api.test/')
    const m = await import('../src/lib/placeSubmit.js')
    const calls = []
    const fetchImpl = vi.fn(async (url, init) => {
      calls.push([url, init])
      if (init?.method === 'POST') return { ok: true, json: async () => ({ id: 'srv1', status: 'pending' }) }
      return { ok: true, json: async () => ({ id: 'srv1', status: 'approved', placeId: 'pl9' }) }
    })
    const s = await m.submitPlace(input, photo, { fetchImpl })
    expect(s).toMatchObject({ status: 'pending', remoteId: 'srv1' })
    const [url, init] = calls[0]
    expect(url).toBe('https://api.test/v1/places/submissions')
    const data = JSON.parse(init.body.get('data'))
    expect(data).toMatchObject({ kind: 'mosque', name: 'Masjid Al-Noor', lat: 51.5, halal: null, clientCheck: { verdict: 'likely' } })
    expect(init.body.get('photo')).toBeTruthy()
    const list = await m.syncSubmissions({ fetchImpl })
    expect(list[0]).toMatchObject({ status: 'approved', placeId: 'pl9' })
    expect(calls[1][0]).toBe('https://api.test/v1/places/submissions/srv1')
  })
  it('keeps it queued when the server cannot be reached', async () => {
    vi.stubEnv('VITE_PLACES_API', 'https://api.test')
    const m = await import('../src/lib/placeSubmit.js')
    const s = await m.submitPlace(input, photo, { fetchImpl: async () => { throw new TypeError('offline') } })
    expect(s.status).toBe('queued')
  })
  it('shapes approved community places like the map’s own', async () => {
    vi.stubEnv('VITE_PLACES_API', 'https://api.test')
    const m = await import('../src/lib/placeSubmit.js')
    const rows = [{ id: 7, kind: 'restaurant', name: 'Noor Grill', lat: 51.5, lng: -0.1, halal: 'only', photoUrl: 'https://api.test/p/7.jpg' }, { id: 8, kind: 'mosque', lat: 'x' }]
    const got = await m.fetchCommunityPlaces({ s: 51, w: -1, n: 52, e: 0 }, { fetchImpl: async (u) => ({ ok: true, json: async () => rows, url: u }) })
    expect(got).toEqual([expect.objectContaining({ id: 'community/7', kind: 'food', halal: 'only', community: true, photo: 'https://api.test/p/7.jpg' })])
  })
})
