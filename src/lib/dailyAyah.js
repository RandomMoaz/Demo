// Ayah of the day: which ayah is shown on which day (the same for everyone, so it can be shared), the reader's
// reflections and saved ayat (on this device only), and the meaning and tafsir from the Quran.com API.
import { DAILY_AYAT, THEMES } from './dailyAyat.js'
import TEXT from '../assets/dailyAyat.json'

const DAY = 86400000
/** Days since 1970 for the reader's local date (DST-proof). */
export const dayNumber = (d = new Date()) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY)
export const dateOf = (n) => { const u = new Date(n * DAY); return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate()) }

/** An ayah with its text: { key, theme, lesson, act, s, a, name, ename, v, en }. */
export const withText = (entry) => (entry ? { ...entry, ...TEXT[entry.key] } : null)
export const byKey = (key) => withText(DAILY_AYAT.find((x) => x.key === key))

// A fixed order, shuffled once with a fixed seed: every ayah comes once before any comes again, and two days in a
// row never share a theme.
function seeded(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
export function dailyOrder(list = DAILY_AYAT, seed = 1447) {
  const rnd = seeded(seed)
  const pool = list.map((_, i) => i)
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]] }
  // spread the themes: take the next one whose theme differs from the one before (and, at the end, from the first)
  const out = []
  while (pool.length) {
    const prev = out.length ? list[out[out.length - 1]].theme : null
    let k = pool.findIndex((i) => list[i].theme !== prev && (pool.length > 1 || !out.length || list[i].theme !== list[out[0]].theme))
    if (k < 0) k = 0
    out.push(pool.splice(k, 1)[0])
  }
  return out
}
const ORDER = dailyOrder()

/** The ayah of a given day. */
export function ayahOfDay(date = new Date()) {
  const n = dayNumber(date)
  return { ...withText(DAILY_AYAT[ORDER[((n % ORDER.length) + ORDER.length) % ORDER.length]]), day: n }
}

/** The ayat of the days before, most recent first: [{ day, date, ayah }]. */
export function pastDays(count = 7, date = new Date()) {
  const n = dayNumber(date)
  return Array.from({ length: count }, (_, i) => ({ day: n - 1 - i, date: dateOf(n - 1 - i), ayah: ayahOfDay(dateOf(n - 1 - i)) }))
}

/** An ayah for a feeling: the ayat of a theme in turn (`turn` = how many times "another" was pressed). */
export function forTheme(theme, turn = 0, notKey = null) {
  const list = DAILY_AYAT.filter((x) => x.theme === theme)
  if (!list.length) return null
  const pick = list.filter((x) => x.key !== notKey)
  const from = pick.length ? pick : list
  return withText(from[turn % from.length])
}
export const themes = () => THEMES.filter((t) => DAILY_AYAT.some((x) => x.theme === t))

/* ---------- the reader's own: reflected days, saved ayat, last seen day (this device only) ---------- */
const KEY = 'mc_ayah_v1'
const blank = () => ({ reflected: [], saved: [], seen: null })
export function loadMine() {
  try { const v = JSON.parse(localStorage.getItem(KEY)); return v && Array.isArray(v.reflected) ? { ...blank(), ...v } : blank() } catch { return blank() }
}
function saveMine(m) { try { localStorage.setItem(KEY, JSON.stringify(m)) } catch { /* private mode */ } return m }

/** Mark (or unmark) a day as reflected on. */
export function toggleReflected(day, mine = loadMine()) {
  const has = mine.reflected.includes(day)
  return saveMine({ ...mine, reflected: has ? mine.reflected.filter((d) => d !== day) : [...mine.reflected, day].sort((a, b) => a - b).slice(-400) })
}
export function toggleSaved(key, mine = loadMine()) {
  const has = mine.saved.includes(key)
  return saveMine({ ...mine, saved: has ? mine.saved.filter((k) => k !== key) : [key, ...mine.saved] })
}
export const markSeen = (day, mine = loadMine()) => (mine.seen === day ? mine : saveMine({ ...mine, seen: day }))

/** Days in a row with a reflection, ending today (or yesterday, so the streak is not lost before today's). */
export function streak(reflected, today = dayNumber()) {
  const set = new Set(reflected)
  let d = set.has(today) ? today : today - 1
  let n = 0
  while (set.has(d)) { n++; d-- }
  return n
}

