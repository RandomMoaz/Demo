// Reciters: built in (streamed, word timings from the Quran.com API) and installed with scripts/qul/import-recitation.mjs.
import { fromQdc } from './recitation.js'

const BASE = `${import.meta.env?.BASE_URL || '/'}recitations/`
const ALL_SURAHS = Array.from({ length: 114 }, (_, i) => i + 1)

/**
 * Built-in reciters. Audio streams from QuranicAudio (the files Quran.com plays); word timings come from the Quran.com
 * API (open CORS, cached by the browser for a week). qdc = the reciter id on quran.com/reciters/<id>.
 */
export const BUILT_IN = [
  {
    slug: 'husary', qdc: 6, kind: 'surah', surahs: ALL_SURAHS, style: 'murattal',
    name: { ar: 'محمود خليل الحصري', en: 'Mahmoud Khalil Al-Husary', de: 'Mahmoud Khalil Al-Husary', fr: 'Mahmoud Khalil Al-Husary', es: 'Mahmoud Khalil Al-Husary', ja: 'マフムード・ハリール・フサリー' },
    short: { ar: 'الشيخ الحصري', en: 'Al-Husary', ja: 'フサリー' },
    source: 'Quran.com · QuranicAudio',
  },
]
export const qdcUrl = (id, surah) => `https://api.qurancdn.com/api/qdc/audio/reciters/${id}/audio_files?chapter=${surah}&segments=true`

/** A reciter's name in the reader's language (installed reciters have one name); short: the name for tight spaces. */
export function reciterName(r, lang = 'en', short = false) {
  if (!r) return ''
  const n = short && r.short ? r.short : r.name
  return typeof n === 'string' ? n : n[lang] || n.en
}

let installed = null
const cache = new Map()

async function loadInstalled(fetchImpl) {
  if (installed) return installed
  try {
    const res = await fetchImpl(`${BASE}index.json`)
    const data = res.ok ? await res.json() : []
    installed = Array.isArray(data) ? data.filter((r) => r && r.slug && Array.isArray(r.surahs)) : []
  } catch { installed = [] }
  return installed
}

/** Every reciter: installed ones first (they play offline), then the built-in ones. [{ slug, name, kind, surahs, source }] */
export async function loadReciters({ fetchImpl = fetch } = {}) {
  const own = await loadInstalled(fetchImpl)
  return [...own, ...BUILT_IN.filter((b) => !own.some((r) => r.slug === b.slug))]
}

/** One surah of a reciter, ready for the player. null if that reciter does not have it or it could not be loaded. */
export async function loadRecitation(slug, surah, { fetchImpl = fetch } = {}) {
  const key = `${slug}/${surah}`
  if (cache.has(key)) return cache.get(key)
  const own = (await loadInstalled(fetchImpl)).find((r) => r.slug === slug)
  const built = !own && BUILT_IN.find((r) => r.slug === slug)
  let file = null
  try {
    if (built) {
      if (!built.surahs.includes(+surah)) return null
      const res = await fetchImpl(qdcUrl(built.qdc, surah))
      if (!res.ok) return null // not cached: try again next time (offline, server busy)
      file = fromQdc(await res.json(), surah)
      if (!file) return null
    } else {
      const dir = `${BASE}${slug}/`
      const res = await fetchImpl(`${dir}${String(surah).padStart(3, '0')}.json`)
      if (res.ok) {
        file = await res.json()
        if (file.audio) file.audio = dir + file.audio
        for (const row of Object.values(file.ayahs || {})) if (row.audio) row.audio = dir + row.audio
      }
    }
  } catch { return null }
  cache.set(key, file)
  return file
}

/** For tests: forget what was loaded. */
export function resetReciters() { installed = null; cache.clear() }
