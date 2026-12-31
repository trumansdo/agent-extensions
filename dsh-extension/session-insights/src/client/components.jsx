import React, { useEffect, useRef, useState } from 'react'
import {
  API_GIT, API_GIT_BRANCHES, API_GIT_SWITCH, API_SNAPSHOT, PROJECTION_KEY,
} from '../../shared.js'
import { formatBytes, formatCount, sortInsightItems } from './format.js'
import { BranchIcon, ChevronIcon, PanelIcon } from './icons.jsx'

const COLLAPSED_STORAGE_KEY = 'dsh.sessionInsights.panelCollapsed.v3'
const GEOMETRY_STORAGE_KEY = 'dsh.sessionInsights.panelGeometry.v5'
const SECTIONS_STORAGE_KEY = 'dsh.sessionInsights.collapsedSections.v3'
const GIT_REFRESH_MS = 15_000
const PANEL_MARGIN = 8
const MIN_PANEL_WIDTH = 240
const MIN_PANEL_HEIGHT = 140
const RESIZE_DIRECTIONS = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']
const SECTION_KEYS = ['skills', 'tools', 'mcp']

function readCollapsed() {
  if (typeof window === 'undefined') return true
  try {
    const stored = window.localStorage.getItem(COLLAPSED_STORAGE_KEY)
    if (stored === '1') return true
    if (stored === '0') return false
  } catch {
    // Storage can be unavailable in hardened browser contexts.
  }
  return true
}

function rememberCollapsed(collapsed) {
  try {
    window.localStorage.setItem(COLLAPSED_STORAGE_KEY, collapsed ? '1' : '0')
  } catch {
    // Remembering the choice is optional.
  }
}

function readGeometry() {
  try {
    const raw = window.localStorage.getItem(GEOMETRY_STORAGE_KEY)
    if (raw === null) return null
    const parsed = JSON.parse(raw)
    if (
      Number.isFinite(parsed?.x)
      && Number.isFinite(parsed?.y)
      && Number.isFinite(parsed?.width)
      && Number.isFinite(parsed?.height)
      && parsed.width > 0
      && parsed.height > 0
    ) {
      return { x: parsed.x, y: parsed.y, width: parsed.width, height: parsed.height }
    }
  } catch {
    // Invalid or unavailable storage falls back to the default position.
  }
  return null
}

function rememberGeometry(geometry) {
  try {
    window.localStorage.setItem(GEOMETRY_STORAGE_KEY, JSON.stringify(geometry))
  } catch {
    // Remembering the geometry is optional.
  }
}

function readCollapsedSections() {
  try {
    const raw = window.localStorage.getItem(SECTIONS_STORAGE_KEY)
    if (raw !== null) {
      const parsed = JSON.parse(raw)
      if (parsed !== null && typeof parsed === 'object') {
        const result = {}
        for (const key of SECTION_KEYS) result[key] = parsed[key] === true
        return result
      }
    }
  } catch {
    // Invalid or unavailable storage falls back to expanded sections.
  }
  return { skills: false, tools: false, mcp: false }
}

function rememberCollapsedSections(collapsed) {
  try {
    window.localStorage.setItem(SECTIONS_STORAGE_KEY, JSON.stringify(collapsed))
  } catch {
    // Remembering the choice is optional.
  }
}

function clampNumber(value, min, max) {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

function clampGeometry(geometry) {
  const width = Math.min(geometry.width, Math.max(120, window.innerWidth - PANEL_MARGIN * 2))
  const height = Math.min(geometry.height, Math.max(100, window.innerHeight - PANEL_MARGIN * 2))
  return {
    x: Math.round(clampNumber(geometry.x, PANEL_MARGIN, window.innerWidth - width - PANEL_MARGIN)),
    y: Math.round(clampNumber(geometry.y, PANEL_MARGIN, window.innerHeight - height - PANEL_MARGIN)),
    width: Math.round(width),
    height: Math.round(height),
  }
}

function resizedGeometry(start, direction, dx, dy) {
  let { x, y, width, height } = start
  if (direction.includes('e')) {
    width = clampNumber(start.width + dx, MIN_PANEL_WIDTH, window.innerWidth - start.x - PANEL_MARGIN)
  }
  if (direction.includes('w')) {
    width = clampNumber(start.width - dx, MIN_PANEL_WIDTH, start.x + start.width - PANEL_MARGIN)
    x = start.x + start.width - width
  }
  if (direction.includes('s')) {
    height = clampNumber(start.height + dy, MIN_PANEL_HEIGHT, window.innerHeight - start.y - PANEL_MARGIN)
  }
  if (direction.includes('n')) {
    height = clampNumber(start.height - dy, MIN_PANEL_HEIGHT, start.y + start.height - PANEL_MARGIN)
    y = start.y + start.height - height
  }
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  }
}

