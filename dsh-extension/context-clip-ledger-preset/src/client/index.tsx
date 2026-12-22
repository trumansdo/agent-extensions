/** Browser half: a main conversation view tab alongside Chat and Trajectory. */
import { ClipLedgerView } from './view.tsx';
import { ClipContextModel } from './model.ts';

export const inject = ['slots', 'sessions'];

export function apply(ctx: any): void {
  const models = new WeakMap<object, ClipContextModel>();
  const modelFor = (sessionId: string): ClipContextModel => {
    const binding = ctx.sessions.binding(sessionId);
    if (binding === undefined) throw new Error(`clip-ledger-viewer: unknown Session ${sessionId}`);
    let model = models.get(binding);
    if (model === undefined) {
      model = new ClipContextModel(binding);
      models.set(binding, model);
    }
    return model;
  };

  ctx.effect(() => ctx.slots.inject('conversation.view', () => ctx.slots.register({
    name: 'conversation.view',
    id: 'clip-ledger',
    order: 20,
    label: () => '剪报上下文',
    inject: (sessionId: string) => ({ model: modelFor(sessionId) }),
  }, ClipLedgerView)), 'clip-ledger-viewer: conversation view tab');
}