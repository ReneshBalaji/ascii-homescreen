// The line at the top of the page. A new one is picked on every new tab, always from
// lines that fit the time of day (plus a few for particular days of the week).
// "{n}" becomes ", <name>" when a name is set in Settings.

const BY_HOUR = [
  [0, 3, ['Still up{n}?', "It's past midnight{n}.", "Can't sleep{n}?", 'Night owl mode{n}?', 'Burning the midnight oil{n}?', 'One more tab, then bed{n}?', "The world's asleep{n}. You're not."]],
  [3, 5, ['Still up, or up already{n}?', 'Quiet hours{n}.', "The sun's not even up{n}.", 'Early bird{n}?']],
  [5, 9, ['Good morning{n}.', 'Rise and shine{n}.', 'Morning{n}. Coffee first?', 'Fresh start{n}.', 'Early start today{n}?']],
  [9, 12, ["Morning{n}. What's first?", "Let's get going{n}.", 'Good morning{n}.', 'Ready when you are{n}.', 'What are we working on{n}?']],
  [12, 14, ['Good afternoon{n}.', 'Lunch break{n}?', 'Halfway through the day{n}.', "Afternoon{n}. What's next?"]],
  [14, 17, ['Back at it{n}?', 'Afternoon{n}. Keep going.', 'Still going strong{n}?', 'What are we looking up{n}?', 'Good afternoon{n}.']],
  [17, 20, ['Good evening{n}.', 'Evening{n}. How was today?', 'Winding down{n}?', 'Long day{n}?']],
  [20, 22, ["Evening{n}. What's on your mind?", 'Late study session{n}?', 'Relaxing tonight{n}?', 'Good evening{n}.']],
  [22, 24, ['Still up{n}?', 'Getting late{n}.', 'One more thing before bed{n}?', 'Late one tonight{n}?', "Don't stay up too late{n}."]],
];

// [days (0 = Sunday), from hour, to hour, lines]
const BY_DAY = [
  [[1], 5, 12, ['Happy Monday{n}.', "New week{n}. Let's go."]],
  [[5], 12, 24, ['Happy Friday{n}.', 'Almost the weekend{n}.']],
  [[0, 6], 7, 20, ['Happy {day}{n}.', 'Weekend mode{n}?']],
  [[0], 18, 24, ['Ready for the week{n}?']],
];

const LAST_KEY = 'lastCaption';

export const periodOf = (date) => BY_HOUR.findIndex(([from, to]) => date.getHours() >= from && date.getHours() < to);

export function pickCaption(date = new Date()) {
  const hour = date.getHours();
  const pool = [...BY_HOUR[periodOf(date)][2]];
  for (const [days, from, to, lines] of BY_DAY) {
    if (days.includes(date.getDay()) && hour >= from && hour < to) pool.push(...lines);
  }

  // don't show the same line twice in a row
  let last = '';
  try {
    last = localStorage.getItem(LAST_KEY) || '';
  } catch {
    // storage unavailable: repeats are fine
  }
  const choices = pool.length > 1 ? pool.filter((line) => line !== last) : pool;
  const line = choices[(Math.random() * choices.length) | 0];
  try {
    localStorage.setItem(LAST_KEY, line);
  } catch {
    // ignore
  }
  return line.replace('{day}', date.toLocaleDateString([], { weekday: 'long' }));
}

export const withName = (line, name) => line.replace('{n}', name ? `, ${name}` : '');
