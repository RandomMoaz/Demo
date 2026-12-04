import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, create } from 'react-test-renderer'
import { AppProvider } from '../src/context/AppContext.jsx'

const trackerState = vi.hoisted(() => ({ callbacks: null, stop: null }))
vi.mock('../src/lib/poseTracker', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    createPoseTracker: vi.fn((_video, callbacks) => {
      trackerState.callbacks = callbacks
      trackerState.stop = vi.fn()
      return { stop: trackerState.stop }
    }),
  }
})

import { Salah } from '../src/screens/Features.jsx'

function makeStream() {
  const track = { stop: vi.fn() }
  const stream = { getTracks: () => [track] }
  return { track, stream }
}

const standingPoint = (x, y) => ({ x, y, z: 0, visibility: 0.99, presence: 0.99 })

function standingLandmarks() {
  const points = Array.from({ length: 33 }, () => standingPoint(0.5, 0.1))
  const set = (index, x, y) => { points[index] = standingPoint(x, y) }
  set(0, 0.50, 0.05)
  set(7, 0.46, 0.07); set(8, 0.54, 0.07)
  set(11, 0.44, 0.20); set(12, 0.56, 0.20)
  set(13, 0.42, 0.35); set(14, 0.58, 0.35)
  set(15, 0.41, 0.50); set(16, 0.59, 0.50)
  set(23, 0.46, 0.50); set(24, 0.54, 0.50)
  set(25, 0.46, 0.72); set(26, 0.54, 0.72)
  set(27, 0.46, 0.94); set(28, 0.54, 0.94)
  set(29, 0.46, 0.96); set(30, 0.54, 0.96)
  set(31, 0.45, 0.98); set(32, 0.55, 0.98)
  return points
}

function frameResult(id, timestamp) {
  return {
    id,
    poses: [standingLandmarks()],
    width: 640,
    height: 480,
    timestamp,
    durationMs: 12,
    frameTiming: { tMs: timestamp, mediaTimeMs: timestamp, source: 'rvfc', workerTimestampMs: timestamp, callbackTimeMs: timestamp },
  }
}

async function renderAndStart() {
  const { track, stream } = makeStream()
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) } })
  vi.stubGlobal('window', { isSecureContext: true, devicePixelRatio: 1 })
  const video = { play: vi.fn().mockResolvedValue(undefined), srcObject: null, videoWidth: 640, videoHeight: 480 }
  let root
  await act(async () => {
    root = create(<AppProvider><Salah /></AppProvider>, {
      createNodeMock: (element) => element.type === 'video' ? video : null,
    })
  })
  const start = root.root.findAllByType('button').find((button) => button.props.className === 'btn block')
  await act(async () => { start.props.onClick(); await Promise.resolve(); await Promise.resolve() })
  expect(trackerState.callbacks).toBeTruthy()
  return { root, track }
}

const renderedText = (root) => JSON.stringify(root.toJSON())

afterEach(() => {
  trackerState.callbacks = null
  trackerState.stop = null
  vi.unstubAllGlobals()
})

describe('Resolver-state diagnostics display (M4, D6-11 Option 1)', () => {
  it('renders the exact neutral state while no integration exists', async () => {
    const { root } = await renderAndStart()
    const text = renderedText(root)
    expect(text).toContain('Resolver state: not available yet')
    expect(text).not.toContain('Resolver termination')
    expect(text).not.toContain('Last trusted input index')
    await act(async () => root.unmount())
  })

  it('renders termination, integrity, flags, and the trusted index from integration.m1', async () => {
    const { root } = await renderAndStart()
    await act(async () => trackerState.callbacks.onResult(frameResult(1, 100)))
    await act(async () => trackerState.callbacks.onResult(frameResult(2, 200)))
    await act(async () => trackerState.callbacks.onResult(frameResult(3, 300)))
    const text = renderedText(root)
    expect(text).toContain('Resolver termination')
    expect(text).toContain('UNVERIFIED')
    expect(text).toContain('Resolver integrity')
    expect(text).toContain('TRUSTED')
    expect(text).toContain('Resolver flags')
    expect(text).toContain('JOURNAL_TRUNCATED_OR_OPEN')
    expect(text).toContain('Last trusted input index')
    expect(text).toContain('2')
    expect(text).toContain('-1 means no record has been reconciled yet.')
    expect(text).not.toContain('Resolver state: not available yet')
    await act(async () => root.unmount())
  })

  it('keeps the WP3 user-facing live panel content and wording unchanged', async () => {
    const { root } = await renderAndStart()
    await act(async () => trackerState.callbacks.onResult(frameResult(1, 100)))
    await act(async () => trackerState.callbacks.onResult(frameResult(2, 200)))
    await act(async () => trackerState.callbacks.onResult(frameResult(3, 300)))
    const text = renderedText(root)
    expect(text).toContain("Rak'ah 1 — expecting: RUKU")
    expect(text).toContain("Recorded rak'ahs: ")
    expect(text).toContain('sequence-consistent: ')
    expect(text).toContain('Session in progress — the result is assessed when the session ends.')
    expect(text).toContain('Tasleem detection is not available in this build, so a completed prayer cannot be confirmed.')
    await act(async () => root.unmount())
  })

  it('renders lastTrustedInputIndex -1 as-is after finalizing an empty session', async () => {
    const { root } = await renderAndStart()
    // A result without an id produces no Phase 5 record (the adapter ignores
    // it), but still records a recognition-history entry, which keeps the
    // diagnostics panel mounted after the camera stops.
    await act(async () => trackerState.callbacks.onResult({ poses: [], width: 640, height: 480, timestamp: 100 }))
    const stop = root.root.findAllByType('button').find((button) => button.props.className === 'btn block' && button.children.includes('Stop camera'))
    expect(stop).toBeTruthy()
    await act(async () => { stop.props.onClick(); await Promise.resolve(); await Promise.resolve() })
    const text = renderedText(root)
    expect(text).toContain('Resolver termination')
    expect(text).toContain('FINALIZED')
    expect(text).toContain('Resolver flags')
    expect(text).toContain('none')
    expect(text).toContain('Last trusted input index')
    expect(text).toContain('-1')
    expect(text).toContain('-1 means no record has been reconciled yet.')
    expect(text).toContain('Session result (sequence assessment only): INCOMPLETE')
    await act(async () => root.unmount())
  })
})
