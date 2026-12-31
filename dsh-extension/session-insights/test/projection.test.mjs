import test from 'node:test'
import assert from 'node:assert/strict'
import { createSessionInsightsProjection, applySessionInsightsEvent } from '../projection.js'

const ev = (seq, type, data) => ({ seq, time: 1_700_000_000_000 + seq, type, data })
const tool = (name) => ({ name, description: name, parameters: { type: 'object' } })
const header = (seq, names) => ev(seq, 'request/header', {
  reason: 'initial',
  header: { config: { provider: 'p', model: 'm' }, tools: names.map(tool) },
})
const item = (state, bucket, name) => state[bucket].find((entry) => entry.name === name)

test('tools become active from the request header and preserve the same reference on repeats', () => {
  const projection = createSessionInsightsProjection()
  let state = projection.init()
  state = applySessionInsightsEvent(state, header(1, ['read', 'skill', 'mcp__github__create_issue']))
  assert.deepEqual(state.activeTools, ['read', 'skill', 'mcp__github__create_issue'])
  assert.equal(item(state, 'tools', 'read').active, true)
  assert.equal(item(state, 'tools', 'skill').active, true)
  assert.equal(item(state, 'mcp', 'mcp__github__create_issue').active, true)
  assert.equal(state.tools.some((entry) => entry.name.startsWith('mcp__')), false)

  const before = state
  state = applySessionInsightsEvent(state, header(2, ['read', 'skill', 'mcp__github__create_issue']))
  assert.equal(state, before, 'an unchanged tool set keeps the state reference')
  state = applySessionInsightsEvent(state, ev(3, 'turn/start', { turn: 2 }))
  assert.equal(state, before, 'unrelated events keep the state reference')
})

test('a new header and developer tool updates move entries between active and removed', () => {
  let state = createSessionInsightsProjection().init()
  state = applySessionInsightsEvent(state, header(1, ['read', 'mcp__github__create_issue']))
  state = applySessionInsightsEvent(state, ev(2, 'developer/message', {
    turn: 1,
    step: 1,
    message: {
      id: 'd1',
      content: [
        { type: 'tool-addition', toolName: 'mcp__web__search' },
        { type: 'tool-removal', toolName: 'mcp__github__create_issue' },
      ],
    },
    headerSeq: 1,
  }))
  assert.equal(item(state, 'mcp', 'mcp__github__create_issue').active, false)
  assert.equal(item(state, 'mcp', 'mcp__web__search').active, true)
  assert.deepEqual(state.activeTools, ['read', 'mcp__web__search'])

  state = applySessionInsightsEvent(state, header(3, ['bash']))
  assert.equal(item(state, 'tools', 'read').active, false)
  assert.equal(item(state, 'tools', 'bash').active, true)
  assert.equal(item(state, 'mcp', 'mcp__web__search').active, false)
})

