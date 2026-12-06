"use strict";

const INVIS = /[\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const LEET = { "4": "a", "@": "a", "^": "a", "8": "b", "(": "c", "3": "e", "€": "e", "1": "i", "!": "i", "|": "l", "0": "o", "*": "o", "°": "o", "5": "s", "$": "s", "7": "t", "+": "t", "2": "z" };
const HOMO = { "а": "a", "е": "e", "о": "o", "с": "c", "х": "x", "і": "i", "ѕ": "s", "ԁ": "d", "ɡ": "g", "у": "y", "һ": "h", "ⅿ": "m", "н": "n", "г": "g", "р": "r", "к": "k", "т": "t", "м": "m", "д": "d", "б": "b", "и": "i", "ё": "e", "ф": "f", "э": "e", "ц": "c" };
const SLURS_HARD = ["nigg", "fagg", "kike", "wetback", "towelhead", "beaner", "chink", "gook", "trann"];
const SLURS_SOFT = ["fag", "spic", "coon", "jap", "retard", "dyke", "polack", "negro", "cracker", "gyp", "niger"];
const SEXUAL = ["porn", "xxx", "onlyfans", "xvideos", "xhamster", "pornhub", "redtube", "youjizz", "chaturbate", "stripchat", "brazzers", "hentai", "e6zi", "ruleea", "nsfw", "nudes", "nude", "nudity", "masturbat", "orgasm", "blowjob", "handjob", "dildo"];
const SEXUAL_WORDS = ["sex", "sexting", "sext", "erotic", "horny", "penis", "vagina", "anal", "naked"];
const DIRECTED_ABUSE = /\b(?:fuck\s+(?:you|u|off)|(?:you|u|your|youre)\s+(?:are\s+|re\s+|a\s+|an\s+|such\s+|so\s+)*(?:fucking\s+)?(?:bitch|asshole|idiot|stupid|worthless|trash|whore)|(?:kill|hurt)\s+(?:yourself|urself|your\s+self))\b/;
const MINOR_INTEREST = /\b(?:i|im|iam|we)\s+(?:(?:really|just|only)\s+)?(?:like|love|want|prefer|attracted\s+to|have\s+a\s+crush\s+on)\s+(?:(?:really|very)\s+)?(?:little|young|underage|minor)\s+(?:kids?|children|boys?|girls?|teens?|minors?)\b/;
const MINOR_INTEREST_COMPACT = /(?:ilike|ilove|iwant|iprefer|iattractedto|imattractedto|ihaveacrushon)(?:really|very)?(?:little|litle|young|underage|minor)(?:kids?|children|boys?|girls?|teens?|minors?)/;
const MINOR_ATTRACTION = /\b(?:attracted\s+to|crush\s+on)\s+(?:kids?|children|minors?)\b/;

function langscore(text) {
  let s = String(text).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  s = s.replace(INVIS, "");
  s = [...s].map((ch) => HOMO[ch] || ch).join("");
  const mapped = [...s].map((ch) => LEET[ch] || ch).join("");
  const condensed = mapped.replace(/[^a-z0-9]/g, "");
  const collapsed = condensed.replace(/(.)\1+/g, "$1");
  const spaced = mapped.replace(/[^a-z0-9]+/g, " ").trim();
  const spacedcol = spaced.split(" ").map((w) => w.replace(/(.)\1+/g, "$1")).join(" ");
  const hit = (word) => condensed.includes(word) || collapsed.includes(word);
  const hitbound = (word) => {
    const re = new RegExp("(^| )" + word + "( |$)");
    return re.test(spaced) || re.test(spacedcol);
  };
  if (SLURS_HARD.some(hit) || SLURS_SOFT.some(hitbound)) return "slur";
  if (SEXUAL.some(hit) || SEXUAL_WORDS.some(hitbound)) return "sexual content";
  if (MINOR_INTEREST.test(spaced) || MINOR_INTEREST_COMPACT.test(condensed) || MINOR_ATTRACTION.test(spaced)) return "unsafe content involving minors";
  if (DIRECTED_ABUSE.test(spaced) || DIRECTED_ABUSE.test(spacedcol)) return "targeted abuse";
  return "";
}

function createSpamGuard(clock = Date.now) {
  const recent = new Map();
  function check(name, text) {
    const now = clock();
    const messages = (recent.get(name) || []).filter((entry) => now - entry.time < 60000);
    const clean = text.normalize("NFKC").toLowerCase().replace(/[\p{Cf}\p{M}]/gu, "");
    const normalized = clean.replace(/[\s\p{P}\p{S}]+/gu, " ").trim()
      .replace(/([a-z0-9])\1{2,}/g, "$1$1") || clean.replace(/\s+/g, "");
    if (/(\S)\1{19,}/u.test(text)) return "repeated characters; slow down";
    if (messages.filter((entry) => now - entry.time < 12000).length >= 4
        || messages.length >= 12) return "too many messages; slow down";
    if (normalized && messages.filter((entry) => entry.text === normalized).length >= 2) return "repeated messages; slow down";
    messages.push({ time: now, text: normalized });
    recent.set(name, messages);
    return "";
  }
  function prune() {
    const cutoff = clock() - 60000;
    for (const [name, messages] of recent) {
      if (!messages.some((entry) => entry.time > cutoff)) recent.delete(name);
    }
  }
  return { check, prune };
}

module.exports = { langscore, createSpamGuard };
