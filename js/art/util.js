export const TAU = Math.PI * 2;

export const rand = (min = 1, max) => (max === undefined ? Math.random() * min : min + Math.random() * (max - min));

export const pick = (list) => list[(Math.random() * list.length) | 0];

export const clamp = (value, min, max) => (value < min ? min : value > max ? max : value);

// Any CSS colour → [r, g, b], cached because themes reuse a handful of colours.
const colours = new Map();
let parser;
export function rgbOf(colour) {
  let rgb = colours.get(colour);
  if (!rgb) {
    parser ??= document.createElement('canvas').getContext('2d');
    parser.fillStyle = '#000';
    parser.fillStyle = colour;
    const value = parser.fillStyle; // "#rrggbb" or "rgba(r, g, b, a)"
    rgb = value[0] === '#'
      ? [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16))
      : value.match(/[\d.]+/g).slice(0, 3).map(Number);
    colours.set(colour, rgb);
  }
  return rgb;
}
