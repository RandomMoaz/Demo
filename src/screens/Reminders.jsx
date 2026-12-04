// Alarms & reminders: prayer alarms, other alarms and special-day reminders in one section.
// Top: the next prayer and one "Coming up" list across both. Below: a tab for each kind, and one place to allow alerts.
import { useState, useEffect, useMemo } from 'react'
import { useApp } from '../context/AppContext'
import { fmtTime, prayerTimes, nextPrayer } from '../lib/prayerTimes'
import { formatDuration } from '../lib/route'
import { notifyStatus, askNotifyPermission } from '../lib/notify'
import { getLocation, saveLocation } from '../lib/location'
import { useAlarms, updateAlarm, savePrayerAlarm, cancelSnooze, unlockAudio, whereFor, prayerName, localeOf, PRAYERS, MAKKAH } from '../lib/alarms'
import { upcoming } from '../lib/events'
import { pick } from '../lib/data'
import { comingUp, counts, dayOffset } from '../lib/reminders'
import { AlarmPanel, alarmText } from './AlarmScreen'
import { EventsPanel, Bell, readRemind, writeRemind, remindDefaults } from './Events'
import './reminders.css'

const TXT = {
  en: {
    h1: 'Alarms & reminders', h2: 'Prayers, alarms and special days in one place', up: 'Coming up',
    tabAlarms: 'Prayers & alarms', tabDays: 'Special days', on: (n) => `${n} on`,
    empty: 'Nothing is set yet. Start with one tap:', allPrayers: 'Turn on all 5 prayer alarms', allDays: 'Remind me of special days',
    prayerAlarm: 'Prayer alarm', alarm: 'Alarm', reminder: 'Reminder', snoozed: 'Snoozed', cancel: 'Cancel',
    alertsAsk: 'Allow alerts so alarms and reminders reach you in other tabs.', alertsAllow: 'Allow alerts',
    alertsOn: 'Alerts are on', alertsBlocked: 'Alerts are blocked in your browser settings.',
    openNote: 'Alarms ring while this app is open in your browser.',
  },
  ar: {
    h1: 'المنبّهات والتذكيرات', h2: 'الصلوات والمنبّهات والأيام الفاضلة في مكان واحد', up: 'القادم',
    tabAlarms: 'الصلوات والمنبّهات', tabDays: 'الأيام الفاضلة', on: (n) => `${n} مفعّل`,
    empty: 'لم تضبط شيئًا بعد. ابدأ بلمسة واحدة:', allPrayers: 'فعّل منبّهات الصلوات الخمس', allDays: 'ذكّرني بالأيام الفاضلة',
    prayerAlarm: 'منبّه صلاة', alarm: 'منبّه', reminder: 'تذكير', snoozed: 'مؤجَّل', cancel: 'إلغاء',
    alertsAsk: 'اسمح بالتنبيهات لتصلك المنبّهات والتذكيرات في التبويبات الأخرى.', alertsAllow: 'اسمح بالتنبيهات',
    alertsOn: 'التنبيهات مفعّلة', alertsBlocked: 'التنبيهات محظورة في إعدادات المتصفح.',
    openNote: 'ترنّ المنبّهات ما دام التطبيق مفتوحًا في المتصفح.',
  },
  de: {
    h1: 'Wecker & Erinnerungen', h2: 'Gebete, Wecker und besondere Tage an einem Ort', up: 'Als Nächstes',
    tabAlarms: 'Gebete & Wecker', tabDays: 'Besondere Tage', on: (n) => `${n} an`,
    empty: 'Noch nichts eingestellt. Starte mit einem Tipp:', allPrayers: 'Alle 5 Gebetswecker einschalten', allDays: 'An besondere Tage erinnern',
    prayerAlarm: 'Gebetswecker', alarm: 'Wecker', reminder: 'Erinnerung', snoozed: 'Schlummert', cancel: 'Abbrechen',
    alertsAsk: 'Erlaube Benachrichtigungen, damit Wecker und Erinnerungen dich auch in anderen Tabs erreichen.', alertsAllow: 'Benachrichtigungen erlauben',
    alertsOn: 'Benachrichtigungen sind an', alertsBlocked: 'Benachrichtigungen sind in deinem Browser blockiert.',
    openNote: 'Wecker klingeln, solange die App im Browser geöffnet ist.',
  },
  fr: {
    h1: 'Réveils et rappels', h2: 'Prières, réveils et jours spéciaux au même endroit', up: 'À venir',
    tabAlarms: 'Prières et réveils', tabDays: 'Jours spéciaux', on: (n) => `${n} actif${n > 1 ? 's' : ''}`,
    empty: 'Rien n’est réglé pour l’instant. Commencez en un geste :', allPrayers: 'Activer les 5 réveils de prière', allDays: 'Me rappeler les jours spéciaux',
    prayerAlarm: 'Réveil de prière', alarm: 'Réveil', reminder: 'Rappel', snoozed: 'En pause', cancel: 'Annuler',
    alertsAsk: 'Autorisez les alertes pour recevoir réveils et rappels dans les autres onglets.', alertsAllow: 'Autoriser les alertes',
    alertsOn: 'Les alertes sont activées', alertsBlocked: 'Les alertes sont bloquées dans votre navigateur.',
    openNote: 'Les réveils sonnent tant que l’application est ouverte dans le navigateur.',
  },
  es: {
    h1: 'Alarmas y recordatorios', h2: 'Oraciones, alarmas y días especiales en un solo lugar', up: 'Próximamente',
    tabAlarms: 'Oraciones y alarmas', tabDays: 'Días especiales', on: (n) => `${n} activa${n === 1 ? '' : 's'}`,
    empty: 'Aún no hay nada. Empieza con un toque:', allPrayers: 'Activar las 5 alarmas de oración', allDays: 'Recuérdame los días especiales',
    prayerAlarm: 'Alarma de oración', alarm: 'Alarma', reminder: 'Recordatorio', snoozed: 'Pospuesta', cancel: 'Cancelar',
    alertsAsk: 'Permite los avisos para que alarmas y recordatorios te lleguen en otras pestañas.', alertsAllow: 'Permitir avisos',
    alertsOn: 'Los avisos están activados', alertsBlocked: 'Los avisos están bloqueados en tu navegador.',
    openNote: 'Las alarmas suenan mientras la app esté abierta en el navegador.',
  },
  ja: {
    h1: 'アラームとリマインダー', h2: '礼拝・アラーム・特別な日をひとつに', up: 'このあと',
    tabAlarms: '礼拝とアラーム', tabDays: '特別な日', on: (n) => `${n}件オン`,
    empty: 'まだ何も設定されていません。ワンタップで始めましょう：', allPrayers: '5回の礼拝アラームをすべてオン', allDays: '特別な日をお知らせ',
    prayerAlarm: '礼拝アラーム', alarm: 'アラーム', reminder: 'リマインダー', snoozed: 'スヌーズ中', cancel: '取り消す',
    alertsAsk: '通知を許可すると、他のタブでもアラームとリマインダーが届きます。', alertsAllow: '通知を許可',
    alertsOn: '通知はオンです', alertsBlocked: 'ブラウザの設定で通知がブロックされています。',
    openNote: 'アラームはこのアプリをブラウザで開いている間に鳴ります。',
  },
}
export const remindersText = (lang) => TXT[lang] || TXT.en

