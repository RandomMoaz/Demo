// Copy the Arabic text and English meaning of the daily ayat from the Mushaf data, so the Home card does not have to
// load the whole Qur'an (2 MB). Run after changing src/lib/dailyAyat.js:
//   node scripts/daily-ayat-text.mjs
// Writes src/assets/dailyAyat.json: { "94:5": { s, a, name, ename, v, en } }. tests/dailyAyah.test.js checks it.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const { DAILY_AYAT } = await import(pathToFileURL(path.join(app, 'src/lib/dailyAyat.js')))
const quran = JSON.parse(fs.readFileSync(path.join(app, 'src/assets/quran.json'), 'utf8'))

const out = {}
for (const { key } of DAILY_AYAT) {
  const [s, a] = key.split(':').map(Number)
  const surah = quran[s]
  const row = surah?.v.find((v) => v[0] === a)
  if (!row) { console.error(`no ayah ${key} in quran.json`); process.exit(1) }
  out[key] = { s, a, name: surah.n, ename: surah.e, v: row[1].trim(), en: row[2] || '' }
}
fs.writeFileSync(path.join(app, 'src/assets/dailyAyat.json'), JSON.stringify(out, null, 1) + '\n')
console.log(`wrote ${Object.keys(out).length} ayat to src/assets/dailyAyat.json`)
