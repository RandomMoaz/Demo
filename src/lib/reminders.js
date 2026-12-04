// One timeline for the Alarms & reminders hub: alarms that will ring and special days the user asked to be reminded of.
import { nextRing } from './alarms.js'

const DAY = 86400000
const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate())

/**
 * What comes next, soonest first.
 * alarms: saved alarms; occasions: upcoming() from events.js; remind: Set of event ids with a reminder on.
 * A snoozed alarm comes first; a special day under way today sorts before anything later today.
 * Returns [{ type: 'snooze' | 'alarm' | 'day', id, when: Date, ... }].
 */
export function comingUp({ alarms = [], occasions = [], remind = new Set(), snoozed = null, loc = null, now = new Date(), days = 30, limit = 4 }) {
  const out = []
  if (snoozed && snoozed.until > now.getTime()) out.push({ type: 'snooze', id: snoozed.alarm?.id || 'snooze', when: new Date(snoozed.until), alarm: snoozed.alarm })
  for (const a of alarms) {
    const when = nextRing(a, loc, now)
    if (when && when - now <= days * DAY) out.push({ type: 'alarm', id: a.id, prayer: a.prayer || null, when, alarm: a })
  }
  const today = midnight(now)
  for (const u of occasions) {
    if (!remind.has(u.ev.id) || u.days > days || u.end < today) continue
    out.push({ type: 'day', id: u.ev.id, when: u.days <= 0 ? today : u.start, days: u.days, ev: u.ev, start: u.start, end: u.end })
  }
  out.sort((x, y) => x.when - y.when)
  const top = out.slice(0, limit)
  // daily alarms would push every special day off the list: keep the nearest one in the last place
  const firstDay = out.find((x) => x.type === 'day')
  if (firstDay && !top.includes(firstDay) && top.length === limit) top[limit - 1] = firstDay
  return top
}

/** How many alarms are on, and how many special-day reminders are on (only days that exist). */
export function counts({ alarms = [], occasions = [], remind = new Set() }) {
  return {
    alarms: alarms.filter((a) => a.on !== false).length,
    days: occasions.filter((u) => remind.has(u.ev.id)).length,
  }
}

/** "today" | "tomorrow" | a number of days from now, for a date. */
export function dayOffset(when, now = new Date()) {
  const d = Math.round((midnight(when) - midnight(now)) / DAY)
  return d <= 0 ? 'today' : d === 1 ? 'tomorrow' : d
}
