// Set pieces inside the cut-in window (DOM): job / card badge, 명절 정산 cards, lotto machine, houses, race, tickets, treasure chest, chimera,
// stamps, 쿠지 box, island wheel, trophy, hammer board. Mounted when the illustration starts (cutin2d.js `play`), so their timers run from there.
// `$.panels` = a 16:9 box inside the window (every size in cqw of that box), `$.fx` = the whole window (confetti, bursts), `$.extra` =
// rows inside the dialogue box, `$.say` = the column of sign + speech bubble.
import { won, esc } from '../format.js';
import { portraitHtml, hydratePortraits } from './chara.js';
import { screenShake } from './rig.js';
import { holidayTitle } from '../shared/cards.js';
import { hwatuFlipHtml, hwatuSvg, lottoBallHtml } from './cardArt.js';
import { houseInfo } from '../shared/family.js';
import { dolTableSvg, houseArtHtml, marketChartSvg } from './houseArt.js';
import { raceGateHtml, raceHtml, treasureArtHtml, treasureChestSvg } from './submapArt.js';
import { monsterInfo, weedGrade, weedPrompt } from '../shared/worldPlay.js';
import { gradeBadgeHtml, kujiBoxSvg, kujiPlushHtml, kujiTicketHtml, monsterArtHtml, passStampHtml, powerStars } from './worldArt.js';
import { islandPickPrompt } from '../shared/seniorPlay.js';
import { hammerBoardHtml, islandWheelHtml, trophyHtml } from './seniorArt.js';

/**
 * @param {{$: object, overlay: HTMLElement, getMeta: () => object, artFor: (kind: string, id: string) => string|null, audio: object|null,
 *   isReduced: () => boolean, isCur: (item: object) => boolean}} deps
 */