function sizeDetail(entry, t) {
  const size = formatBytes(entry.sizeBytes)
  if (typeof entry.eventCount === 'number') {
    return t('size.detail', {
      size,
      events: t('size.events', { count: formatCount(entry.eventCount) }),
    })
  }
  return t('size.detailPlain', { size })
}

const GIT_ERROR_REASONS = new Set([
  'request-failed',
  'bad-request',
  'bad-session',
  'bad-branch',
  'session-running',
  'no-workspace',
  'not-a-repo',
  'git-unavailable',
  'git-timeout',
  'dirty-worktree',
  'branch-checked-out',
  'branch-not-found',
  'switch-failed',
])

function gitErrorMessage(reason, t) {
  return t(GIT_ERROR_REASONS.has(reason) ? `git.error.${reason}` : 'git.error.switch-failed')
}

export function SessionSizeBadge({ sessionId, useSessionSizes, t }) {
  const entry = useSessionSizes((state) => state.byId[sessionId])
  if (entry === undefined || typeof entry.sizeBytes !== 'number') return null
  const size = formatBytes(entry.sizeBytes)
  return (
    <span
      className="dsh-si-badge"
      aria-label={t('size.aria', { size })}
      data-session-insights-size=""
    >
      {size}
    </span>
  )
}

export function SessionSizeHover({ sessionId, useSessionSizes, t }) {
  const state = useSessionSizes((snapshot) => snapshot)
  const entry = state.byId[sessionId]
  if (entry === undefined || typeof entry.sizeBytes !== 'number') return null
  return (
    <div className="dsh-si-hover" data-session-insights-size-hover="">
      <span>{t('size.label')}</span>
      <span className="dsh-si-hover-value">{sizeDetail(entry, t)}</span>
    </div>
  )
}

/**
 * Renderless marker mounted by Chat-only message action slots. It owns no UI;
 * its mount/unmount lifecycle reports whether the Chat View is on screen.
 */
export function ChatPresenceMarker({ enterChat, leaveChat }) {
  useEffect(() => {
    enterChat()
    return () => { leaveChat() }
  }, [enterChat, leaveChat])
  return null
}

function itemMeta(item, t) {
  if (item.active) {
    return item.used ? t('meta.activeUsed', { count: formatCount(item.uses) }) : null
  }
  return item.used
    ? t('meta.removedUsed', { count: formatCount(item.uses) })
    : t('meta.removed')
}

