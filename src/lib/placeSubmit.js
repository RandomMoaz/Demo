// Places added by users: send them to the places API (see docs/places-api.md), or keep them on the device until the
// API is set up (VITE_PLACES_API). Photos wait in IndexedDB; the list of submissions lives in localStorage.
// The user's own position is never sent — only how far they were from the pin.

const API = (import.meta.env?.VITE_PLACES_API || '').replace(/\/+$/, '')
export const apiReady = () => !!API
const KEY = 'mc_place_submissions_v1'
const DB = 'mc_place_photos', STORE = 'photos'

/* ---------- photos in IndexedDB ---------- */
function db() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('no indexeddb')); return }
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
async function idb(mode, fn) {
  const d = await db()
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode)
    const req = fn(tx.objectStore(STORE))
    tx.oncomplete = () => resolve(req?.result)
    tx.onerror = () => reject(tx.error)
  })
}
const putPhoto = (id, blob) => idb('readwrite', (s) => s.put(blob, id)).catch(() => null)
const getPhoto = (id) => idb('readonly', (s) => s.get(id)).catch(() => null)
const dropPhoto = (id) => idb('readwrite', (s) => s.delete(id)).catch(() => null)

/* ---------- the list of my submissions ---------- */
export function loadSubmissions() {
  try { const v = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(v) ? v : [] } catch { return [] }
}
function saveSubmissions(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(-50))) } catch { /* storage full */ }
}
function patch(localId, change) {
  const list = loadSubmissions().map((s) => (s.localId === localId ? { ...s, ...change } : s))
  saveSubmissions(list)
  return list
}

/** Resize to at most `max` px as JPEG (drops EXIF: no hidden GPS or device data leaves the phone). */
export async function preparePhoto(file, max = 1600, quality = 0.85) {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale)
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close?.()
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', quality))
  // a small preview for the "My submissions" list
  const t = document.createElement('canvas')
  const ts = 96 / Math.max(c.width, c.height)
  t.width = Math.round(c.width * ts); t.height = Math.round(c.height * ts)
  t.getContext('2d').drawImage(c, 0, 0, t.width, t.height)
  return { blob, thumb: t.toDataURL('image/jpeg', 0.7), width: c.width, height: c.height }
}

/** The JSON part of a submission, exactly as docs/places-api.md describes it. */
export function submissionBody(s) {
  return {
    clientId: s.localId,
    kind: s.kind, // 'mosque' | 'restaurant'
    name: s.name,
    lat: s.lat, lng: s.lng,
    address: s.address || null,
    halal: s.kind === 'restaurant' ? s.halal : null, // 'only' | 'yes' | 'limited'
    cuisine: s.cuisine || null,
    note: s.note || null,
    duplicateOf: s.duplicateOf || null,
    clientCheck: s.check, // what the phone saw: verdict, checks, labels, distances, halal text
    lang: s.lang,
    createdAt: new Date(s.createdAt).toISOString(),
  }
}

async function send(s, blob, fetchImpl = fetch) {
  const form = new FormData()
  form.append('photo', blob, `${s.localId}.jpg`)
  form.append('data', JSON.stringify(submissionBody(s)))
  const res = await fetchImpl(`${API}/v1/places/submissions`, { method: 'POST', body: form })
  if (!res.ok) throw Object.assign(new Error(`status ${res.status}`), { status: res.status })
  return res.json() // { id, status: 'pending' | 'rejected', reason? }
}

/**
 * Save a new submission; send it now if the API is set up and reachable, otherwise keep it queued on the device.
 * Returns the stored submission ({ status: 'queued' | 'pending' | 'rejected' | 'approved' }).
 */
export async function submitPlace(input, photo, { fetchImpl = fetch } = {}) {
  const s = { ...input, localId: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, createdAt: Date.now(), status: 'queued', thumb: photo.thumb }
  saveSubmissions([...loadSubmissions(), s])
  await putPhoto(s.localId, photo.blob)
  if (!API) return s
  try {
    const r = await send(s, photo.blob, fetchImpl)
    await dropPhoto(s.localId)
    return patch(s.localId, { status: r.status || 'pending', remoteId: r.id, reason: r.reason || null }).find((x) => x.localId === s.localId)
  } catch {
    return s // offline or server trouble: stays queued and is sent by syncSubmissions()
  }
}

/** Send what is queued and refresh the status of what is under review. Returns the updated list. */
export async function syncSubmissions({ fetchImpl = fetch } = {}) {
  if (!API) return loadSubmissions()
  for (const s of loadSubmissions()) {
    try {
      if (s.status === 'queued') {
        const blob = await getPhoto(s.localId)
        if (!blob) continue
        const r = await send(s, blob, fetchImpl)
        await dropPhoto(s.localId)
        patch(s.localId, { status: r.status || 'pending', remoteId: r.id, reason: r.reason || null })
      } else if (s.status === 'pending' && s.remoteId) {
        const res = await fetchImpl(`${API}/v1/places/submissions/${encodeURIComponent(s.remoteId)}`)
        if (res.ok) { const r = await res.json(); patch(s.localId, { status: r.status, reason: r.reason || null, placeId: r.placeId || null }) }
      }
    } catch { /* try again next time */ }
  }
  return loadSubmissions()
}

export async function removeSubmission(localId) {
  saveSubmissions(loadSubmissions().filter((s) => s.localId !== localId))
  await dropPhoto(localId)
  return loadSubmissions()
}

/** Approved places from the community in a box, shaped like the map's other places. [] without the API. */
export async function fetchCommunityPlaces(box, { lang = 'en', signal, fetchImpl = fetch } = {}) {
  if (!API) return []
  try {
    const res = await fetchImpl(`${API}/v1/places?bbox=${[box.s, box.w, box.n, box.e].map((v) => v.toFixed(5)).join(',')}&lang=${lang}`, { signal })
    if (!res.ok) return []
    const rows = await res.json()
    return (Array.isArray(rows) ? rows : []).filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng)).map((r) => ({
      id: `community/${r.id}`, kind: r.kind === 'restaurant' ? 'food' : 'mosque', lat: r.lat, lng: r.lng,
      name: r.name || '', local: '', halal: r.kind === 'restaurant' ? (r.halal || 'yes') : null, type: r.kind === 'restaurant' ? 'restaurant' : null,
      denom: null, cuisine: r.cuisine ? [r.cuisine] : [], address: r.address || '', hours: '', phone: '', website: '', email: '', features: [],
      community: true, photo: r.photoUrl || null, reviewedAt: r.reviewedAt || null,
    }))
  } catch { return [] }
}
