export const TAU = Math.PI * 2;

export const rand = (min = 1, max) => (max === undefined ? Math.random() * min : min + Math.random() * (max - min));

export const pick = (list) => list[(Math.random() * list.length) | 0];

export const clamp = (value, min, max) => (value < min ? min : value > max ? max : value);
