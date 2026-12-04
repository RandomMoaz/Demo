// On-device checks for a place a user wants to add: does the photo show a mosque / halal restaurant, is the user near
// the pin, was the photo taken there, is the place already on the map. The server and a human reviewer decide in
// the end; this catches obvious mistakes at once and tells the reviewer what the phone saw. Pure, no DOM.
import { distanceKm } from './places.js'

// ImageNet labels (MobileNet), by what they say about the photo
const LABELS = {
  mosque: { strong: ['mosque', 'prayer rug'], support: ['dome', 'palace', 'stupa'] },
  restaurant: {
    strong: ['restaurant', 'dining table', 'menu', 'plate', 'butcher shop', 'bakery', 'grocery store', 'confectionery'],
    support: ['patio', 'street sign', 'tobacco shop', 'toyshop', 'shoe shop', 'cinema', 'pizza', 'cheeseburger', 'hotdog', 'burrito', 'meat loaf',
      'carbonara', 'potpie', 'bagel', 'French loaf', 'pretzel', 'ice cream', 'espresso', 'consomme', 'hot pot', 'trifle', 'guacamole', 'mashed potato',
      'dough', 'plate rack', 'wok', 'frying pan', 'Dutch oven', 'spatula', 'cup'],
  },
}
// The model often reads a minaret as a bell cote or a church, so those never block a mosque: a reviewer decides.
const CONTRARY = {
  mosque: ['restaurant', 'dining table', 'plate', 'pizza', 'cheeseburger'],
  restaurant: ['church', 'bell cote', 'altar', 'mosque', 'prayer rug'],
}
const JUNK = ['web site', 'monitor', 'screen', 'television', 'comic book', 'book jacket', 'envelope', 'crossword puzzle', 'notebook', 'laptop', 'cellular telephone', 'desktop computer', 'jigsaw puzzle']
// Buildings, rooms and shop fronts: a photo with none of these (and nothing from the kind's own lists) is not of a place
const PLACE = ['church', 'bell cote', 'monastery', 'altar', 'castle', 'palace', 'dome', 'stupa', 'vault', 'triumphal arch', 'library', 'cinema',
  'planetarium', 'boathouse', 'barn', 'greenhouse', 'prison', 'fountain', 'obelisk', 'pedestal', 'megalith', 'cliff dwelling', 'tile roof', 'thatch',
  'water tower', 'beacon', 'picket fence', 'chain-link fence', 'sliding door', 'window screen', 'window shade', 'patio', 'street sign', 'traffic light',
  'streetcar', 'parking meter', 'mobile home', 'scoreboard', 'barbershop', 'bookshop', 'tobacco shop', 'toyshop', 'shoe shop', 'grocery store',
  'bakery', 'butcher shop', 'confectionery', 'restaurant', 'chandelier', 'throne', 'theater curtain', 'doormat', 'prayer rug', 'quilt', 'turnstile',
  'steel arch bridge', 'suspension bridge', 'pier', 'dock', 'lakeside', 'valley', 'alp', 'cliff', 'seashore']

const has = (name, list) => list.some((l) => name.toLowerCase().split(', ').some((part) => part === l.toLowerCase()))

/**
 * What the image model saw. predictions: [{ className, probability }] (top 5 from MobileNet).
 * Returns { result: 'pass' | 'unsure' | 'fail', hits: [labels], top }.
 */
export function judgePhoto(kind, predictions) {
  const list = Array.isArray(predictions) ? predictions : []
  const L = LABELS[kind]
  const strong = list.filter((p) => has(p.className, L.strong))
  const support = list.filter((p) => has(p.className, L.support))
  const top = list[0] || null
  const evidence = strong.reduce((a, p) => a + p.probability, 0) + support.reduce((a, p) => a + p.probability, 0) * 0.5
  const against = top && (has(top.className, CONTRARY[kind]) || has(top.className, JUNK)) ? top.probability : 0
  const placeLike = strong.length || support.length || list.some((p) => has(p.className, PLACE))
  let result = 'unsure'
  if (strong.some((p) => p.probability >= 0.12) || evidence >= 0.3) result = 'pass'
  else if (!strong.length && against >= 0.35) result = 'fail' // the model is fairly sure it is something else
  else if (!placeLike && top && top.probability >= 0.5) result = 'fail' // a cat, a car, a face: not a building, shop or meal
  return { result, hits: [...strong, ...support].map((p) => p.className.split(',')[0]), top: top ? top.className.split(',')[0] : null }
}

const HALAL_WORDS = /halal|حلال|ハラール|helal|halaal|hallal/i
/** Halal evidence in text read from the photo (a sign, a sticker, a certificate). */
export function judgeHalalText(text, certificate = null) {
  if (certificate && certificate.status === 'valid') return { result: 'pass', why: 'certificate' }
  if (certificate && certificate.status === 'expired') return { result: 'unsure', why: 'expired' }
  if (HALAL_WORDS.test(String(text || ''))) return { result: 'pass', why: 'sign' }
  return { result: 'unsure', why: 'none' }
}

const MOSQUE_WORDS = /mosque|masjid|masjed|musalla|musallah|islamic cent|مسجد|جامع|مصلى|مصلّى|moschee|mosquée|mezquita|モスク|cami/i
/** A sign that names a mosque or prayer room ("Masjid …", "مسجد …", "Islamic Centre"). */
export const judgeMosqueText = (text) => ({ result: MOSQUE_WORDS.test(String(text || '')) ? 'pass' : 'unsure' })

