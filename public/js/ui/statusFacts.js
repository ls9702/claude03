// Everything the status sheet says about one character below its card, and the 「올해의 특별상」 page of the same sheet (string
// builders, no DOM; node-tested in test/client-hud-content.test.js). Important things first: money, job, home, friends, pets, treasures,
// cards, items; the small biographical facts follow in a compact grid.
//   statusFactsHtml(c, {room, meta, rank, artFor})   awardPageHtml(view, {won})   treasureRowsHtml(c, {...})   homePawsHtml(home)
import { cpuPersonalityHtml, esc, ownerHtml, won as wonFmt } from '../format.js';
import { cardChipHtml, itemIconHtml } from './cardArt.js';
import { familyDetailHtml } from './familyArt.js';
import { treasureArtHtml } from './submapArt.js';
import { handOf, handStacks, itemsOf, spinModBadges } from '../shared/cards.js';
import { petHome, voucherInfo } from '../shared/family.js';
import { educationLabel, jobBadge, jobInfo, meritNeed, militaryLabel, rankStars, requirementList } from '../shared/growth.js';
import { buffText, clubLabel, isLoopBoard, lapsOf } from '../shared/loop.js';
import { seniorItemsOf } from '../shared/seniorPlay.js';
import { appraisalText, treasureView } from '../shared/wishPlay.js';
import { WEED_MAX, weedGrade, weedLevelOf } from '../shared/worldPlay.js';

const list = (v) => (Array.isArray(v) ? v : []);
/** One labelled row; `cls` on the value. */
const fact = (k, html, cls = '') => `<div class="gd-fact"><span class="gd-k">${esc(k)}</span><span class="gd-v${cls ? ` ${cls}` : ''}">${html}</span></div>`;

/** 🐾🐾🐾○ — filled paws are pets, pale ones free places. */
export function homePawsHtml(home) {
  if (!home) return '';
  const paws = Array.from({ length: home.slots }, (_, i) => `<i class="paw${i < home.pets ? ' on' : ''}" aria-hidden="true">🐾</i>`).join('');
  const text = `반려동물 자리 ${home.slots}곳 중 ${home.pets}곳`;
  return `<span class="gd-paws" role="img" aria-label="${text}" title="${text}">${paws}</span><small>${home.free > 0 ? `빈자리 ${home.free}` : '자리가 꽉 찼어요'}</small>`;
}

/**
 * A character's treasures: picture, name, 감정가 range + fake chance (a found value only after the game), ✍️ for a friend's
 * souvenir, 「소원으로 받음」. `results` = `room.result.treasures`.
 */
export function treasureRowsHtml(c, { meta = null, room = null, artFor = () => null, won = wonFmt } = {}) {
  const rows = list(c?.treasures).map((t) => (typeof t === 'string' ? { uid: t, id: t } : t)).filter((t) => t?.id);
  if (!rows.length) return '';
  const done = new Map(list(room?.result?.treasures).filter((t) => t.charId === c.id).map((t) => [t.uid, t]));
  const nameOf = (id) => list(room?.characters).find((x) => x.id === id)?.name ?? '';
  return `<ul class="tr-list">${rows
    .map((t) => {
      const v = treasureView(t, meta);
      const res = done.get(t.uid);
      const value = res ? (res.fake ? '<b class="tr-val fake">가짜!</b>' : `<b class="tr-val">${esc(won(Number(res.value) || 0))}</b>`) : '';
      const notes = [];
      if (!res) {
        const text = appraisalText(v, { short: true });
        notes.push(text ? `<span class="tr-range">${esc(text)}</span>` : '<span class="tr-range">감정가는 결과 발표에서!</span>');
      }
      if (v.souvenir) notes.push(`<span class="tr-note sign">✍️ ${esc(nameOf(v.about) ? `${nameOf(v.about)}의 사인` : '친구의 사인')}</span>`);
      if (t.moved) notes.push('<span class="tr-note wish">🌠 소원으로 받음</span>');
      if (t.used) notes.push('<span class="tr-note">사용함</span>');
      return `<li class="tr-item${v.souvenir ? ' sign' : ''}${res?.fake ? ' fake' : ''}">${treasureArtHtml(t.id, { art: v.souvenir ? null : artFor('treasure', t.id), meta, icon: v.icon, name: v.name, cls: 'tr-art' })}<span class="tr-body"><span class="tr-head"><b class="tr-name">${esc(v.name)}</b>${value}</span>${notes.length ? `<span class="tr-notes">${notes.join('')}</span>` : ''}</span></li>`;
    })
    .join('')}</ul>`;
}

