// 소원 고르기 (prompt `wishPick`): the second step of a wish — 찬스 광장 「소원 빌기」 (passTile.js, source `pass`) and 사찰 「소원
// 빌기」 (submaps.js, source `temple`, only when a treasure can be wished for). Each place registers what its plain wishes
// do; the 보물 소원 (treasures.js) is the same everywhere. Options: `money` {cost, price, chance, money}, `all` {cost, price,
// gift, others} (찬스 광장 only), up to three `treasure:<uid>` {uid, treasureId, name, icon, holderId, holderName, min, max,
// fakeChance, cost, price, chance}, `back` (default). Context {source, offering, chance, money, …the place's own fields}.
// Result: promptResolved {kind: 'wishPick', source, result: wishOk|wishFail|wishAll|treasure|back, …}.
import { addLog, charById, josa } from './effects.js';
import { openPrompt, registerPrompts } from './prompts.js';
import { resolveTreasureWish, treasureWishOptions } from './treasures.js';

const SOURCES = Object.create(null);
const num = (x) => (Number.isFinite(x) ? x : 0);

/** The offering is gone (a gift sent while the prompt was open): no free wish, only a log line. */
export function noOffering(tx, c) {
  addLog(tx, `😅 ${c.name}: 시주할 돈이 모자라서 소원은 다음에 빌기로 했다`, { tone: 'info', charId: c.id, emotion: 'sweat' });
}

/**
 * Register a wishing place: `{title(data), text?(tx, c), options(room, data, c) → plain wish options, back {label, desc},
 * resolve: {money, all?, back}}`; each resolver `(tx, c, opt, ctx) → promptResolved fields`. `after(tx, c, ctx, result)` runs last.
 */
export function registerWishSource(id, def) {
  SOURCES[id] = def;
}

/** Every wish a character could make at a place now (no RNG): the plain ones + the treasures of others. */
export const wishOptions = (room, data, c, source) => [...SOURCES[source].options(room, data, c), ...treasureWishOptions(room, data, c, source)];

/** Open the `wishPick` prompt for `c`; `extra` = context fields the place wants back (buff, exact …). */
export function openWishPick(tx, c, source, extra = {}) {
  return openPrompt(tx, 'wishPick', c, { source, extra });
}

registerPrompts({
  wishPick: {
    resultCutin: true, // promptResolved {source, result, amount?, chance?, wishes?, …}
    build(tx, c, { source = 'pass', extra = {} } = {}) {
      const src = SOURCES[source];
      const options = wishOptions(tx.room, tx.data, c, source);
      const money = options.find((o) => o.id === 'money');
      const n = options.filter((o) => o.uid).length;
      options.push({ id: 'back', label: src.back?.label ?? '🚶 다음에 빌기', icon: '🚶', desc: src.back?.desc?.(extra) ?? '아무 일도 없어요' });
      return {
        forCharacterIds: [c.id],
        title: src.title(tx.data),
        text: `${josa(c.name, '은/는')} 어떤 소원을 빌까?${n ? ` 친구의 보물 ${n}개도 빌 수 있어요 (시대마다 한 번)` : ''}`,
        options,
        defaultOptionId: 'back',
        context: { source, offering: money?.cost ?? 0, chance: money?.chance ?? 0, money: money?.money ?? 0, ...extra },
      };
    },
    resolve(tx, p) {
      const c = charById(tx.room, p.charId);
      const ctx = p.context ?? {};
      const src = SOURCES[ctx.source] ?? SOURCES.pass;
      let opt = p.options.find((o) => o.id === p.answers[c.id] && !o.disabled);
      if (opt && num(opt.price) > Math.max(0, c.money ?? 0)) {
        noOffering(tx, c); // the cash was given away while the menu was open: no wish
        opt = null;
      }
      let out = null;
      if (opt?.uid) {
        const wish = resolveTreasureWish(tx, c, opt, ctx.source);
        if (wish) out = { result: 'treasure', wish, uid: opt.uid };
      } else if (opt && opt.id !== 'back') out = src.resolve[opt.id]?.(tx, c, opt, ctx) ?? null;
      out ??= { result: 'back', ...(src.resolve.back(tx, c, opt, ctx) ?? {}) };
      if (out.result !== 'back') src.after?.(tx, c, ctx);
      return { source: ctx.source, ...out };
    },
  },
});
