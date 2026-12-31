// Host-side session projection for the skills, tools, and MCP inventory.
//
// The projection is derived only from committed Session events:
// - request/header carries the full current tool list.
// - developer/message tool-addition / tool-removal blocks adjust that list.
// - tool/call records what the model actually invoked.
// - user/message skill-catalog replaces the available skill catalog.
// - user/message skill-invocation records a direct user invocation.
import { z } from 'zod'
import { PROJECTION_KEY } from './shared.js'

const itemSchema = z.object({
  name: z.string(),
  active: z.boolean(),
  used: z.boolean(),
  uses: z.number().int().nonnegative(),
  lastSeq: z.number().int().nonnegative(),
})

const stateSchema = z.object({
  tools: z.array(itemSchema),
  skills: z.array(itemSchema),
  mcp: z.array(itemSchema),
  activeTools: z.array(z.string()),
  activeSkills: z.array(z.string()),
  catalogSeen: z.boolean(),
})

function emptyState() {
  return {
    tools: [],
    skills: [],
    mcp: [],
    activeTools: [],
    activeSkills: [],
    catalogSeen: false,
  }
}

function isMcpName(name) {
  return name.startsWith('mcp__')
}

function sameNames(left, right) {
  if (left.length !== right.length) return false
  const set = new Set(left)
  return right.every((name) => set.has(name))
}

function newItem(name, active, seq) {
  return { name, active, used: false, uses: 0, lastSeq: seq }
}

/** Ensure every active name exists and every existing item carries the current active flag. */
function reconcile(items, activeNames, seq, activeSet) {
  const known = new Set(items.map((item) => item.name))
  const next = [...items]
  let changed = false
  for (const name of activeNames) {
    if (!known.has(name)) {
      next.push(newItem(name, true, seq))
      changed = true
    }
  }
  for (let index = 0; index < next.length; index += 1) {
    const item = next[index]
    const active = activeSet.has(item.name)
    if (item.active !== active) {
      next[index] = { ...item, active }
      changed = true
    }
  }
  return { items: changed ? next : items, changed }
}

function setActiveTools(state, names, seq) {
  const activeTools = [...new Set(names.filter((name) => typeof name === 'string' && name.length > 0))]
  const activeSet = new Set(activeTools)
  const normalNames = activeTools.filter((name) => !isMcpName(name))
  const mcpNames = activeTools.filter(isMcpName)
  const tools = reconcile(state.tools, normalNames, seq, activeSet)
  const mcp = reconcile(state.mcp, mcpNames, seq, activeSet)
  if (!tools.changed && !mcp.changed && sameNames(state.activeTools, activeTools)) return state
  return {
    ...state,
    tools: tools.items,
    mcp: mcp.items,
    activeTools,
  }
}

function setActiveSkills(state, names, seq) {
  const activeSkills = [...new Set(names.filter((name) => typeof name === 'string' && name.length > 0))]
  const reconciled = reconcile(state.skills, activeSkills, seq, new Set(activeSkills))
  if (!reconciled.changed && state.catalogSeen && sameNames(state.activeSkills, activeSkills)) return state
  return {
    ...state,
    skills: reconciled.items,
    activeSkills,
    catalogSeen: true,
  }
}

function markUsed(items, name, seq, activeWhenUnknown) {
  const index = items.findIndex((item) => item.name === name)
  if (index === -1) {
    const item = { ...newItem(name, activeWhenUnknown, seq), used: true, uses: 1 }
    return { items: [...items, item], changed: true }
  }
  const current = items[index]
  const next = {
    ...current,
    used: true,
    uses: current.uses + 1,
    lastSeq: seq,
    active: activeWhenUnknown && !current.active ? true : current.active,
  }
  const copy = [...items]
  copy[index] = next
  return { items: copy, changed: true }
}

function markSkillUsed(state, name, seq) {
  const result = markUsed(state.skills, name, seq, !state.catalogSeen)
  if (!result.changed) return state
  const activeSkills = result.items.filter((item) => item.active).map((item) => item.name)
  return {
    ...state,
    skills: result.items,
    activeSkills: sameNames(state.activeSkills, activeSkills) ? state.activeSkills : activeSkills,
  }
}

function markToolUsed(state, name, seq) {
  const bucket = isMcpName(name) ? 'mcp' : 'tools'
  const result = markUsed(state[bucket], name, seq, false)
  if (!result.changed) return state
  return { ...state, [bucket]: result.items }
}

function skillNameFromCall(data) {
  if (typeof data?.arguments !== 'string') return undefined
  try {
    const parsed = JSON.parse(data.arguments)
    return typeof parsed?.name === 'string' && parsed.name.length > 0 ? parsed.name : undefined
  } catch {
    return undefined
  }
}

function toolNamesFromHeader(header) {
  const tools = header?.tools
  if (!Array.isArray(tools)) return []
  return tools.map((tool) => tool?.name).filter((name) => typeof name === 'string' && name.length > 0)
}

/** Pure transition used by both the live projection and unit tests. */
export function applySessionInsightsEvent(state, event) {
  switch (event.type) {
    case 'request/header':
      return setActiveTools(state, toolNamesFromHeader(event.data?.header), event.seq)

    case 'developer/message': {
      const content = event.data?.message?.content
      if (!Array.isArray(content)) return state
      const active = new Set(state.activeTools)
      let changed = false
      for (const block of content) {
        if (block?.type === 'tool-addition' && typeof block.toolName === 'string') {
          if (!active.has(block.toolName)) {
            active.add(block.toolName)
            changed = true
          }
        } else if (block?.type === 'tool-removal' && typeof block.toolName === 'string') {
          if (active.delete(block.toolName)) changed = true
        }
      }
      return changed ? setActiveTools(state, [...active], event.seq) : state
    }

    case 'tool/call': {
      const name = event.data?.name
      if (typeof name !== 'string' || name.length === 0) return state
      let next = markToolUsed(state, name, event.seq)
      if (name === 'skill') {
        const skill = skillNameFromCall(event.data)
        if (skill !== undefined) next = markSkillUsed(next, skill, event.seq)
      }
      return next
    }

    case 'user/message': {
      const source = event.data?.source
      if (source?.kind === 'skill-catalog') {
        const entries = source.entries
        if (!Array.isArray(entries)) return state
        return setActiveSkills(state, entries.map((entry) => entry?.name), event.seq)
      }
      if (source?.kind === 'skill-invocation' && typeof source.name === 'string') {
        return markSkillUsed(state, source.name, event.seq)
      }
      return state
    }

    default:
      return state
  }
}

/** Fold committed events from the start; used by the Host-side snapshot fallback. */
export function foldSessionInsightsEvents(events) {
  let state = emptyState()
  for (const event of events) state = applySessionInsightsEvent(state, event)
  return state
}

export function createSessionInsightsProjection() {
  return {
    key: PROJECTION_KEY,
    stateSchema,
    init: emptyState,
    apply: applySessionInsightsEvent,
    wire: {
      viewSchema: stateSchema,
      view: (state) => state,
      summary: false,
    },
    stateVersion: 1,
  }
}

export { isMcpName, emptyState }
