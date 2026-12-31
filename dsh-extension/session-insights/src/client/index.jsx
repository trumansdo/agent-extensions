import {
  ChatPresenceMarker, GitBranch, SessionInsightPanel, SessionSizeBadge, SessionSizeHover,
} from './components.jsx'
import { NS, en, zh } from './locales.js'
import { createChatPresenceStore } from './presence.js'
import { createSessionSizeStore } from './store.js'
import { STYLES } from './styles.js'

export const inject = ['slots', 'locale']

export function apply(ctx) {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'session-insights: locale')

  ctx.effect(() => {
    if (typeof document === 'undefined') return () => {}
    const style = document.createElement('style')
    style.setAttribute('data-session-insights', '')
    style.textContent = STYLES
    document.head.append(style)
    return () => { style.remove() }
  }, 'session-insights: styles')

  const sizes = createSessionSizeStore()
  const chatPresence = createChatPresenceStore()
  ctx.effect(() => () => { sizes.dispose() }, 'session-insights: size store')
  ctx.effect(() => () => { chatPresence.dispose() }, 'session-insights: chat presence store')

  const chatMarker = (slot, id) => () => ctx.slots.inject(slot, () => ctx.slots.register({
    name: slot,
    id,
    order: 0,
    inject: (sessionId) => {
      const reporter = chatPresence.reporter(sessionId)
      return { enterChat: reporter.enter, leaveChat: reporter.leave }
    },
  }, ChatPresenceMarker))

  ctx.effect(
    chatMarker('conversation.chat.user-actions', 'session-insights.chat-presence.user'),
    'session-insights: chat presence in user actions',
  )
  ctx.effect(
    chatMarker('conversation.chat.assistant-actions', 'session-insights.chat-presence.assistant'),
    'session-insights: chat presence in assistant actions',
  )

  ctx.effect(() => ctx.slots.inject('sidebar.session.row.trailing', () => ctx.slots.register({
    name: 'sidebar.session.row.trailing',
    id: 'session-insights.size',
    order: 0,
    locale: NS,
    inject: () => ({ hooks: { sessionSizes: sizes } }),
  }, SessionSizeBadge)), 'session-insights: session row size badge')

  ctx.effect(() => ctx.slots.inject('sidebar.session.row.hover', () => ctx.slots.register({
    name: 'sidebar.session.row.hover',
    id: 'session-insights.size-hover',
    order: 20,
    locale: NS,
    inject: () => ({ hooks: { sessionSizes: sizes } }),
  }, SessionSizeHover)), 'session-insights: session row size hover')

  ctx.effect(() => ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
    name: 'conversation.composer.dock',
    id: 'session-insights.git-branch',
    order: 2,
    locale: NS,
  }, GitBranch)), 'session-insights: Git branch under composer')

  ctx.effect(() => ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
    name: 'conversation.composer.dock',
    id: 'session-insights.panel',
    order: 50,
    locale: NS,
    inject: () => ({ hooks: { chatPresence } }),
  }, SessionInsightPanel)), 'session-insights: floating resource panel')
}
