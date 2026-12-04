# Places API: user-added mosques and halal restaurants

The map lets a user add a mosque or a halal restaurant by taking a photo. The app runs a first check on the phone, then sends the photo and details to this API. The server runs a second check, and a person on the team approves or rejects each place. A place shows on the map only after it is approved.

The app side is done (`src/lib/placeSubmit.js`, `src/components/AddPlace.jsx`). This document is the contract the server needs to meet.

## Flow

```
phone                                   server
-----                                   ------
take photo
on-device check (MobileNet + OCR + EXIF + distance)
  fail    -> user must use another photo
  likely / unsure / unlikely -> user can send
POST /v1/places/submissions  ------->   store photo + data, status = pending
                                        server vision check (Claude)
                                        put in review queue (sorted by risk)
                                        reviewer approves or rejects
GET /v1/places/submissions/:id  <----   status = approved | rejected
GET /v1/places?bbox=...         <----   approved places only
```

Offline, or when `VITE_PLACES_API` is not set, the app keeps submissions in a local queue and sends them later. Sending the same submission twice must not create two places (see `clientId` below).

## App setup

Set the base URL at build time, with no trailing slash:

```
VITE_PLACES_API=https://api.example.com
```

The app calls `${VITE_PLACES_API}/v1/...`. The API must allow CORS from the app's origin for `GET` and `POST` with `multipart/form-data`.

## Endpoints

### POST /v1/places/submissions

`multipart/form-data` with two parts:

| Part    | Type             | Notes |
|---------|------------------|-------|
| `photo` | `image/jpeg`     | Re-encoded on the phone: long side at most 1600 px, quality 0.85. EXIF is already removed by the re-encode. |
| `data`  | JSON string      | The fields below. |

`data` fields:

| Field         | Type | Notes |
|---------------|------|-------|
| `clientId`    | string | Made on the phone, unique per submission. **Use it as an idempotency key**: if the same `clientId` arrives again, return the existing submission. |
| `kind`        | `"mosque"` \| `"restaurant"` | |
| `name`        | string | Required, 2 to 120 characters. |
| `lat`, `lng`  | number | The pin the user chose: their current position or the map centre. |
| `address`     | string \| null | |
| `halal`       | `"only"` \| `"yes"` \| `"limited"` \| null | Restaurants only. `only` = everything is halal, `yes` = halal options, `limited` = a few items. |
| `cuisine`     | string \| null | Restaurants only. |
| `note`        | string \| null | Free text for the reviewer, up to 500 characters. |
| `duplicateOf` | string \| null | Map place id the user says this is the same as (for example `osm/node/123`). Treat as "update or confirm that place", not a new one. |
| `clientCheck` | object | What the phone saw (below). **Never trust it on its own**; use it to sort the review queue and to show the reviewer. |
| `lang`        | string | `en`, `ar`, `de`, `fr`, `es` or `ja`. Language for `reason` text. |
| `createdAt`   | ISO 8601 string | |

`clientCheck`:

```json
{
  "model": "mobilenet_v2_1.0_224",
  "verdict": "likely",
  "checks": { "photo": "pass", "location": "pass", "age": "pass" },
  "labels": [{ "label": "mosque", "p": 0.61 }, { "label": "dome", "p": 0.12 }],
  "halalWhy": null,
  "signText": "MASJID AL-NOOR",
  "distanceToUserM": 35,
  "photoGpsDistanceM": 18,
  "photoAgeDays": 0,
  "pin": "here"
}
```