test('skill catalogs replace the active set while usage survives removals', () => {
  let state = createSessionInsightsProjection().init()
  state = applySessionInsightsEvent(state, header(1, ['skill']))
  state = applySessionInsightsEvent(state, ev(2, 'tool/call', {
    turn: 1,
    step: 1,
    callId: 'c1',
    name: 'skill',
    arguments: '{"name":"ast-grep"}',
  }))
  assert.equal(item(state, 'skills', 'ast-grep').active, true)
  assert.equal(item(state, 'skills', 'ast-grep').uses, 1)

  state = applySessionInsightsEvent(state, ev(3, 'user/message', {
    role: 'user',
    id: 'catalog-1',
    source: {
      kind: 'skill-catalog',
      form: 'catalog',
      entries: [{ name: 'ast-grep', description: 'AST search' }, { name: 'dsh-doc', description: 'DSH docs' }],
    },
    content: [],
  }))
  assert.equal(state.catalogSeen, true)
  assert.deepEqual(state.activeSkills, ['ast-grep', 'dsh-doc'])
  assert.equal(item(state, 'skills', 'dsh-doc').active, true)

  state = applySessionInsightsEvent(state, ev(4, 'user/message', {
    role: 'user',
    id: 'catalog-2',
    source: {
      kind: 'skill-catalog',
      form: 'catalog',
      update: true,
      entries: [{ name: 'dsh-doc', description: 'DSH docs' }],
    },
    content: [],
  }))
  assert.equal(item(state, 'skills', 'ast-grep').active, false)
  assert.equal(item(state, 'skills', 'ast-grep').used, true)
  assert.equal(item(state, 'skills', 'ast-grep').uses, 1)
  assert.equal(item(state, 'skills', 'dsh-doc').active, true)
  assert.deepEqual(state.activeSkills, ['dsh-doc'])

  state = applySessionInsightsEvent(state, ev(5, 'user/message', {
    role: 'user',
    id: 'skill-invocation',
    source: { kind: 'skill-invocation', name: 'manual-skill', form: 'instructions' },
    content: [],
  }))
  assert.equal(item(state, 'skills', 'manual-skill').active, false)
  assert.equal(item(state, 'skills', 'manual-skill').used, true)
  assert.equal(item(state, 'skills', 'manual-skill').uses, 1)
  state = applySessionInsightsEvent(state, ev(6, 'user/message', {
    role: 'user',
    id: 'skill-invocation-2',
    source: { kind: 'skill-invocation', name: 'manual-skill', form: 'instructions' },
    content: [],
  }))
  assert.equal(item(state, 'skills', 'manual-skill').uses, 2)
})

test('tool calls record usage for active, removed, and previously unseen tools', () => {
  let state = createSessionInsightsProjection().init()
  state = applySessionInsightsEvent(state, header(1, ['read', 'mcp__github__create_issue']))
  state = applySessionInsightsEvent(state, ev(2, 'tool/call', {
    turn: 1, step: 1, callId: 'c1', name: 'read', arguments: '{}',
  }))
  state = applySessionInsightsEvent(state, ev(3, 'tool/call', {
    turn: 1, step: 1, callId: 'c2', name: 'mcp__github__create_issue', arguments: '{}',
  }))
  state = applySessionInsightsEvent(state, ev(4, 'tool/call', {
    turn: 1, step: 1, callId: 'c3', name: 'legacy_tool', arguments: '{}',
  }))
  assert.equal(item(state, 'tools', 'read').used, true)
  assert.equal(item(state, 'tools', 'read').uses, 1)
  assert.equal(item(state, 'tools', 'read').active, true)
  assert.equal(item(state, 'mcp', 'mcp__github__create_issue').used, true)
  assert.equal(item(state, 'mcp', 'mcp__github__create_issue').active, true)
  assert.equal(item(state, 'tools', 'legacy_tool').used, true)
  assert.equal(item(state, 'tools', 'legacy_tool').active, false)

  state = applySessionInsightsEvent(state, header(5, ['read']))
  state = applySessionInsightsEvent(state, ev(6, 'tool/call', {
    turn: 2, step: 1, callId: 'c4', name: 'mcp__github__create_issue', arguments: '{}',
  }))
  assert.equal(item(state, 'mcp', 'mcp__github__create_issue').active, false)
  assert.equal(item(state, 'mcp', 'mcp__github__create_issue').used, true)
  assert.equal(item(state, 'mcp', 'mcp__github__create_issue').uses, 2)
})

test('malformed usage events are ignored without changing state', () => {
  const state = createSessionInsightsProjection().init()
  assert.equal(applySessionInsightsEvent(state, ev(1, 'tool/call', { name: '' })), state)
  assert.equal(applySessionInsightsEvent(state, ev(2, 'user/message', {
    source: { kind: 'skill-catalog', entries: 'not-an-array' },
  })), state)
  assert.equal(applySessionInsightsEvent(state, ev(3, 'developer/message', {
    message: { content: 'not-an-array' },
  })), state)
  assert.equal(applySessionInsightsEvent(state, ev(4, 'tool/call', {
    name: 'skill', arguments: '{not-json',
  })).skills.length, 0)
})
