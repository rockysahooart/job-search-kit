// Takes personal details out of feedback, in the browser, before it is encrypted.
// It errs on the side of removing too much. It can't recognize every name,
// so the page also shows the result and lets the person remove their own words.

const RULES = [
  // Keys and passwords first, so later rules don't split them.
  [/\b(pass(?:word|code|phrase)?|pwd|secret|token|api[ _-]?key|code)\b(\s*(?:is|was|[:=])\s*)["'“”]?[^\s"'“”]+/gi, "$1$2[removed]"],
  [/\b(?:sk|pk|ghp|gho|ghs|github_pat|xox[abp]|AKIA|AIza|eyJ)[-_A-Za-z0-9.]{12,}/g, "[key removed]"],
  [/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu, "[email removed]"],
  // Links, except the dashboard's own address on this computer.
  [/\b(?:https?:\/\/|www\.)(?!localhost\b|127\.0\.0\.1\b)[^\s<>"')]+/gi, "[link removed]"],
  [/\b(?:[a-z0-9-]+\.)+(?:com|org|net|io|co|ai|dev|app|me|edu|gov|us|uk|ca|in|space|design)(?:\/[^\s<>"')]*)?(?![\w.])/gi, "[link removed]"],
  // The account name inside a folder path.
  [/((?:\/Users\/|\/home\/|\\Users\\))[^\s/\\"')]+/gi, "$1[name removed]"],
  [/(^|\s)@[A-Za-z0-9_.-]{2,}/g, "$1[username removed]"],
  [/\b[A-Za-z0-9_-]*(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{24,}\b/g, "[key removed]"],
  // Phone, account and ID numbers: nine or more digits, with the usual separators.
  [/(?:\+|\(|\b)\d(?:[\s().-]{0,2}\d){8,}\b/g, "[number removed]"],
  [/\b\d{3}[-. ]\d{2}[-. ]\d{4}\b/g, "[number removed]"],
  [/\b\d{1,6}\s+(?:[NSEW]\.?\s+)?(?:[\p{L}\d.'-]+\s+){1,4}(?:street|st|avenue|ave|road|rd|lane|ln|drive|dr|boulevard|blvd|court|ct|way|place|pl|parkway|pkwy|terrace|circle|cir|highway|hwy)\b\.?/giu, "[address removed]"],
];

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The words the person asked to hide: each phrase, then each longer word in it. */
export function hidden(list) {
  const phrases = list.split(/[,\n]/).map((s) => s.trim()).filter((s) => s.length > 1);
  const words = phrases.flatMap((p) => p.split(/\s+/)).filter((w) => w.length > 2);
  return [...new Set([...phrases, ...words])].sort((a, b) => b.length - a.length);
}

export function clean(text, hide = []) {
  let out = text;
  for (const word of hide) {
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(word)}(?![\\p{L}\\p{N}])`, "giu"), "[name removed]");
  }
  for (const [find, put] of RULES) out = out.replace(find, put);
  return out;
}

const FIRST = "Amber Bold Brave Bright Calm Clever Coral Cosmic Crisp Curious Daring Eager Gentle Golden Happy Hazel Humble Indigo Jolly Kind Lively Lucky Mellow Merry Misty Noble Olive Patient Quiet Rapid Rosy Silver Sunny Swift Tidy Velvet Violet Warm Wild Witty".split(" ");
const SECOND = "Badger Beaver Bison Cedar Comet Crane Dolphin Falcon Fern Finch Fox Gecko Harbor Heron Ibis Juniper Kestrel Koala Lantern Lark Lynx Maple Marten Meadow Moose Newt Orchid Osprey Otter Panda Pebble Puffin Quail Raven River Robin Sparrow Tulip Walrus Willow".split(" ");

/** A made-up name. It is random, so it says nothing about the person or their computer. */
export function madeUpName() {
  const [a, b, c] = crypto.getRandomValues(new Uint32Array(3));
  return `${FIRST[a % FIRST.length]} ${SECOND[b % SECOND.length]} ${10 + (c % 90)}`;
}
