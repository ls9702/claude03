// Player colours: one per character, by the character's order in the room (max 8). Pure. Used by the plate, pin, car, box side bars,
// podium and ranking, so a player always finds "my colour".
//
//   playerColor(room, 'c3')  → {main, dark, light, name, index}   (order of room.characters)
//   playerColor(2)           → the colour of the third character
import { mixHex } from './theme.js';

const make = (main, name, index) => Object.freeze({ main, dark: mixHex(main, '#1b1024', 0.42), light: mixHex(main, '#ffffff', 0.72), name, index });

export const PLAYER_COLORS = Object.freeze(
  [
    ['#5236ff', '보라'],
    ['#e5252a', '빨강'],
    ['#f08a18', '주황'],
    ['#2fa84f', '초록'],
    ['#ec3f96', '분홍'],
    ['#12a5dd', '하늘'],
    ['#d9ab00', '노랑'],
    ['#8a4b2a', '갈색'],
  ].map(([main, name], i) => make(main, name, i)),
);

/** Position of a character in the room (creation order); −1 when unknown. */
export const characterIndex = (room, charId) => (room?.characters ?? []).findIndex((c) => c?.id === charId);

/**
 * @param {object|number} roomOrIndex a room (then `charId` is needed) or the character's 0-based order
 * @param {string} [charId]
 */
export function playerColor(roomOrIndex, charId) {
  const i = typeof roomOrIndex === 'number' ? roomOrIndex : characterIndex(roomOrIndex, charId);
  const n = PLAYER_COLORS.length;
  return PLAYER_COLORS[Number.isInteger(i) && i >= 0 ? i % n : 0];
}

/** Inline custom properties for one character: `style="${playerColorVars(c)}"` → --pc, --pc-d, --pc-l (plate.css, .gx-box --bar). */
export const playerColorVars = (c) => `--pc:${c.main};--pc-d:${c.dark};--pc-l:${c.light};--bar:${c.main}`;