/** Is the user (or the photo) where the pin is? Distances in metres; null when unknown. */
export function judgeLocation({ pin, device = null, photoGps = null }) {
  const m = (a) => (a ? Math.round(distanceKm(pin, a) * 1000) : null)
  const deviceM = m(device), photoM = m(photoGps)
  let result = 'unsure'
  if (photoM != null) result = photoM <= 250 ? 'pass' : photoM > 2000 ? 'fail' : 'unsure'
  else if (deviceM != null) result = deviceM <= 200 ? 'pass' : 'unsure' // adding a place from home is allowed, just checked harder
  return { result, deviceM, photoM }
}

/** Places of the same kind already on the map within `radiusM` of the pin, nearest first. */
export function nearbyDuplicates(kind, pin, places, radiusM = 60) {
  return (places || [])
    .filter((p) => (kind === 'restaurant' ? p.kind === 'food' : p.kind === 'mosque'))
    .map((p) => ({ ...p, m: Math.round(distanceKm(pin, p) * 1000) }))
    .filter((p) => p.m <= radiusM)
    .sort((a, b) => a.m - b.m)
}

/** How old the photo is, from its own date (EXIF), in days; null when the photo has no date. */
export function photoAgeDays(taken, now = new Date()) {
  return taken ? Math.floor((now - taken) / 86400000) : null
}

/**
 * Put it together. Returns { verdict: 'likely' | 'unsure' | 'unlikely', checks: { photo, halal?, location, age }, canSend }.
 * A photo the model is sure shows something else cannot be sent; everything else goes to review, flagged as needed.
 */
export function evaluate(kind, { photo, halal = null, sign = null, location, ageDays = null }) {
  // a readable mosque sign makes up for a photo the model could not place (a small or unusual building)
  const photoResult = kind === 'mosque' && sign?.result === 'pass' && photo.result === 'unsure' ? 'pass' : photo.result
  photo = { ...photo, result: photoResult }
  const checks = { photo: photo.result, location: location.result }
  if (kind === 'restaurant') checks.halal = halal ? halal.result : 'unsure'
  checks.age = ageDays == null ? 'unsure' : ageDays <= 60 ? 'pass' : 'unsure'
  const results = Object.values(checks)
  let verdict = 'unsure'
  if (photo.result === 'fail' || location.result === 'fail') verdict = 'unlikely'
  else if (photo.result === 'pass' && (kind !== 'restaurant' || checks.halal === 'pass') && !results.includes('fail')) verdict = 'likely'
  return { verdict, checks, canSend: photo.result !== 'fail' }
}

/* ---------- EXIF: the photo's own GPS position and date (JPEG only) ---------- */

/** Read GPS { lat, lng } and the date taken from a JPEG's EXIF block. Returns { gps, taken } (each may be null). */
export function readExif(buffer) {
  const out = { gps: null, taken: null }
  const v = new DataView(buffer instanceof ArrayBuffer ? buffer : buffer.buffer)
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return out
  let o = 2
  while (o + 4 < v.byteLength) {
    const marker = v.getUint16(o), size = v.getUint16(o + 2)
    if (marker === 0xffe1 && v.getUint32(o + 4) === 0x45786966) return { ...out, ...readTiff(v, o + 10) } // "Exif"
    if ((marker & 0xff00) !== 0xff00) break
    o += 2 + size
  }
  return out
}

function readTiff(v, t) {
  const le = v.getUint16(t) === 0x4949
  const u16 = (p) => v.getUint16(p, le), u32 = (p) => v.getUint32(p, le)
  const res = { gps: null, taken: null }
  const ifd = (start) => {
    const n = u16(start), tags = {}
    for (let i = 0; i < n; i++) {
      const e = start + 2 + i * 12
      tags[u16(e)] = { type: u16(e + 2), count: u32(e + 4), at: e + 8 }
    }
    return tags
  }
  const ascii = (tag) => {
    const off = tag.count > 4 ? t + u32(tag.at) : tag.at
    let s = ''
    for (let i = 0; i < tag.count - 1; i++) s += String.fromCharCode(v.getUint8(off + i))
    return s
  }
  const rationals = (tag) => {
    const off = t + u32(tag.at), r = []
    for (let i = 0; i < tag.count; i++) r.push(u32(off + i * 8) / (u32(off + i * 8 + 4) || 1))
    return r
  }
  try {
    const ifd0 = ifd(t + u32(t + 4))
    if (ifd0[0x8769]) {
      const exif = ifd(t + u32(ifd0[0x8769].at))
      const d = exif[0x9003] && ascii(exif[0x9003]) // DateTimeOriginal "YYYY:MM:DD HH:MM:SS"
      const m = d && /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(d)
      if (m) res.taken = new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6])
    }
    if (ifd0[0x8825]) {
      const g = ifd(t + u32(ifd0[0x8825].at))
      if (g[2] && g[4]) {
        const dms = (r) => r[0] + r[1] / 60 + r[2] / 3600
        const ref = (tag) => String.fromCharCode(v.getUint8(tag.at))
        let lat = dms(rationals(g[2])), lng = dms(rationals(g[4]))
        if (g[1] && ref(g[1]) === 'S') lat = -lat
        if (g[3] && ref(g[3]) === 'W') lng = -lng
        if (Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng)) res.gps = { lat, lng }
      }
    }
  } catch { /* damaged EXIF: ignore */ }
  return res
}
