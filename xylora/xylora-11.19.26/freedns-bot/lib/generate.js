const DEFAULT_SEEDS = [
  'google.com',
  'bing.com',
  'youtube.com',
  'wikipedia.org',
  'github.com',
  'stackoverflow.com',
  'mozilla.org',
  'cloudflare.com',
  'microsoft.com',
  'apple.com',
  'amazon.com',
  'khanacademy.org',
  'duolingo.com',
  'kahoot.com',
  'quizlet.com',
  'britannica.com',
  'nationalgeographic.com',
  'nasa.gov',
  'noaa.gov',
  'si.edu',
  'archive.org',
  'openai.com',
  'python.org',
  'nodejs.org',
  'npmjs.com',
  'w3schools.com',
  'codecademy.com',
  'coursera.org',
  'edx.org',
  'ted.com',
  'spotify.com',
  'twitch.tv',
  'reddit.com',
  'discord.com',
  'roblox.com',
  'coolmathgames.com',
  'pbskids.org',
  'scratch.mit.edu',
];

const LABEL_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
const LABEL_START = 'abcdefghijklmnopqrstuvwxyz';

export function getSeeds(envValue = '') {
  const custom = String(envValue ?? '')
    .split(/[\s,]+/)
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);

  return custom.length ? custom : DEFAULT_SEEDS;
}

export function randomLabel(minLength = 7, maxLength = 14) {
  const length = minLength + Math.floor(Math.random() * (maxLength - minLength + 1));
  let label = LABEL_START[Math.floor(Math.random() * LABEL_START.length)];
  for (let index = 1; index < length; index += 1) {
    label += LABEL_CHARS[Math.floor(Math.random() * LABEL_CHARS.length)];
  }
  return label;
}

export function generateSubdomains(parents, count) {
  const out = new Set();
  if (!parents.length || count <= 0) return [];

  while (out.size < count) {
    const parent = parents[Math.floor(Math.random() * parents.length)];
    out.add(`${randomLabel()}.${parent}`);
  }

  return [...out];
}