/**
 * @param {object} c  character of the display room
 * @param {{room, meta, rank?: {rank, total}, artFor?, won?}} o
 */
export function statusFactsHtml(c, { room = null, meta = null, rank = null, artFor = () => null, won = wonFmt } = {}) {
  const jobs = meta?.jobs;
  const jb = jobBadge(c, jobs);
  const main = [];
  const small = [];
  if (rank) main.push(fact('지금 재산', `<b>${esc(won(rank.total))}</b> <small>${rank.rank}위${c.debt > 0 ? ` · 빚 ${esc(won(c.debt))}` : ''}</small>`));
  if (jb) {
    const url = artFor('job', jb.id);
    const icon = url ? `<img class="jb-img" src="${esc(url)}" alt="" decoding="async">` : esc(jb.icon ?? '💼');
    main.push(
      fact(
        '직업',
        `<span class="job-badge big${jb.partTime ? ' parttime' : ''}"><span class="jb-ic">${icon}</span><span class="jb-n">${esc(jb.name)}</span>${jb.stars ? `<span class="jb-stars">${esc(jb.stars)}</span>` : ''}</span>${
          jb.rankName ? ` <small>${esc(jb.rankName)} (${jb.rank}/${jb.maxRank})</small>` : ''
        }${jb.injured ? ` <span class="gc-tag bad">🤕 부상 ${jb.injured}턴</span>` : ''}`,
      ),
    );
    // the job's card requirements (✓ / ✗) and the 🏅 공적 카드 the next promotion asks for
    const reqs = requirementList(jobInfo(c.job.id, jobs)?.requires, { character: c, cards: meta?.cards }).filter((r) => r.kind === 'card');
    const mn = meritNeed(c, jobs);
    if (reqs.length || mn) {
      main.push(
        fact(
          '직업 카드',
          `${reqs.map((r) => `<span class="req-badge${r.ok ? ' ok' : ' miss'}" title="${r.ok ? '가지고 있어요' : '없어요'}">${r.ok ? '✓' : '✗'} ${esc(r.ok ? r.text.replace(/ 필요$/, '') : r.text)}</span>`).join('')}${
            mn ? `<span class="req-badge${mn.ok ? ' ok' : ' miss'}" title="다음 승진 조건 (승진하면 사용돼요)">🏅 다음 승진에 공적 ${mn.need}장 · 보유 ${mn.have}</span>` : ''
          }`,
          'gd-reqs',
        ),
      );
    }
  } else if ('job' in c) small.push(fact('직업', '아직 없음', 'muted'));
  if (c.chanceBuff) main.push(fact('찬스 버프', `${esc(buffText(c.chanceBuff))}${c.chanceBuff.desc ? ` <small>${esc(c.chanceBuff.desc)}</small>` : ''} <small class="muted">· 다음 찬스 광장까지</small>`, 'gd-buff'));
  const mods = spinModBadges(c.spinMods);
  if (mods.length) main.push(fact('다음 룰렛', mods.map((b) => `<span class="gc-tag mod ${b.kind}">${esc(b.text)} ${esc(b.title)}</span>`).join(' ')));
  const voucher = voucherInfo(c);
  if (voucher) main.push(fact('이사 지원권', `<span class="gd-voucher">🚚 다음 집값 ${voucher.pct}% 할인</span>${voucher.max ? ` <small>최대 ${esc(won(voucher.max))}</small>` : ''}`));
  main.push(familyDetailHtml(c, { meta, room, artFor, won, paws: homePawsHtml(petHome(c, meta)) }));
  const trs = treasureRowsHtml(c, { meta, room, artFor, won });
  if (trs) main.push(fact('보물', trs));
  if (Array.isArray(c.cards)) {
    const stacks = handStacks(handOf(c, meta));
    main.push(fact('손패', stacks.length ? stacks.map((h) => cardChipHtml(h.id, { meta, count: h.count })).join('') : '<span class="muted">없음</span>', 'gd-cards'));
  }
  const items = itemsOf(c, meta);
  if (items.length) {
    main.push(fact('아이템', items.map((i) => `<span class="gd-item">${itemIconHtml(i.id, { art: artFor('item', i.id), meta })} ${esc(i.info.name)}</span>`).join(''), 'gd-items'));
    const senior = seniorItemsOf(c, meta); // what each item does in the final race
    if (senior.length) main.push(fact('👴 노년 활용', senior.map((x) => `<span class="gd-sen"><b>${esc(x.icon)} ${esc(x.name)}</b> ${esc(x.senior.desc)}</span>`).join(''), 'gd-senior'));
  }
  // ---------- small facts ----------
  const eraName = (id) => list(room?.board?.eras).find((e) => e.id === id)?.name ?? id ?? '';
  const pers = cpuPersonalityHtml(c, { desc: true });
  small.unshift(fact('누구', `${ownerHtml(c)}${c.isMe ? ' <span class="gc-tag me">나</span>' : ''}${pers ? ` ${pers}` : ''}`));
  const r = c.route ? meta?.board?.routes?.[c.route] : null;
  if (r) small.push(fact('걷는 길', `${esc(r.icon)} ${esc(r.name)}`));
  if (c.club) small.push(fact('동아리', esc(clubLabel(c.club, meta))));
  if ('education' in c) small.push(fact('학력', educationLabel(c.education) ? `🎓 ${esc(educationLabel(c.education))}` : '<span class="muted">-</span>'));
  const mil = militaryLabel(c.military);
  if (mil) small.push(fact('군 복무', `🪖 ${esc(mil)}`));
  const wl = weedLevelOf(c);
  if (wl > 0) small.push(fact('풀뽑기 검정', `🌿 ${esc(weedGrade(wl))}${wl >= WEED_MAX ? ' <small>최고 급수!</small>' : ''}`));
  if (Number(c.hunts) > 0) small.push(fact('토벌', `⚔️ ${Number(c.hunts)}회 성공`));
  if (Number.isFinite(Number(c.laps)) && isLoopBoard(room?.board)) small.push(fact('바퀴 수', `🔁 ${lapsOf(c)}바퀴`));
  const tail = [];
  const hist = list(c.jobHistory);
  if (hist.length) {
    tail.push(
      fact(
        '직업 이력',
        hist
          .map((h) => {
            const info = jobInfo(h.id, jobs);
            return `<span class="gd-h">${esc(info?.icon ?? '💼')} ${esc(info?.name ?? h.id)}${h.rank ? ` ${esc(rankStars(h.rank, Math.max(info?.maxRank ?? 1, h.rank)))}` : ''}${h.era ? ` <small>${esc(eraName(h.era))}</small>` : ''}</span>`;
          })
          .join(''),
        'gd-hist',
      ),
    );
  }
  const hidden = list(c.hiddenUnlocked);
  if (hidden.length) {
    tail.push(
      fact(
        '숨은 직업',
        hidden
          .map((id) => {
            const info = jobInfo(id, jobs);
            return `<span class="gc-tag gold">🌟 ${esc(info?.icon ?? '')} ${esc(info?.name ?? id)}</span>`;
          })
          .join(' '),
      ),
    );
  }
  return `<div class="gd-facts">${main.join('')}<div class="gd-small">${small.join('')}</div>${tail.join('')}</div>`;
}

