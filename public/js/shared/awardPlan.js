// 올해의 특별상 of a running game: view models of `room.awardPlan` and the `awardsAnnounced` event (pure, node-tested in
// test/client-hud-content.test.js). The server never sends the secret ids; the client only shows how many there are.
//   awardPlanView(room, meta)  → {fixed[], announced[], secret, when} | null   (fixed / announced = {id, name, icon, desc, hint, bonus})
//   announcedAwards(e)         → the same rows from the event
const list = (v) => (Array.isArray(v) ? v : []);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** An award as this game gives it (`awards.json` own fields + bonus multiplier of the mode; mirrors server/game/awards.js plannedDef). */
export function plannedAward(id, meta, mode = 'lifetime') {
  const base = list(meta?.awards?.awards).find((d) => d?.id === id);
  if (!base) return null;
  const own = base[mode] && typeof base[mode] === 'object' && !Array.isArray(base[mode]) ? base[mode] : null;
  const d = own ? { ...base, ...own } : base;
  const mult = num(meta?.awards?.plan?.[mode]?.bonusMult) || 1;
  const bonus = mult === 1 ? num(d.bonus) : Math.max(5, Math.round((num(d.bonus) * mult) / 5) * 5);
  return { id, name: d.name ?? id, icon: d.icon || '🏅', desc: d.desc ?? '', hint: d.hint || d.desc || '', bonus };
}

/** null without a plan (old games). `when` = the era in which the hints come (null once they are out). */
export function awardPlanView(room, meta) {
  const plan = room?.awardPlan;
  if (!plan || typeof plan !== 'object') return null;
  const mode = room?.config?.mode ?? 'lifetime';
  const rows = (ids) => list(ids).map((id) => plannedAward(id, meta, mode)).filter(Boolean);
  const announced = rows(plan.announced);
  const era = meta?.awards?.plan?.announceEra?.[mode];
  const waiting = !announced.length && num(meta?.awards?.plan?.announce) > 0;
  const eras = list(room?.board?.eras).length ? room.board.eras : list(meta?.eras?.eras);
  return {
    fixed: rows(plan.fixed),
    announced,
    secret: num(plan.secretCount),
    when: waiting ? eras.find((e) => e?.id === era)?.name ?? null : null,
  };
}

export function announcedAwards(e) {
  return list(e?.awards).map((a) => ({ id: a.id, name: a.name ?? '', icon: a.icon || '🏅', desc: a.desc ?? '', hint: a.hint || a.desc || '', bonus: num(a.bonus) }));
}