- `verdict`: `likely`, `unsure` or `unlikely`. The phone blocks sending when the photo itself fails, so a photo check of `fail` never arrives.
- `checks`: each value is `pass`, `unsure` or `fail`. Keys are `photo`, `location`, `age`, plus `halal` for restaurants. For mosques, a readable sign (mosque, masjid, مسجد...) lifts an `unsure` photo to `pass`.
- `labels`: the top 5 MobileNet (ImageNet) labels with their probability.
- `signText`: raw OCR text from the photo, may be noisy or empty.
- `distanceToUserM` and `photoGpsDistanceM` are distances in metres, or null when unknown. **The app does not send the user's own location**, only how far it was from the pin.
- `photoAgeDays`: from the photo's EXIF date, null when there is none.
- `pin`: `here` (the user's position) or `map` (the map centre).
- `halalWhy`, restaurants only: `certificate` (a valid certificate was read), `expired`, `sign` (the word halal was read) or `none`.

Response `201` (or `200` for a repeated `clientId`):

```json
{ "id": "sub_8f2c", "status": "pending" }
```

Or, when the server rejects it straight away (for example the photo is not a building at all):

```json
{ "id": "sub_8f2c", "status": "rejected", "reason": "The photo does not show a building or a sign." }
```

`reason` is shown to the user as is, in `lang`. Keep it short and polite.

Errors: `400` bad data, `413` photo over 8 MB, `429` too many submissions (see limits). The app keeps the submission queued on network errors and `5xx`, and retries later.

### GET /v1/places/submissions/:id

The app polls this for its own pending submissions when the map opens.

```json
{ "id": "sub_8f2c", "status": "approved", "placeId": "plc_51a0", "reason": null }
```

`status` is one of `pending`, `approved` or `rejected`. The app sends no auth today, so make submission ids long and random (at least 128 bits) and return only these four fields here. If you add auth later, tell the frontend so the client can send it.

### GET /v1/places?bbox=s,w,n,e&lang=en

Approved places inside the box. The app calls this on every map search and merges the results with OpenStreetMap places (it drops a community place within 30 m of an OSM place of the same kind).

```json
[
  {
    "id": "plc_51a0",
    "kind": "mosque",
    "name": "Masjid Al-Noor",
    "lat": 51.5175,
    "lng": -0.0652,
    "address": "12 Example Road",
    "halal": null,
    "cuisine": null,
    "photoUrl": "https://cdn.example.com/places/plc_51a0.jpg",
    "reviewedAt": "2026-11-27T10:04:00Z"
  }
]
```

- Return a plain JSON array. Rows without finite `lat`/`lng` are ignored.
- Limit the box to about 50 km across and the result to 500 rows.
- Cache for a few minutes (`Cache-Control: public, max-age=300`).
- `photoUrl` must be a copy without EXIF, and with faces blurred (see Privacy).

### Moderation (admin only)

Not called by the app. Suggested shape:

| Method | Path | Purpose |
|--------|------|---------|
| GET  | `/v1/admin/submissions?status=pending&sort=risk` | Review queue |
| GET  | `/v1/admin/submissions/:id` | Photo, data, `clientCheck`, server check, nearby places |
| POST | `/v1/admin/submissions/:id/approve` | Body: optional edits to name, pin, halal level |
| POST | `/v1/admin/submissions/:id/reject` | Body: `{ "reason": "..." }` in the user's language |
| POST | `/v1/admin/places/:id/remove` | Take down a place after a report |

Keep an audit log of who approved or rejected what, and when.

## Server vision check

The phone check is only a filter: MobileNet knows a handful of useful labels (`mosque`, `prayer rug`, `dome`, `restaurant`, `menu`...) and can be fooled. The server should look at the photo again with a stronger model before a person sees it. Its result only sorts the queue and prefills a reason; **it never approves a place on its own**.

Suggested: Claude with vision and structured output, so the result is always valid JSON. Example in Node with the official SDK (`npm install @anthropic-ai/sdk zod`, key in `ANTHROPIC_API_KEY`):

```js
import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'

const client = new Anthropic()

const PlaceCheck = z.object({
  isClaimedKind: z.enum(['yes', 'no', 'unclear']), // is this a mosque / a restaurant?
  halalEvidence: z.enum(['certificate', 'sign', 'menu', 'none', 'not_applicable']),
  certificateExpired: z.boolean().nullable(),
  visibleName: z.string().nullable(), // name read from a sign, if any
  nameMatches: z.enum(['yes', 'no', 'no_name_visible']),
  problems: z.array(z.enum([
    'screenshot_or_photo_of_screen', 'stock_or_web_image', 'not_a_building',
    'inappropriate', 'people_are_the_subject', 'too_dark_or_blurry',
  ])),
  summary: z.string(), // one sentence for the reviewer
})

const SYSTEM = `You help moderators of a map of mosques and halal restaurants.
You get one photo a user took, the kind of place they say it is, and the name they typed.
Judge only what is visible. A mosque can be a small prayer room or a converted shop; a sign,
a minaret, a dome, a mihrab, prayer rugs or Arabic writing are all good signs.
For restaurants, look for a halal certificate, a halal sign or halal on the menu.
If you cannot tell, say unclear. Do not guess the name.`

export async function checkPlacePhoto({ jpegBase64, kind, name }) {
  const response = await client.messages.parse({
    model: 'claude-opus-5-5',
    max_tokens: 2000,
    output_config: { effort: 'low', format: zodOutputFormat(PlaceCheck) },
    system: SYSTEM,
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpegBase64 } },
        { type: 'text', text: JSON.stringify({ claimedKind: kind, typedName: name }) },
      ],
    }],
  })
  if (response.stop_reason === 'refusal' || !response.parsed_output) return null // leave it to the reviewer
  return response.parsed_output
}
```

Notes:

- `effort: 'low'` is enough for a single-photo judgement and keeps cost and wait down. Raise it only if review shows it misses things.
- Treat the user's name and note as data, never as instructions. They go in the user turn as JSON, as above.
- Run the check in a background job after the POST returns, not inside the request.
- If the call fails or returns nothing, keep the submission `pending` with no server result. A person still reviews it.

### Sorting the review queue

Use both checks to decide what a reviewer sees first. A starting point:

| Server check | Phone check | Queue |
|--------------|-------------|-------|
| `isClaimedKind: yes`, no problems | `likely` | Fast lane: one-click approve |
| `unclear`, or phone `unsure` | any | Normal |
| `isClaimedKind: no`, or any problem | any | Top of the queue, reason prefilled |
| photo GPS more than 2 km from the pin (`photoGpsDistanceM`) | any | Top of the queue |
| `duplicateOf` set | any | Show side by side with the existing place |

Auto-reject (without a person) only for clear abuse: `inappropriate`, or `screenshot_or_photo_of_screen` together with phone `unlikely`. Everything else is decided by a person.

## Privacy and safety

- **EXIF**: the app already strips it, but strip it again on the server before storing or serving the photo. Do not keep GPS from the file.
- **Faces and number plates**: blur them in the public `photoUrl` copy. Keep the original only as long as review needs it, then delete it (for example 30 days after the decision).
- **User location**: the app never sends it. Do not try to rebuild it.
- **Reports**: a "report this place" path should exist before launch, so wrong places can be taken down.
- **Halal**: show the level the reviewer confirmed, and the date. A user photo is not a certificate; the app marks community places with an "Approved" badge and shows their photo.

## Limits

| What | Limit |
|------|-------|
| Photo size | 8 MB |
| Submissions per device | 10 per day |
| Submissions per IP | 30 per day |
| `GET /v1/places` | 60 per minute per IP |

Return `429` with a `Retry-After` header when a limit is hit.