const TAB_KEY = 'mc_rm_tab_v1'
const TABS = ['alarms', 'days']
const readTab = () => { try { const v = localStorage.getItem(TAB_KEY); return TABS.includes(v) ? v : 'alarms' } catch { return 'alarms' } }
const saveTab = (v) => { try { localStorage.setItem(TAB_KEY, v) } catch { /* private mode */ } }

const Back = ({ onClick }) => (
  <button className="back-ic" onClick={onClick} aria-label="back">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
  </button>
)

/** The Alarms & reminders hub. initialTab: 'alarms' | 'days' (the old Reminders screen opens on 'days'). */
export default function Reminders({ initialTab = null }) {
  const { t, lang, back, loc, setLoc } = useApp()
  const r = remindersText(lang)
  const s = alarmText(lang)
  const isAr = lang === 'ar'
  const locale = localeOf(lang)
  const { alarms, snoozed } = useAlarms()
  const where = whereFor(loc)

  const [tab, setTab] = useState(() => (TABS.includes(initialTab) ? initialTab : readTab()))
  const [remind, setRemind] = useState(readRemind)
  const [request, setRequest] = useState(null) // open an alarm's sheet in the alarms tab
  const [focus, setFocus] = useState(null) // open a special day's card in the days tab
  const [notify, setNotify] = useState(() => notifyStatus())
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const id = setInterval(() => setNow(new Date()), 20000); return () => clearInterval(id) }, [])
  useEffect(() => { writeRemind(remind) }, [remind])
  useEffect(() => { saveTab(tab) }, [tab])

  const occasions = useMemo(() => upcoming(), [now.getDate()]) // eslint-disable-line react-hooks/exhaustive-deps
  const next = useMemo(() => {
    const c = where || MAKKAH
    return nextPrayer(prayerTimes(c.lat, c.lng, now), now)
  }, [where?.lat, where?.lng, now]) // eslint-disable-line react-hooks/exhaustive-deps
  const items = comingUp({ alarms, occasions, remind, snoozed, loc, now })
  const n = counts({ alarms, occasions, remind })
  const byPrayer = Object.fromEntries(alarms.filter((a) => a.prayer).map((a) => [a.prayer, a]))
  const nextOn = !!byPrayer[next.key] && byPrayer[next.key].on !== false
  const prayersOn = PRAYERS.filter((k) => byPrayer[k] && byPrayer[k].on !== false).length

  const [locFailed, setLocFailed] = useState(false)
  function locate() {
    getLocation().then((l) => { setLoc(l); saveLocation(l); setLocFailed(false) }, () => setLocFailed(true))
  }

  function askAlerts() {
    if (notify === 'default') askNotifyPermission().then(() => setNotify(notifyStatus()), () => setNotify(notifyStatus()))
  }
  const show = (k) => { setTab(k); setRequest(null); setFocus(null) }
  const openAlarm = (req) => { show('alarms'); setRequest({ ...req, n: Date.now() }) }
  const openDay = (id) => { show('days'); setFocus({ id, n: Date.now() }) }
  const toggleDay = (id) => {
    if (!remind.has(id)) askAlerts()
    setRemind((cur) => {
      const nx = new Set(cur)
      nx.has(id) ? nx.delete(id) : nx.add(id)
      return nx
    })
  }

  function allPrayers() {
    unlockAudio()
    for (const k of PRAYERS) {
      const a = byPrayer[k]
      if (a) updateAlarm(a.id, { on: true })
      else savePrayerAlarm(k, k === 'fajr' ? { task: 'math', level: 'medium' } : {})
    }
    askAlerts()
  }
  function allDays() {
    setRemind((cur) => new Set([...cur, ...remindDefaults()]))
    askAlerts()
  }

  const weekday = (d) => new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(d)
  const whenAlarm = (d) => {
    const off = dayOffset(d, now)
    return off === 'today' ? s.inX(formatDuration((d - now) / 1000, locale)) : off === 'tomorrow' ? t.evTomorrow : weekday(d)
  }
  const whenDay = (days) => (days <= 0 ? t.evToday : days === 1 ? t.evTomorrow : t.evIn(days))

  const row = (it) => {
    if (it.type === 'day') {
      return (
        <li key={`d-${it.id}`}>
          <button type="button" className={`rm-item day${it.days <= 0 ? ' now' : ''}`} onClick={() => openDay(it.id)}>
            <span className="rm-ic" aria-hidden="true">{it.ev.ic}</span>
            <span className="rm-tx"><b>{pick(it.ev.name, lang)}</b><small>{r.reminder}</small></span>
            <span className="rm-when"><b>{whenDay(it.days)}</b></span>
          </button>
        </li>
      )
    }
    const a = it.alarm || {}
    const title = a.prayer ? prayerName(a.prayer, lang) : r.alarm
    if (it.type === 'snooze') {
      return (
        <li key="snooze">
          <div className="rm-item snooze">
            <span className="rm-ic" aria-hidden="true">💤</span>
            <span className="rm-tx"><b>{title}</b><small>{r.snoozed}</small></span>
            <span className="rm-when"><b className="latin">{fmtTime(it.when, lang)}</b><button type="button" className="rm-cancel" onClick={cancelSnooze}>{r.cancel}</button></span>
          </div>
        </li>
      )
    }
    return (
      <li key={`a-${it.id}`}>
        <button type="button" className={`rm-item alarm p-${a.prayer || 'custom'}`} onClick={() => openAlarm({ id: it.id })}>
          <span className="rm-ic" aria-hidden="true">{a.prayer ? '🕌' : '⏰'}</span>
          <span className="rm-tx"><b>{title}</b><small>{a.prayer ? r.prayerAlarm : r.alarm}</small></span>
          <span className="rm-when"><b className="latin">{fmtTime(it.when, lang)}</b><small>{whenAlarm(it.when)}</small></span>
        </button>
      </li>
    )
  }

  const onTabKey = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const other = tab === 'alarms' ? 'days' : 'alarms'
    show(other)
    document.getElementById(`rm-tab-${other}`)?.focus()
  }

  return (
    <div className="alm2" dir={t.dir}>
      <div className="feat-top">
        <Back onClick={back} />
        <div><div className="h1">{r.h1}</div><div className="h2">{r.h2}</div></div>
        <span className="ar-tag">تذكير</span>
      </div>
      <div className="feat-body alm rm">
        {/* the next prayer, and whether its alarm is on */}
        <section className={`alm-next p-${next.key}`}>
          <div className="alm-next-l">
            <span className="alm-eyebrow">{s.next}</span>
            <b>{prayerName(next.key, lang)}{!isAr && <span lang="ar"> {next.ar}</span>}</b>
            <span className="alm-next-t latin">{fmtTime(next.date, lang)} · {s.inX(formatDuration(next.ms / 1000, locale))}</span>
          </div>
          <button type="button" className={`alm-next-chip${nextOn ? ' on' : ''}`} onClick={() => openAlarm({ prayer: next.key })}>
            {nextOn ? `⏰ ${s.alarmOn}` : `＋ ${s.noAlarm}`}
          </button>
        </section>

        {/* every time on this screen depends on where the user is */}
        {where ? (
          <p className="alm-loc-ok">📍 {s.locSaved}</p>
        ) : (
          <section className="alm-warn" role="alert">
            <b>{s.warnTitle}</b>
            <p>{locFailed ? s.blocked : s.warn}</p>
            <button type="button" className="btn" onClick={locate}>📍 {s.useLoc}</button>
          </section>
        )}

        {/* one list across alarms and special days */}
        <section className="alm-card rm-up" aria-labelledby="rm-up-h">
          <h2 className="alm-h" id="rm-up-h">{r.up}</h2>
          {items.length > 0 && <ul className="rm-list">{items.map(row)}</ul>}
          {items.length === 0 && <p className="rm-empty">{r.empty}</p>}
          {(prayersOn === 0 || n.days === 0) && (
            <div className="rm-quick">
              {prayersOn === 0 && <button type="button" className="rm-chip" onClick={allPrayers}>🕌 {r.allPrayers}</button>}
              {n.days === 0 && <button type="button" className="rm-chip" onClick={allDays}><Bell on={false} /> {r.allDays}</button>}
            </div>
          )}
        </section>

        <div className="rm-tabs" role="tablist" aria-label={r.h1} onKeyDown={onTabKey}>
          {[['alarms', '⏰', r.tabAlarms, n.alarms], ['days', '📅', r.tabDays, n.days]].map(([k, ic, label, c]) => (
            <button key={k} type="button" role="tab" id={`rm-tab-${k}`} aria-controls={`rm-panel-${k}`} aria-selected={tab === k} tabIndex={tab === k ? 0 : -1}
              className={tab === k ? 'on' : ''} onClick={() => show(k)}>
              <span><span aria-hidden="true">{ic}</span> {label}</span>
              <i className={`rm-count${c > 0 ? '' : ' off'}`}>{c > 0 ? r.on(c) : '—'}</i>
            </button>
          ))}
        </div>

        <div role="tabpanel" id={`rm-panel-${tab}`} aria-labelledby={`rm-tab-${tab}`} className="rm-panel">
          {tab === 'alarms'
            ? <AlarmPanel request={request} askAlerts={askAlerts} />
            : <EventsPanel remind={remind} toggle={toggleDay} focus={focus} />}
        </div>

        {/* one place to allow alerts, for both */}
        {notify === 'default' && (
          <section className="alm-hint"><p>{r.alertsAsk}</p><button type="button" className="btn ghost" onClick={askAlerts}>{r.alertsAllow}</button></section>
        )}
        {notify === 'granted' && <p className="rm-alerts-on"><Bell on /> {r.alertsOn}</p>}
        {notify === 'denied' && <p className="alm-note">{r.alertsBlocked}</p>}
        <p className="alm-note">{r.openNote}</p>
      </div>
    </div>
  )
}