/* ---------- meaning and tafsir from the Quran.com API (open, cached by the browser; kept here too) ---------- */
const API = 'https://api.quran.com/api/v4'
// well-known translations of the meaning, per app language (English comes with the app, Arabic needs none)
export const TRANSLATIONS = {
  de: { id: 27, name: 'Bubenheim & Elyas' },
  fr: { id: 31, name: 'Muhammad Hamidullah' },
  es: { id: 83, name: 'Isa García' },
  ja: { id: 35, name: '三田了一 (Ryoichi Mita)' },
}
export const TAFSIRS = {
  ar: { id: 16, name: 'التفسير الميسر', slug: 'ar-tafsir-muyassar', lang: 'ar' },
  en: { id: 169, name: 'Ibn Kathir (abridged)', slug: 'en-tafisr-ibn-kathir', lang: 'en' },
}

const ENT = { '&amp;': '&', '&quot;': '"', '&#39;': "'", '&lt;': '<', '&gt;': '>', '&nbsp;': ' ' }
/** Quran.com text without footnote numbers and HTML, paragraphs kept as blank lines. */
export function plainText(html) {
  return String(html || '')
    .replace(/<sup[^>]*>.*?<\/sup>/gis, '')
    .replace(/<\/(p|h\d|div)>|<br\s*\/?>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&[a-z#0-9]+;/gi, (m) => ENT[m] ?? m)
    .replace(/([a-z][,;:])(?=[A-Za-z])/g, '$1 ') // "them,when" in the source
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n\s*(\n\s*)*/g, '\n\n')
    .trim()
}
/** At most `max` characters, cut at the end of a paragraph or sentence. */
export function clip(text, max = 1200) {
  if (text.length <= max) return { text, more: false }
  const cut = text.slice(0, max)
  const at = Math.max(cut.lastIndexOf('\n\n'), cut.lastIndexOf('. '), cut.lastIndexOf('。'), cut.lastIndexOf('۔'))
  return { text: (at > max * 0.5 ? cut.slice(0, at + 1) : cut).trim() + ' …', more: true }
}

const TR_KEY = 'mc_ayah_tr_v1'
const readCache = () => { try { return JSON.parse(localStorage.getItem(TR_KEY)) || {} } catch { return {} } }

/**
 * The meaning in the reader's language: { text, source } — English from the app, other languages from Quran.com
 * (falls back to English when offline). null for Arabic, which needs no translation.
 */
export async function loadMeaning(ayah, lang, { fetchImpl = fetch } = {}) {
  if (lang === 'ar') return null
  const en = { text: ayah.en, source: 'Saheeh International', lang: 'en' }
  const tr = TRANSLATIONS[lang]
  if (!tr) return en
  const cache = readCache()
  const id = `${lang}:${ayah.key}`
  if (cache[id]) return { text: cache[id], source: tr.name, lang }
  try {
    const res = await fetchImpl(`${API}/verses/by_key/${ayah.key}?translations=${tr.id}&fields=text_uthmani`)
    if (!res.ok) return en
    const data = await res.json()
    const text = plainText(data?.verse?.translations?.find((x) => x.resource_id === tr.id)?.text)
    if (!text) return en
    const keep = Object.fromEntries(Object.entries({ ...cache, [id]: text }).slice(-120))
    try { localStorage.setItem(TR_KEY, JSON.stringify(keep)) } catch { /* full */ }
    return { text, source: tr.name, lang }
  } catch { return en }
}

/** A short tafsir: Arabic readers get al-Muyassar, everyone else Ibn Kathir in English. null when offline. */
export async function loadTafsir(ayah, lang, { fetchImpl = fetch } = {}) {
  const t = lang === 'ar' ? TAFSIRS.ar : TAFSIRS.en
  try {
    const res = await fetchImpl(`${API}/tafsirs/${t.id}/by_ayah/${ayah.key}`)
    if (!res.ok) return null
    const data = await res.json()
    const full = plainText(data?.tafsir?.text)
    if (!full) return null
    const { text, more } = clip(full, lang === 'ar' ? 900 : 1400)
    return { text, more, source: t.name, lang: t.lang, url: `https://quran.com/${ayah.key}/tafsirs/${t.slug}` }
  } catch { return null }
}

/** What is shared: the ayah, where it is, its meaning and the lesson. */
export function shareText(ayah, { lang, meaning, lesson, label }) {
  const ref = lang === 'ar' ? `﴿${ayah.v}﴾ [${ayah.name}: ${ayah.a}]` : `﴿${ayah.v}﴾\n${ayah.ename} ${ayah.key}`
  return [label, ref, meaning?.text ? `“${meaning.text}”` : '', lesson].filter(Boolean).join('\n\n')
}