export function createPanels({ $, overlay, getMeta, artFor, audio, isReduced, isCur }) {
  // ---------- Stage 6: job badge, gold sparkle, news strip ----------
  function renderStage6(spec) {
    overlay.classList.toggle('gold', spec.fx === 'gold');
    if (spec.badge) {
      const b = spec.badge;
      const el = document.createElement('div');
      el.className = `ci-badge ${b.kind ?? ''}`;
      el.innerHTML = `<span class="ci-badge-ic">${b.img ? `<img src="${esc(b.img)}" alt="" decoding="async">` : esc(b.icon)}</span><span class="ci-badge-body"><b class="ci-badge-t">${esc(b.title)}</b>${
        b.stars ? `<span class="ci-badge-stars" aria-label="랭크">${esc(b.stars)}</span>` : ''
      }${b.sub ? `<small class="ci-badge-sub">${esc(b.sub)}</small>` : ''}</span>`;
      $.say.appendChild(el);
    }
    if (spec.fx === 'gold') {
      const g = document.createElement('div');
      g.className = 'ci-goldfx';
      g.innerHTML = Array.from({ length: 14 }, (_, i) => `<i style="--i:${i};--y:${12 + ((i * 37) % 70)}%">${i % 3 ? '✨' : '🌟'}</i>`).join('');
      $.fx.appendChild(g);
    }
    if (spec.news?.title) {
      const n = document.createElement('div');
      n.className = 'ci-news';
      n.innerHTML = `<span class="ci-news-tag">📰 속보</span><span class="ci-news-t">${esc(spec.news.title)}</span>`;
      $.panels.appendChild(n);
    }
  }

  // ---------- Stage 7: 명절 정산 (hwatu flip), 로또 추첨, holiday prompt deck ----------
  function renderStage7(item) {
    const { spec } = item;
    $.extra.innerHTML = '';
    if (spec.holiday) renderHoliday(item);
    if (spec.lotto) renderLotto(item);
    if (spec.prompt?.kind === 'holiday') {
      const deck = document.createElement('div');
      deck.className = 'ci-hw-deck';
      deck.innerHTML = [0, 1, 2].map((i) => `<span class="hw-deal" style="--i:${i}">${hwatuSvg(0, { back: true })}</span>`).join('');
      $.panels.appendChild(deck);
    }
  }

  /** 명절 정산 board: one column per character — face, 화투 card (flips one by one, the winner glows), 세뱃돈 / 잔소리 / 판돈 chips. */
  function renderHoliday(item) {
    const { rows, kind } = item.spec.holiday;
    const board = document.createElement('div');
    board.className = 'ci-hwrow ci-hboard';
    board.style.setProperty('--n', String(Math.max(1, rows.length)));
    let k = 0;
    board.innerHTML = `<div class="ci-hw-title">${esc(holidayTitle(kind))} · 🎴 고스톱</div><div class="ci-hcols">${rows
      .map(
        (r) => `<div class="ci-hcol${r.winner ? ' win' : ''}${r.char?.isMe ? ' me' : ''}"><b class="ci-hw-name">${r.winner ? '👑 ' : ''}${esc(r.name)}</b><span class="ci-hface">${r.char ? portraitHtml(r.char, { size: 84, crop: 'face' }) : ''}</span>${
          r.card != null ? `<span class="ci-hw-slot${r.winner ? ' win' : ''}">${hwatuFlipHtml(r.card, { delay: 500 + k++ * 420, win: r.winner })}<small class="ci-hw-k">${r.card}끗</small></span>` : '<span class="ci-hw-slot out">구경만</span>'
        }<span class="ci-chip ${r.winner ? 'plus' : r.net < 0 ? 'minus' : ''}">🎴 ${esc(r.stakeText)}${r.winText ? ` · ${esc(r.winText)}` : ''}</span>${r.sebae ? `<span class="ci-chip ${r.sebae.kind}">${esc(r.sebae.text)}</span>` : ''}${
          r.nagging ? `<span class="ci-chip stat stat-${esc(r.nagging.stat)} ${r.nagging.kind}">${esc(r.nagging.text)}</span>` : ''
        }${r.nagging?.line ? `<small class="ci-hres-q">“${esc(r.nagging.line)}”</small>` : ''}</div>`,
      )
      .join('')}</div>${rows.some((r) => r.card != null) ? '' : '<span class="ci-hw-none">이번 고스톱은 모두 구경만 했어요</span>'}`;
    $.panels.appendChild(board);
    hydratePortraits(board);
    if (isReduced()) board.querySelectorAll('.hw').forEach((h) => h.classList.add('flip'));
    else item.timers.push(setTimeout(() => isCur(item) && board.classList.add('go'), 60));
  }

  /** Lotto machine on the studio screen: balls drop one by one; entries (their numbers, hits, prize) in the box. */
  function renderLotto(item) {
    const { numbers, rows } = item.spec.lotto;
    const panel = document.createElement('div');
    panel.className = 'ci-lotto';
    panel.innerHTML = `<div class="ci-lotto-t">🎱 전국 로또 당첨 번호</div><div class="ci-lotto-balls">${numbers.map((n, i) => lottoBallHtml(n, { delay: 700 + i * 900 })).join('')}</div>`;
    $.panels.appendChild(panel);
    if (item.spec.lottoText?.length) {
      const p = document.createElement('p');
      p.className = 'ci-lotto-sum';
      p.textContent = item.spec.lottoText.join(' ');
      $.extra.appendChild(p);
    }
    if (rows.length) {
      const list = document.createElement('div');
      list.className = 'ci-lotto-rows';
      list.innerHTML = rows
        .map(
          (r, i) => `<div class="ci-lotto-row${r.prize > 0 ? ' won' : ''}${r.char?.isMe ? ' me' : ''}" style="--d:${900 + numbers.length * 900 + i * 250}ms"><span class="ci-hres-n">${esc(r.name)}</span><span class="ci-lotto-mine">${r.numbers
            .map((x) => lottoBallHtml(x.n, { hit: x.hit, small: true }))
            .join('')}</span><span class="ci-chip ${r.prize > 0 ? 'plus' : ''}">${r.matches}개 일치 · ${esc(r.prizeText)}</span></div>`,
        )
        .join('');
      $.extra.appendChild(list);
    }
  }

  // ---------- Stage 8: 집들이 party / hearts / heartbreak fx, house panel, market chart, 입양 파티, 고교 첫 친구 pairs ----------
  function renderStage8(item) {
    const { spec } = item;
    if (spec.prompt?.kind === 'house' && !spec.prompt.forMe?.length) {
      // 매물 prompt: the listed houses stand on the right side of the window (「매물」 signs)
      const ids = (spec.prompt.options ?? []).map((o) => o.houseId ?? (String(o.id).startsWith('buy:') ? String(o.id).slice(4) : null)).filter(Boolean).slice(0, 3);
      if (ids.length) {
        const row = document.createElement('div');
        row.className = 'ci-houserow';
        row.innerHTML = ids.map((id, i) => `<span class="ci-hr-item" style="--i:${i}">${houseArtHtml(id, { art: artFor('house', id), label: houseInfo(id, getMeta())?.name ?? id })}<i>매물</i></span>`).join('');
        $.panels.appendChild(row);
      }
    }
    overlay.classList.toggle('wedding', spec.fx8 === 'wedding');
    if (spec.fx8) {
      const fx = document.createElement('div');
      fx.className = `ci-famfx ${spec.fx8}`;
      const glyphs = spec.fx8 === 'wedding' ? ['🎊', '💐', '🎉', '💖', '✨', '🎊', '🌸'] : spec.fx8 === 'hearts' ? ['💗', '💕', '💖', '❤️', '💞'] : ['💔', '💧', '💔'];
      const n = spec.fx8 === 'heartbreak' ? 5 : 16;
      fx.innerHTML = `${spec.fx8 === 'wedding' ? '<span class="ci-wedframe" aria-hidden="true">🏡</span>' : ''}${Array.from(
        { length: n },
        (_, i) => `<i style="--i:${i};--x:${(i * 61) % 100}%;--d:${((i * 37) % 17) / 10}s">${glyphs[i % glyphs.length]}</i>`,
      ).join('')}`;
      $.fx.appendChild(fx);
    }
    if (spec.house) {
      const h = spec.house;
      const panel = document.createElement('div');
      panel.className = 'ci-house';
      panel.innerHTML = `${houseArtHtml(h.id, { art: h.art, label: h.name, cls: 'ci-house-art' })}<div class="ci-house-cap"><b>${esc(h.icon)} ${esc(h.name)}</b>${h.price ? `<small>${esc(won(h.price))}</small>` : ''}${
        h.tradeIn ? `<small class="trade">🔁 보상판매 +${esc(won(h.tradeIn))}</small>` : ''
      }${h.discount ? `<small class="disc">🎫 청약 -${esc(won(h.discount))}</small>` : ''}${h.value && h.value !== h.price ? `<small class="disc">💎 자산가치 ${esc(won(h.value))}</small>` : ''}</div>`;
      $.panels.appendChild(panel);
    }
    if (spec.market) {
      const panel = document.createElement('div');
      panel.className = `ci-market ${spec.market.dir}`;
      panel.innerHTML = `<div class="ci-market-t">🏠 부동산 시세</div>${marketChartSvg(spec.market.mult)}`;
      $.panels.appendChild(panel);
      if (spec.marketText?.length) {
        const p = document.createElement('p');
        p.className = 'ci-lotto-sum';
        p.textContent = spec.marketText.join(' ');
        $.extra.appendChild(p);
      }
    }
    if (spec.dol) {
      const panel = document.createElement('div');
      panel.className = 'ci-dol';
      panel.innerHTML = dolTableSvg();
      $.panels.appendChild(panel);
    }
    if (spec.pairs?.length) {
      const list = document.createElement('div');
      list.className = 'ci-pairs';
      list.innerHTML = spec.pairs
        .map(
          (pr, i) => `<div class="ci-pair${pr.char.isMe ? ' me' : ''}" style="--d:${300 + i * 220}ms"><span class="ci-pair-av">${portraitHtml(pr.char, { size: 30 })}</span><b>${esc(pr.char.name)}</b><span class="ci-pair-h">💘</span><span class="ci-pair-av">${
            pr.npc ? portraitHtml(pr.npc, { size: 30 }) : '💞'
          }</span><b>${esc(pr.partner.name)}</b><span class="ci-chip love">${esc(pr.partner.traitIcon)} ${esc(pr.partner.traitName)}${pr.partner.starsText ? ` ${esc(pr.partner.starsText)}` : ''}</span></div>`,
        )
        .join('');
      $.extra.appendChild(list);
      hydratePortraits(list);
    }
  }

  // ---------- Stage 9: horse race, wish sparkles, treasure chest, submap prompt props ----------
  function renderStage9(item) {
    const { spec } = item;
    overlay.dataset.submap = spec.submap ?? spec.prompt?.kind ?? '';
    if (spec.race) {
      const panel = document.createElement('div');
      panel.className = 'ci-race';
      panel.innerHTML = raceHtml(spec.race, { still: isReduced() });
      $.panels.appendChild(panel);
      // start after the entry squash; the plan decides who wins (same for every viewer)
      item.timers.push(setTimeout(() => isCur(item) && panel.firstElementChild?.classList.add('go'), isReduced() ? 0 : 450));
    }
    const sparkle = spec.fx9 === 'wish' || spec.fx9 === 'wishfail' || spec.ticket?.win || (spec.race?.won && spec.bigWin);
    if (sparkle) {
      const kind = spec.fx9 === 'wishfail' ? 'wishfail' : 'wish';
      const fx = document.createElement('div');
      fx.className = `ci-wishfx ${kind}`;
      const glyphs = kind === 'wish' ? (spec.fx9 === 'wish' ? ['✨', '🌟', '✨', '💫'] : ['💰', '✨', '🎉', '💵']) : ['🍂', '💧'];
      fx.innerHTML = Array.from({ length: kind === 'wish' ? 14 : 5 }, (_, i) => `<i style="--i:${i};--x:${(i * 53) % 100}%">${glyphs[i % glyphs.length]}</i>`).join('');
      $.fx.appendChild(fx);
    }
    if (spec.lottoNums?.length) {
      const panel = document.createElement('div');
      panel.className = 'ci-lotto small9';
      panel.innerHTML = `<div class="ci-lotto-balls">${spec.lottoNums.map((n, i) => lottoBallHtml(n, { delay: 500 + i * 500 })).join('')}</div>`;
      $.panels.appendChild(panel);
    }
    if (spec.ticket) {
      const tk = spec.ticket;
      const rankText = { jackpot: '1등', second: '2등', third: '3등' }[tk.rank] ?? (tk.win ? '당첨' : '');
      const panel = document.createElement('div');
      panel.className = `ci-ticket${tk.win ? ' win' : ''}${tk.jackpot ? ' jackpot' : ''}`;
      panel.innerHTML = `<span class="ci-tk-head">🎟️ 인생역전 로또</span><span class="ci-tk-scratch" aria-hidden="true"></span><b class="ci-tk-res">${tk.win ? `🎉 ${esc(rankText)} ${tk.prize ? esc(won(tk.prize)) : ''}` : '꽝… 다음 기회에'}</b>`;
      $.panels.appendChild(panel);
      item.timers.push(setTimeout(() => isCur(item) && panel.classList.add('scratched'), isReduced() ? 0 : 900));
    }
    if (spec.treasure) {
      const t = spec.treasure;
      const panel = document.createElement('div');
      panel.className = 'ci-treasure';
      panel.innerHTML = `<span class="ci-chest">${treasureChestSvg()}</span><span class="ci-chest open">${treasureChestSvg({ open: true })}</span>${treasureArtHtml(t.id, { art: t.art, meta: getMeta(), cls: 'ci-tr-item' })}<b class="ci-tr-name">${esc(t.name)}</b>`;
      $.panels.appendChild(panel);
      item.timers.push(setTimeout(() => isCur(item) && panel.classList.add('opened'), isReduced() ? 0 : 900));
    }
    if (spec.prompt?.kind === 'reversal' && (spec.prompt.options ?? []).some((o) => String(o.id).startsWith('horse:'))) {
      const gate = document.createElement('div');
      gate.className = 'ci-race gate';
      gate.innerHTML = raceGateHtml();
      $.panels.appendChild(gate);
    }
  }

  // ---------- 세계 설정 (🐹 치이카와 모드): 토벌 chimera, 풀뽑기 stamp / badge, 쿠지 box ----------
  function renderWorld(item) {
    const { spec } = item;
    overlay.dataset.world = spec.hunt ? (spec.hunt.win ? 'hunt-win' : 'hunt-lose') : spec.weed ? `weed-${spec.weed.action === 'exam' ? (spec.weed.pass ? 'pass' : 'fail') : 'work'}` : spec.kuji ? 'kuji' : spec.prompt?.kind === 'hunt' || spec.prompt?.kind === 'weed' ? `${spec.prompt.kind}-prompt` : '';
    const later = (fn, ms) => item.timers.push(setTimeout(() => isCur(item) && fn(), isReduced() ? 0 : ms));
    // the hunt prompt: the chimera faces the character from the right side of the window
    if (spec.prompt?.kind === 'hunt') {
      const m = monsterInfo(spec.prompt.context?.monsterId ?? spec.prompt.options?.find((o) => o.id === 'fight')?.monsterId, getMeta());
      const foe = document.createElement('div');
      foe.className = `ci-foe p-${m.power}`;
      foe.innerHTML = `${monsterArtHtml(m.id, { art: artFor('monster', m.id), mood: 'idle', name: m.name })}<b class="ci-foe-name">${esc(m.icon)} ${esc(m.name)}</b><small class="ci-foe-stars">${powerStars(m.power)}</small>`;
      $.panels.appendChild(foe);
    }
    if (spec.prompt?.kind === 'weed') {
      const v = weedPrompt(spec.prompt);
      const panel = document.createElement('div');
      panel.className = 'ci-weedpanel';
      panel.innerHTML = gradeBadgeHtml(v.level);
      $.panels.appendChild(panel);
    }
    if (spec.hunt) {
      const h = spec.hunt;
      const foe = document.createElement('div');
      foe.className = `ci-foe p-${h.power} ${h.win ? 'win' : 'lose'}`;
      foe.innerHTML = monsterArtHtml(h.monsterId, { art: h.art, mood: 'idle', name: h.name });
      $.panels.appendChild(foe);
      // the fight: a clash star, then the chimera poofs away (+ coins) or gloats over the tumbled character
      const clash = document.createElement('div');
      clash.className = 'ci-clash';
      clash.textContent = '💥';
      $.panels.appendChild(clash);
      later(() => {
        foe.classList.add('after'); // CSS: .win.after → the chimera poofs away, .lose.after → it gloats
        if (h.win) {
          const coins = document.createElement('div');
          coins.className = 'ci-coins';
          coins.innerHTML = Array.from({ length: 12 }, (_, i) => `<i style="--i:${i};--x:${(i * 47) % 100}%">${i % 3 ? '💰' : '✨'}</i>`).join('');
          $.fx.appendChild(coins);
        } else {
          const main = item.els?.find((e) => e.m.char.id === spec.currentId) ?? item.els?.[0];
          main?.slot?.classList.add('tumble');
        }
      }, 1100);
    }
    if (spec.weed) {
      const w = spec.weed;
      if (w.action === 'exam') {
        const panel = document.createElement('div');
        panel.className = `ci-weedpanel exam ${w.pass ? 'pass' : 'fail'}`;
        panel.innerHTML = `${passStampHtml(w.pass, { grade: w.pass ? w.grade : weedGrade(w.target) })}${w.pass ? gradeBadgeHtml(w.level) : ''}`;
        $.panels.appendChild(panel);
        later(() => panel.classList.add('stamped'), 700);
        if (w.pass && w.level >= 5) {
          const fx = document.createElement('div');
          fx.className = 'ci-wishfx wish';
          fx.innerHTML = Array.from({ length: 14 }, (_, i) => `<i style="--i:${i};--x:${(i * 53) % 100}%">${['🌿', '✨', '🌾', '🎉'][i % 4]}</i>`).join('');
          $.fx.appendChild(fx);
        }
      } else {
        const fx = document.createElement('div');
        fx.className = 'ci-weedwork';
        fx.innerHTML = Array.from({ length: 8 }, (_, i) => `<i style="--i:${i};--x:${12 + ((i * 41) % 70)}%">🌿</i>`).join('');
        $.fx.appendChild(fx);
      }
    }
    if (spec.kuji) renderKuji(item);
  }

  // ---------- 노년 역전: 한방역전섬 wheel, 노년 대회 trophy, 경매 hammer board ----------
  function renderSenior(item) {
    const { spec } = item;
    const pk = spec.prompt?.kind;
    overlay.dataset.senior = spec.island
      ? `island-${spec.island.result}`
      : spec.contest
        ? `contest-${spec.contest.place ?? 'out'}`
        : spec.auction
          ? `auction-${spec.auction.fake ? 'fake' : spec.auction.big ? 'big' : spec.auction.cheap ? 'cheap' : 'sold'}`
          : ['island', 'islandPick', 'contest', 'auction'].includes(pk)
            ? `${pk}-prompt`
            : '';
    const later = (fn, ms) => item.timers.push(setTimeout(() => isCur(item) && fn(), isReduced() ? 0 : ms));
    const burst = (cls, glyphs, n = 14) => {
      const fx = document.createElement('div');
      fx.className = `ci-wishfx ${cls}`;
      fx.innerHTML = Array.from({ length: n }, (_, i) => `<i style="--i:${i};--x:${(i * 53) % 100}%">${glyphs[i % glyphs.length]}</i>`).join('');
      $.fx.appendChild(fx);
    };
    // the 행운의 숫자 pad: the wheel waits in the window (no number lit yet)
    if (pk === 'islandPick') {
      const v = islandPickPrompt(spec.prompt);
      const panel = document.createElement('div');
      panel.className = 'ci-island idle';
      panel.innerHTML = `${islandWheelHtml({ covers: [], roll: 1 })}<b class="ci-island-bet">${esc(v.icon)} ×${esc(v.mult)}</b>`;
      $.panels.appendChild(panel);
    }
    if (spec.island && !spec.island.retire) {
      const o = spec.island;
      const panel = document.createElement('div');
      panel.className = `ci-island ${o.win ? 'win' : 'lose'}${o.jackpot ? ' jackpot' : ''}${o.bust ? ' bust' : ''}`;
      panel.innerHTML = islandWheelHtml(o);
      $.panels.appendChild(panel);
      const wheel = panel.querySelector('.isl-wheel');
      if (isReduced()) wheel?.classList.add('spin', 'instant');
      else requestAnimationFrame(() => requestAnimationFrame(() => wheel?.classList.add('spin')));
      later(() => {
        panel.classList.add('done');
        if (o.jackpot) {
          burst('wish', ['💰', '💥', '✨', '🎉'], 18);
          screenShake($.win, { amp: 9, ms: 420 });
        } else if (o.win) burst('wish', ['💰', '✨'], 10);
        else if (o.bust) burst('wishfail rain', ['💧', '🌾', '🥔'], 16);
      }, 2400);
    }
    if (spec.contest) {
      const c = spec.contest;
      const panel = document.createElement('div');
      panel.className = `ci-contest p-${c.place ?? 0}`;
      panel.innerHTML = `${trophyHtml(c.place)}<b class="ct-label">${esc(c.theme.icon)} ${esc(c.theme.name)} · ${esc(c.label)}</b>`;
      $.panels.appendChild(panel);
      later(() => {
        panel.classList.add('shown');
        if (c.place === 1) burst('wish', ['🎉', '✨', '🏆'], 12);
      }, 600);
    }
    if (spec.auction) {
      const panel = document.createElement('div');
      panel.className = 'ci-auction';
      panel.innerHTML = hammerBoardHtml(spec.auction, spec.auction.hammer);
      $.panels.appendChild(panel);
      later(() => {
        panel.classList.add('struck');
        if (spec.auction.big) burst('wish', ['💰', '✨', '🔨'], 12);
      }, 1200);
    }
  }

  /** 쿠지 box in the window: one ticket per holder peeled in turn; rows (rank, prize chips, line) in the box; 1등 → plush + confetti. */
  function renderKuji(item) {
    const { rows, jackpot } = item.spec.kuji;
    const panel = document.createElement('div');
    panel.className = 'ci-kuji';
    panel.innerHTML = `<div class="ci-kuji-box">${kujiBoxSvg()}</div><div class="ci-kuji-tix">${rows
      .map((r, i) => `<span class="ci-kuji-slot${r.char?.isMe ? ' me' : ''}">${kujiTicketHtml(r, { delay: 900 + i * 700 })}<b class="ci-kuji-n">${esc(r.name)}</b></span>`)
      .join('')}${rows.length ? '' : '<span class="ci-hw-none">이번엔 응모권을 가진 사람이 없어요</span>'}</div>`;
    $.panels.appendChild(panel);
    const peel = () => isCur(item) && panel.classList.add('go');
    if (isReduced()) peel();
    else item.timers.push(setTimeout(peel, 60));
    if (jackpot) {
      const revealAt = 900 + rows.findIndex((r) => r.jackpot) * 700 + 700;
      item.timers.push(
        setTimeout(() => {
          if (!isCur(item)) return;
          const big = document.createElement('div');
          big.innerHTML = kujiPlushHtml(jackpot.title);
          const plush = big.firstElementChild;
          $.panels.appendChild(plush);
          const fx = document.createElement('div');
          fx.className = 'ci-famfx wedding kuji';
          fx.innerHTML = Array.from({ length: 16 }, (_, i) => `<i style="--i:${i};--x:${(i * 61) % 100}%;--d:${((i * 37) % 17) / 10}s">${['🎊', '🎉', '✨', '🧸', '🎊'][i % 5]}</i>`).join('');
          $.fx.appendChild(fx);
          audio?.play('fanfare');
        }, isReduced() ? 0 : revealAt),
      );
    }
    if (item.spec.kujiText?.length) {
      const p = document.createElement('p');
      p.className = 'ci-lotto-sum';
      p.textContent = item.spec.kujiText.join(' ');
      $.extra.appendChild(p);
    }
    if (rows.length) {
      const list = document.createElement('div');
      list.className = 'ci-lotto-rows ci-kuji-rows';
      list.innerHTML = rows
        .map(
          (r, i) => `<div class="ci-lotto-row${r.won ? ' won' : ''}${r.char?.isMe ? ' me' : ''}" style="--d:${900 + rows.length * 700 + i * 250}ms"><span class="ci-hres-n">${esc(r.name)}</span><span class="ci-chip kuji-rank r-${esc(r.rank)}">${esc(r.icon)} ${esc(r.label)}</span><span class="ci-kuji-prize">${esc(r.title)}</span>${r.chips
            .map((c) => `<span class="ci-chip ${esc(c.kind)}">${esc(c.text)}</span>`)
            .join('')}${r.line ? `<small class="ci-hres-q">“${esc(r.line)}”</small>` : ''}</div>`,
        )
        .join('');
      $.extra.appendChild(list);
    }
  }

  return {
    /** Everything the spec asks for (a decision: the props of its kind). */
    render(item) {
      renderStage6(item.spec);
      renderStage7(item);
      renderStage8(item);
      renderStage9(item);
      renderWorld(item);
      renderSenior(item);
    },
  };
}