/** 「올해의 특별상」: what is given at the end of this game (view = awardPlanView). The secret ones only as a number. */
export function awardPageHtml(view, { won = wonFmt } = {}) {
  if (!view) return '';
  const row = (a) => `<li class="ap-row"><span class="ap-ic" aria-hidden="true">${esc(a.icon)}</span><span class="ap-t"><b>${esc(a.name)}</b><small>${esc(a.hint)}</small></span><span class="ap-won">+${esc(won(a.bonus))}</span></li>`;
  const sec = (title, note, body) => `<section class="ap-sec"><h4>${title}${note ? `<small>${note}</small>` : ''}</h4>${body}</section>`;
  const parts = [];
  if (view.fixed.length) parts.push(sec('해마다 주는 상', '', `<ul class="ap-list">${view.fixed.map(row).join('')}</ul>`));
  if (view.announced.length) parts.push(sec('이번 게임의 예고 상', '', `<ul class="ap-list">${view.announced.map(row).join('')}</ul>`));
  else if (view.when) parts.push(sec('이번 게임의 예고 상', '', `<p class="ap-wait">📢 ${esc(view.when)} 시대가 되면 호야와 봄이가 알려 줘요!</p>`));
  if (view.secret > 0) {
    parts.push(sec(`비밀 상 ${view.secret}개`, '', `<ul class="ap-secret">${Array.from({ length: Math.min(view.secret, 6) }, () => '<li><span aria-hidden="true">?</span></li>').join('')}</ul><p class="ap-wait">어떤 상인지는 결과 발표에서 공개돼요.</p>`));
  }
  return `<div class="ap"><h3 class="ap-h">🎖️ 올해의 특별상</h3><p class="ap-lead">게임이 끝나면 상금을 받아요!</p>${parts.join('')}</div>`;
}