function InsightSections({ insight, unavailable, t }) {
  const [collapsedSections, setCollapsedSections] = useState(readCollapsedSections)
  const sections = [
    { key: 'skills', title: t('section.skills'), items: insight?.skills ?? [] },
    { key: 'tools', title: t('section.tools'), items: insight?.tools ?? [] },
    { key: 'mcp', title: t('section.mcp'), items: insight?.mcp ?? [] },
  ]
    .map((section) => {
      const items = sortInsightItems(section.items)
      return {
        ...section,
        items,
        active: items.filter((item) => item.active).length,
      }
    })
    .filter((section) => section.items.length > 0)

  const toggleSection = (key) => {
    setCollapsedSections((previous) => {
      const next = { ...previous, [key]: !previous[key] }
      rememberCollapsedSections(next)
      return next
    })
  }

  if (insight === undefined) {
    return (
      <div className="dsh-si-empty">
        <div>{t('panel.loading')}</div>
        {unavailable && (
          <>
            <div className="dsh-si-empty-hint">{t('panel.loadingHint')}</div>
            <button
              type="button"
              className="dsh-si-retry"
              onClick={() => { window.location.reload() }}
            >
              {t('panel.reload')}
            </button>
          </>
        )}
      </div>
    )
  }
  if (sections.length === 0) {
    return <div className="dsh-si-empty">{t('panel.empty')}</div>
  }
  return sections.map((section) => {
    const folded = collapsedSections[section.key] === true
    return (
      <section className="dsh-si-section" key={section.key} aria-label={section.title}>
        <button
          type="button"
          className="dsh-si-section-head"
          onClick={() => { toggleSection(section.key) }}
          aria-expanded={!folded}
        >
          <span>{section.title}</span>
          <span className="dsh-si-section-meta">
            <span className="dsh-si-section-count">
              {t('section.count', { active: section.active, total: section.items.length })}
            </span>
            <ChevronIcon direction={folded ? 'down' : 'up'} size={10} />
          </span>
        </button>
        {!folded && (
          <ul className="dsh-si-list" role="list">
            {section.items.map((item) => {
              const meta = itemMeta(item, t)
              return (
                <li className="dsh-si-item" key={item.name} data-active={String(item.active)}>
                  <span className="dsh-si-dot" aria-hidden="true" />
                  <span className="dsh-si-item-text">
                    <span className="dsh-si-name" title={item.name}>{item.name}</span>
                    {meta !== null && <span className="dsh-si-meta">{meta}</span>}
                    {meta === null && item.active && (
                      <span className="dsh-si-visually-hidden">{t('meta.active')}</span>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    )
  })
}

function insightCounts(insight) {
  const items = [...(insight?.skills ?? []), ...(insight?.tools ?? []), ...(insight?.mcp ?? [])]
  return {
    active: items.filter((item) => item.active).length,
    used: items.filter((item) => item.used).length,
    total: items.length,
  }
}

function insightHasData(value) {
  return value !== undefined
    && ((value.tools?.length ?? 0) + (value.skills?.length ?? 0) + (value.mcp?.length ?? 0) > 0)
}

export function SessionInsightPanel({
  sessionId, useProjection, useDocumentPortal, useChatPresence, t,
}) {
  const projection = useProjection(PROJECTION_KEY)
  const Portal = useDocumentPortal()
  const chatActive = useChatPresence((state) => (state.bySession[sessionId] ?? 0) > 0)
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const [geometry, setGeometry] = useState(readGeometry)
  const [active, setActive] = useState(false)
  const [timedOut, setTimedOut] = useState(false)
  const [fallback, setFallback] = useState({ status: 'idle', value: null })
  const geometryRef = useRef(geometry)
  const floatingRef = useRef(null)
  const gestureRef = useRef(null)
  const projectionHasData = insightHasData(projection)
  const insight = projectionHasData
    ? projection
    : fallback.status === 'ready'
      ? (fallback.value ?? undefined)
      : undefined
  const hasInsight = insight !== undefined
  const positioned = geometry !== null

  const applyGeometry = (next) => {
    geometryRef.current = next
    setGeometry(next)
  }

  // Some historical Sessions can lack this unit in their projection baseline.
  // When that happens, fold the committed history on the Host instead.
  useEffect(() => {
    if (!chatActive || projectionHasData) {
      setFallback({ status: 'idle', value: null })
      return undefined
    }
    let cancelled = false
    const controller = new AbortController()
    let loaded = false
    const load = () => {
      if (!loaded) {
        loaded = true
        setFallback({ status: 'loading', value: null })
      }
      const query = `?sessionId=${encodeURIComponent(sessionId)}`
      void fetch(`${API_SNAPSHOT}${query}`, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
        headers: { accept: 'application/json' },
      }).then(async (response) => {
        const data = await response.json().catch(() => null)
        if (cancelled) return
        if (data?.available === true) setFallback({ status: 'ready', value: data.state ?? null })
        else setFallback({ status: 'error', value: null })
      }).catch(() => {
        if (!cancelled) setFallback({ status: 'error', value: null })
      })
    }
    const timer = window.setTimeout(load, 800)
    const refresh = window.setInterval(load, 15_000)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      window.clearInterval(refresh)
      controller.abort()
    }
  }, [chatActive, projectionHasData, sessionId])

  useEffect(() => {
    if (!chatActive || hasInsight) {
      setTimedOut(false)
      return undefined
    }
    const timer = window.setTimeout(() => { setTimedOut(true) }, 8000)
    return () => { window.clearTimeout(timer) }
  }, [chatActive, hasInsight])

  // Keep a dragged or resized panel inside the viewport, including after a resize.
  useEffect(() => {
    if (!positioned || !chatActive) return undefined
    const clamp = () => {
      const current = geometryRef.current
      if (current === null) return
      const next = clampGeometry(current)
      if (
        next.x !== current.x
        || next.y !== current.y
        || next.width !== current.width
        || next.height !== current.height
      ) {
        applyGeometry(next)
        rememberGeometry(next)
      }
    }
    clamp()
    let observer
    if (typeof ResizeObserver !== 'undefined' && floatingRef.current !== null) {
      observer = new ResizeObserver(clamp)
      observer.observe(floatingRef.current)
    }
    window.addEventListener('resize', clamp)
    return () => {
      window.removeEventListener('resize', clamp)
      observer?.disconnect()
    }
  }, [chatActive, collapsed, positioned])

  const toggle = () => {
    setCollapsed((previous) => {
      const next = !previous
      rememberCollapsed(next)
      return next
    })
  }

  const beginGesture = (event, direction) => {
    if (event.button !== 0) return
    if (
      direction === 'move'
      && event.target instanceof Element
      && event.target.closest('button') !== null
    ) {
      return
    }
    const element = floatingRef.current
    if (element === null) return
    const rect = element.getBoundingClientRect()
    const start = { x: rect.left, y: rect.top, width: rect.width, height: rect.height }
    applyGeometry(start)
    if (direction === 'move') {
      gestureRef.current = {
        mode: 'move',
        pointerId: event.pointerId,
        offsetX: event.clientX - rect.left,
        offsetY: event.clientY - rect.top,
        width: rect.width,
        height: rect.height,
      }
    } else {
      gestureRef.current = {
        mode: 'resize',
        direction,
        pointerId: event.pointerId,
        start,
        startX: event.clientX,
        startY: event.clientY,
      }
    }
    setActive(true)
    event.currentTarget.setPointerCapture?.(event.pointerId)
    event.preventDefault()
    event.stopPropagation()
  }

  const moveGesture = (event) => {
    const gesture = gestureRef.current
    if (gesture === null || gesture.pointerId !== event.pointerId) return
    if (gesture.mode === 'move') {
      applyGeometry({
        x: Math.round(clampNumber(
          event.clientX - gesture.offsetX,
          PANEL_MARGIN,
          window.innerWidth - gesture.width - PANEL_MARGIN,
        )),
        y: Math.round(clampNumber(
          event.clientY - gesture.offsetY,
          PANEL_MARGIN,
          window.innerHeight - gesture.height - PANEL_MARGIN,
        )),
        width: Math.round(gesture.width),
        height: Math.round(gesture.height),
      })
      return
    }
    applyGeometry(resizedGeometry(
      gesture.start,
      gesture.direction,
      event.clientX - gesture.startX,
      event.clientY - gesture.startY,
    ))
  }

  const endGesture = (event) => {
    const gesture = gestureRef.current
    if (gesture === null) return
    gestureRef.current = null
    setActive(false)
    event.currentTarget.releasePointerCapture?.(gesture.pointerId)
    if (geometryRef.current !== null) rememberGeometry(geometryRef.current)
  }

  const counts = insightCounts(insight)
  const sections = insight === undefined
    ? []
    : [...(insight.skills ?? []), ...(insight.tools ?? []), ...(insight.mcp ?? [])]
  const positionStyle = geometry === null
    ? undefined
    : { left: geometry.x, top: geometry.y, right: 'auto', bottom: 'auto' }
  const panelStyle = geometry === null
    ? positionStyle
    : {
        ...positionStyle,
        width: geometry.width,
        height: geometry.height,
        maxHeight: 'none',
      }
  const gestureHandlers = {
    onPointerMove: moveGesture,
    onPointerUp: endGesture,
    onPointerCancel: endGesture,
  }

  if (!chatActive) return null

  return (
    <Portal>
      {collapsed ? (
        <button
          ref={floatingRef}
          type="button"
          className="dsh-si-pill"
          style={positionStyle}
          onClick={toggle}
          title={t('panel.expand')}
          aria-label={t('panel.expandWithCount', { count: counts.active })}
          aria-expanded="false"
        >
          <PanelIcon size={14} />
          <span>{t('panel.pill', { count: counts.active })}</span>
          <ChevronIcon direction="down" size={11} />
        </button>
      ) : (
        <aside
          ref={floatingRef}
          className="dsh-si-panel"
          style={panelStyle}
          aria-label={t('panel.title')}
          data-session-insights-panel=""
        >
          <header
            className="dsh-si-head"
            title={t('panel.drag')}
            data-active={active ? 'true' : 'false'}
            onPointerDown={(event) => { beginGesture(event, 'move') }}
            {...gestureHandlers}
          >
            <div className="dsh-si-head-text">
              <div className="dsh-si-head-row">
                <span className="dsh-si-title">{t('panel.title')}</span>
                {insight !== undefined && (
                  <span className="dsh-si-count">
                    {t('panel.activeCount', { count: counts.active })}
                  </span>
                )}
                {insight !== undefined && counts.used > 0 && (
                  <span className="dsh-si-count">
                    {t('panel.usedCount', { count: counts.used })}
                  </span>
                )}
              </div>
              <div className="dsh-si-subtitle">{t('panel.subtitle')}</div>
            </div>
            <button
              type="button"
              className="dsh-si-icon-btn"
              onClick={toggle}
              title={t('panel.collapse')}
              aria-label={t('panel.collapse')}
              aria-expanded="true"
            >
              <ChevronIcon direction="up" />
            </button>
          </header>
          <div className="dsh-si-body">
            <InsightSections insight={insight} unavailable={timedOut} t={t} />
          </div>
          {sections.length > 0 && (
            <footer className="dsh-si-legend">
              <span className="dsh-si-legend-item" data-active="true">
                <span className="dsh-si-dot" aria-hidden="true" />
                {t('legend.active')}
              </span>
              <span className="dsh-si-legend-item">
                <span className="dsh-si-dot" aria-hidden="true" />
                {t('legend.removed')}
              </span>
            </footer>
          )}
          {RESIZE_DIRECTIONS.map((direction) => (
            <div
              key={direction}
              className="dsh-si-resize"
              data-dir={direction}
              title={direction === 'se' || direction === 'nw' ? t('panel.resize') : undefined}
              aria-hidden="true"
              onPointerDown={(event) => { beginGesture(event, direction) }}
              {...gestureHandlers}
            />
          ))}
        </aside>
      )}
    </Portal>
  )
}

export function GitBranch({ sessionId, useDocumentPortal, t }) {
  const Portal = useDocumentPortal()
  const [state, setState] = useState(null)
  const [open, setOpen] = useState(false)
  const [menuPos, setMenuPos] = useState(null)
  const [branches, setBranches] = useState(null)
  const [loading, setLoading] = useState(false)
  const [switching, setSwitching] = useState(null)
  const [listError, setListError] = useState(null)
  const [switchError, setSwitchError] = useState(null)
  const chipRef = useRef(null)
  const menuRef = useRef(null)
  const sessionRef = useRef(sessionId)

  useEffect(() => {
    sessionRef.current = sessionId
    setOpen(false)
    setBranches(null)
    setSwitching(null)
    setListError(null)
    setSwitchError(null)
  }, [sessionId])

  useEffect(() => {
    let cancelled = false
    let inFlight = false
    setState(null)

    const load = async () => {
      if (cancelled || inFlight) return
      inFlight = true
      try {
        const query = `?sessionId=${encodeURIComponent(sessionId)}`
        const response = await fetch(`${API_GIT}${query}`, {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { accept: 'application/json' },
        })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const data = await response.json()
        if (!cancelled) setState(data)
      } catch {
        if (!cancelled) setState({ available: false, reason: 'request-failed' })
      } finally {
        inFlight = false
      }
    }

    const onFocus = () => { void load() }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void load()
    }

    void load()
    const timer = window.setInterval(() => { void load() }, GIT_REFRESH_MS)
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [sessionId])

  useEffect(() => {
    if (!open) return undefined
    const closeOnOutside = (event) => {
      if (menuRef.current?.contains(event.target)) return
      if (chipRef.current?.contains(event.target)) return
      setOpen(false)
    }
    const closeOnEscape = (event) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      chipRef.current?.focus()
    }
    const close = () => { setOpen(false) }
    document.addEventListener('pointerdown', closeOnOutside, true)
    document.addEventListener('keydown', closeOnEscape, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside, true)
      document.removeEventListener('keydown', closeOnEscape, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  const positionMenu = () => {
    const rect = chipRef.current?.getBoundingClientRect()
    if (rect === undefined) return null
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - 276))
    const bottom = Math.max(8, window.innerHeight - rect.top + 8)
    const next = { left, bottom }
    setMenuPos(next)
    return next
  }

  const toggleMenu = async () => {
    if (open) {
      setOpen(false)
      return
    }
    if (positionMenu() === null) return
    setOpen(true)
    setBranches(null)
    setListError(null)
    setSwitchError(null)
    setLoading(true)
    try {
      const query = `?sessionId=${encodeURIComponent(sessionId)}`
      const response = await fetch(`${API_GIT_BRANCHES}${query}`, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { accept: 'application/json' },
      })
      const data = await response.json().catch(() => null)
      if (sessionRef.current !== sessionId) return
      if (data?.available !== true) {
        setListError(data?.reason ?? 'request-failed')
        setBranches([])
        return
      }
      setBranches(Array.isArray(data.branches) ? data.branches : [])
      setState({
        available: true,
        cwd: data.cwd,
        branch: data.branch ?? null,
        detached: data.detached === true,
        ...(typeof data.commit === 'string' ? { commit: data.commit } : {}),
      })
    } catch {
      if (sessionRef.current !== sessionId) return
      setListError('request-failed')
      setBranches([])
    } finally {
      if (sessionRef.current === sessionId) setLoading(false)
    }
  }

  const switchTo = async (branch) => {
    if (switching !== null) return
    setSwitching(branch)
    setSwitchError(null)
    try {
      const response = await fetch(API_GIT_SWITCH, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId, branch }),
      })
      const data = await response.json().catch(() => null)
      if (sessionRef.current !== sessionId) return
      if (data?.ok !== true) {
        setSwitchError(data?.reason ?? 'switch-failed')
        return
      }
      if (data.branch !== undefined) setState(data.branch)
      setOpen(false)
      window.requestAnimationFrame(() => { chipRef.current?.focus() })
    } catch {
      if (sessionRef.current === sessionId) setSwitchError('request-failed')
    } finally {
      if (sessionRef.current === sessionId) setSwitching(null)
    }
  }

  if (state?.available !== true) return null
  const label = state.detached === true
    ? (typeof state.commit === 'string' && state.commit.length > 0
      ? t('git.detachedAt', { commit: state.commit })
      : t('git.detached'))
    : state.branch
  if (typeof label !== 'string' || label.length === 0) return null

  return (
    <>
      <button
        ref={chipRef}
        type="button"
        className="dsh-si-git"
        onClick={() => { void toggleMenu() }}
        title={t('git.switchTitle')}
        aria-label={t('git.chipAria', { branch: label })}
        aria-haspopup="menu"
        aria-expanded={open}
        data-session-insights-git=""
      >
        <BranchIcon size={14} />
        <span className="dsh-si-git-name">{label}</span>
      </button>
      {open && (
        <Portal>
          <div
            ref={menuRef}
            className="dsh-si-branch-menu"
            role="menu"
            aria-label={t('git.menuTitle')}
            style={menuPos === null ? undefined : { left: menuPos.left, bottom: menuPos.bottom }}
          >
            <div className="dsh-si-branch-menu-title">{t('git.menuTitle')}</div>
            {switching !== null && (
              <div className="dsh-si-branch-status" role="status">
                {t('git.switching', { branch: switching })}
              </div>
            )}
            <div className="dsh-si-branch-list">
              {loading ? (
                <div className="dsh-si-branch-note">{t('git.loading')}</div>
              ) : listError === null && branches !== null && branches.length === 0 ? (
                <div className="dsh-si-branch-note">{t('git.empty')}</div>
              ) : (branches ?? []).map((branch) => (
                <button
                  key={branch.name}
                  type="button"
                  role="menuitemradio"
                  aria-checked={branch.current === true}
                  className="dsh-si-branch-item"
                  data-current={branch.current === true ? 'true' : 'false'}
                  disabled={switching !== null}
                  onClick={() => { void switchTo(branch.name) }}
                >
                  <span className="dsh-si-branch-dot" aria-hidden="true" />
                  <span className="dsh-si-branch-name">{branch.name}</span>
                  {branch.current === true && (
                    <span className="dsh-si-branch-current">{t('git.current')}</span>
                  )}
                </button>
              ))}
            </div>
            {listError !== null && (
              <div className="dsh-si-branch-error" role="alert">
                {gitErrorMessage(listError, t)}
              </div>
            )}
            {switchError !== null && (
              <div className="dsh-si-branch-error" role="alert">
                {gitErrorMessage(switchError, t)}
              </div>
            )}
            <div className="dsh-si-branch-hint">{t('git.switchHint')}</div>
          </div>
        </Portal>
      )}
    </>
  )
}
