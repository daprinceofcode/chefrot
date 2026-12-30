const IGNORED_LINK_HOSTS = [
  'instagram.com',
  'facebook.com',
  'fb.watch',
  'tiktok.com',
  'youtube.com',
  'youtu.be',
  'twitter.com',
  'x.com',
  'threads.net',
  'pinterest.com',
  'snapchat.com',
  'spotify.com',
  'apple.com',
  'amazon.com',
  'amzn.to',
  'shopltk.com',
  'liketk.it',
  'linktr.ee',
  'beacons.ai',
  'stan.store',
  'patreon.com',
  'bio.site',
  'lnk.bio',
];

function isIgnoredHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^www\./, '');
  return IGNORED_LINK_HOSTS.some((blocked) => host === blocked || host.endsWith(`.${blocked}`));
}

/**
 * Extract up to 3 likely recipe website URLs from an Instagram caption,
 * including bare links written without https:// (e.g. "cjeatsrecipes.com/easy-fried-chicken/").
 * Skips social media profiles, link-in-bio aggregators, and affiliate shopping links.
 */
export function extractWebsiteUrlsFromCaption(text: string): string[] {
  const raw = (text || '').trim();
  if (!raw) return [];

  const candidates: string[] = [];
  const seen = new Set<string>();

  const pushIfValid = (rawCandidate: string) => {
    const cleaned = rawCandidate.replace(/[.,;:!?)'"\]}]+$/, '').trim();
    if (!cleaned) return;
    const withScheme = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
    try {
      const parsed = new URL(withScheme);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
      if (isIgnoredHost(parsed.hostname)) return;
      // Avoid bare domains with no path unless prefixed with http/https or www.
      if (!/^https?:\/\//i.test(cleaned) && !/^www\./i.test(cleaned) && parsed.pathname === '/') {
        return;
      }
      const key = parsed.toString().replace(/\/$/, '').toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        candidates.push(parsed.toString());
      }
    } catch {
      // Skip malformed match
    }
  };

  // Pass 1: Explicit http/https URLs
  const explicitRe = /https?:\/\/[^\s<>"')\]}]+/gi;
  let m: RegExpExecArray | null;
  while ((m = explicitRe.exec(raw)) !== null) {
    pushIfValid(m[0]);
  }

  // Pass 2: Bare domain links (avoid emails like name@domain.com)
  const bareRe =
    /(^|[\s(])((?:www\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:com|net|org|co|io|recipes|kitchen|food|blog|cooking|eats|bake|me|us|uk|ca|au|info|tv|app)(?:\/[^\s<>"')\]}]*)?)/gi;
  while ((m = bareRe.exec(raw)) !== null) {
    const prefix = m[1] || '';
    const matchStart = m.index + prefix.length;
    if (matchStart > 0 && raw[matchStart - 1] === '@') continue;
    pushIfValid(m[2]);
  }

  return candidates.slice(0, 3);
}

const CAPTION_UNIT_RE =
  /\b(?:tsp|tbsp|teaspoons?|tablespoons?|cups?|oz|ounces?|lb|lbs|pounds?|g|grams?|kg|ml|l|liters?|cloves?|pinch(?:es)?|dash(?:es)?|cans?|jars?|bunch(?:es)?|slices?|sticks?|sprigs?|stalks?)\.?(?=\s|$|[,;.)])/i;

/**
 * Quick heuristic to determine whether a Reel caption already contains
 * a recipe ingredient list (so we don't unnecessarily chase links or run OCR).
 */
export function captionLooksLikeRecipe(caption: string): boolean {
  const raw = (caption || '').trim();
  if (!raw) return false;

  const lines = raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let measuredLines = 0;
  let sawIngHeader = false;
  let linesAfterHeader = 0;

  for (const line of lines) {
    if (/^(?:ingredients?|what you(?:'ll| will)? need)\s*(?::|$)/i.test(line)) {
      // Ignore teaser headers like "Ingredients in the video" / "Ingredients in bio"
      if (/\b(?:in (?:the )?(?:video|bio|caption|comments)|linked? (?:in|below)|below\s*[👇⬇️]*)\b/i.test(line)) {
        continue;
      }
      sawIngHeader = true;
      continue;
    }

    if (sawIngHeader && !line.startsWith('#') && !/^(?:follow|save|comment|link in bio)/i.test(line)) {
      linesAfterHeader += 1;
    }

    const stripped = line.replace(/^[\s•·\-–—*◦▪✓✔□☐]+\s*/, '');
    const startsWithQty = /^(?:\d+(?:\s+\d+\/\d+|\s*[¼½¾⅓⅔⅛]|\/\d+|\.\d+)?|[¼½¾⅓⅔⅛])\s+[a-zA-Z]/.test(stripped);
    if (startsWithQty && CAPTION_UNIT_RE.test(stripped)) {
      measuredLines += 1;
    }
  }

  return measuredLines >= 2 || (sawIngHeader && linesAfterHeader >= 2);
}

const GENERIC_NON_TITLE_RE =
  /^(?:untitled(?:\s+reel)?(?:\s+recipe)?|recipe|full\s+recipe|the\s+recipe|easy\s+recipe|ingredients?|instructions?|directions?|method|steps?|caption|video|reel|post|instagram|tiktok|youtube|facebook|link\s+in\s+bio|see\s+(?:caption|below)|check\s+caption|check\s+bio|read\s+(?:caption|below)|recipe\s+(?:below|in\s+bio|in\s+caption)|get\s+(?:the\s+|this\s+|my\s+)?(?:full\s+)?recipe|grab\s+(?:the\s+|this\s+|my\s+)?(?:full\s+)?recipe)$/i;

const NON_TITLE_SINGLE_WORDS = new Set([
  'get',
  'grab',
  'check',
  'click',
  'tap',
  'please',
  'just',
  'try',
  'make',
  'watch',
  'follow',
  'comment',
  'drop',
  'type',
  'reply',
  'save',
  'share',
  'tag',
  'want',
  'need',
  'love',
  'stop',
  'wait',
  'hey',
  'guys',
  'wow',
  'omg',
  'yum',
  'yummy',
  'pov',
  'here',
  'heres',
  'this',
  'that',
  'the',
  'how',
  'let',
  'lets',
  'see',
  'read',
  'find',
  'visit',
  'head',
  'link',
  'bio',
  'more',
  'info',
  'details',
  'below',
  'above',
  'now',
  'today',
  'tonight',
]);

const LEADING_CTA_PREFIX_RE =
  /^(?:(?:to\s+)?(?:get|grab|find|check\s+out|see|view|read)\s+(?:the\s+|this\s+|my\s+)?(?:full\s+)?recipe(?:\s+(?:is\s+)?(?:in\s+(?:my\s+)?bio|linked?(?:\s+(?:in|below))?|below|in\s+the\s+comments?|on\s+my\s+(?:website|blog|site|page)|at\s+(?:the\s+)?link))?|link\s+in\s+(?:my\s+)?bio|full\s+recipe)\s*[:|•·\-–—!.]+\s*/i;

const TITLE_CTA_STRIP_RES: RegExp[] = [
  /(?:^|\s*[.!?|•·\-–—,:]\s*|\s+)(?:(?:please|just)\s+)?(?:comment|drop|type|reply)\s+(?:["'“”‘’]?[a-z0-9_]+["'“”‘’]?\s+)?(?:below\s+)?(?:and\s+i(?:['’]?ll|\s+will)|to\s+get|for\s+(?:the|a|my))\b.*$/i,
  /(?:^|\s*[.!?|•·\-–—,:]\s*|\s+)(?:(?:please|just)\s+)?(?:comment|drop|type|reply)\s+["'“”‘’]?recipe["'“”‘’]?\b.*$/i,
  /(?:^|\s*[.!?|•·\-–—,:]\s*|\s+)i['’]?ll\s+(?:dm|send|message)\s+you\b.*$/i,
  /(?:^|\s*[.!?|•·\-–—,:]\s*|\s+)dm\s+me\b.*$/i,
  /(?:^|\s*[.!?|•·\-–—,:]\s*|\s+)(?:(?:to\s+)?(?:get|grab|find|check\s+out|see|view|read)\s+)?(?:the\s+|this\s+|my\s+)?(?:full\s+)?recipe\s+(?:is\s+)?(?:in\s+(?:my\s+)?bio|linked?\s+(?:in|below)|below|in\s+the\s+comments?|on\s+my\s+(?:website|blog|site|page)|at\s+(?:the\s+)?link|by\s+commenting\b)\b.*$/i,
  /(?:^|\s*[.!?|•·\-–—,:]\s*|\s+)(?:(?:click|tap|check(?:\s+out)?|visit|head\s+to|go\s+to)\s+(?:the\s+)?)?link\s+in\s+(?:my\s+)?bio\b.*$/i,
  /(?:^|\s*[.!?|•·\-–—,:]\s*|\s+)follow\s+(?:me\s+)?for\s+more\b.*$/i,
  /(?:^|\s*[.!?|•·\-–—,:]\s*|\s+)save\s+this\b.*$/i,
  /(?:^|\s*[.!?|•·\-–—,:]\s*|\s+)tag\s+a\s+friend\b.*$/i,
  /(?:^|\s*[.!?|•·\-–—,:]\s*|\s+)share\s+this\b.*$/i,
  /(?:^|\s*[.!?|•·\-–—,:]\s*|\s+)like\s*(?:&|and)\s*(?:follow|save|subscribe)\b.*$/i,
  /(?:^|\s*[.!?|•·\-–—,:]\s*|\s+)don['’]?t\s+forget\s+to\s+(?:follow|save|like|subscribe)\b.*$/i,
];

const NON_TITLE_MEASURED_INGREDIENT_RE =
  /^(?:[\s•·\-–—*◦▪✓✔□☐]+\s*)?(?:(?:\d+(?:\s+\d+\/\d+|\s*[¼½¾⅓⅔⅛]|\/\d+|\.\d+|\s*[-–]\s*\d+)?|[¼½¾⅓⅔⅛])\s*(?:tsp|tbsp|teaspoons?|tablespoons?|cups?|oz|ounces?|lb|lbs|pounds?|g|grams?|kg|kgs|ml|l|liters?|litres?|fl\.?\s*oz|cloves?|pinch(?:es)?|dash(?:es)?|cans?|jars?|bunch(?:es)?|slices?|sticks?|sprigs?|stalks?|pkg|packages?|packets?|scoops?|splash(?:es)?|drizzles?|handfuls?|heads?|fillets?|breasts?|thighs?|quarts?|pints?|gallons?)\.?(?=\s|$|[,;.)]))/i;

const NON_TITLE_SECTION_OR_META_RE =
  /^(?:ingredients?|instructions?|directions?|method|steps?|notes?|tips?|equipment|nutrition(?:\s+(?:facts?|info(?:rmation)?))?|prep(?:\s+time)?|cook(?:\s+time)?|total(?:\s+time)?|servings?|yields?|serves|course|cuisine|for\s+the\s+[a-z][a-z\s-]{1,30}|to\s+(?:serve|garnish|top|finish|make|assemble)|how\s+(?:to|i)\s+make(?:\s+(?:it|this|these|them))?)\s*(?::|$)/i;

const NON_TITLE_BULLET_RE = /^[•·\-–—*◦▪✓✔□☐]\s+\S/;

const NON_TITLE_TO_TASTE_RE = /\bto\s+taste\s*$/i;

function isLikelyNonTitleLine(rawLine: string): boolean {
  const trimmed = rawLine
    .replace(/^["'“”‘’]+/, '')
    .replace(/["'“”‘’]+$/, '')
    .trim();
  if (!trimmed) return true;
  if (NON_TITLE_BULLET_RE.test(trimmed)) return true;
  if (NON_TITLE_MEASURED_INGREDIENT_RE.test(trimmed)) return true;
  if (NON_TITLE_SECTION_OR_META_RE.test(trimmed)) return true;
  if (NON_TITLE_TO_TASTE_RE.test(trimmed)) return true;
  if (/^#\S+(?:\s+#\S+)*$/.test(trimmed)) return true;
  return false;
}

/**
 * Strip social-media wrapper prefixes (e.g. "Ben Chelin on Instagram:", "Video by user"),
 * call-to-action promo phrases (e.g. "Comment Recipe and I'll send you the recipe"),
 * hashtags, emojis, and leftover quotes from candidate recipe titles.
 * Returns '' when nothing meaningful remains so callers fall back to a cleaner source.
 */
export function cleanRecipeTitle(raw: string): string {
  const normalizedRaw = (raw || '').replace(/\r\n/g, '\n').trim();
  if (!normalizedRaw) return '';

  // If a multi-line candidate starts with a pure CTA line followed by the real title
  // (e.g. "Get the recipe in my bio\nPickle Dip"), recover the dish name from the next line.
  // Stop immediately if we hit an ingredient line, bullet list, or section header so we
  // never promote something like "1 cup plain greek yogurt" to the title.
  const rawLines = normalizedRaw
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (rawLines.length > 1) {
    const firstLineClean = cleanRecipeTitle(rawLines[0]);
    if (!firstLineClean) {
      for (let i = 1; i < rawLines.length; i += 1) {
        if (isLikelyNonTitleLine(rawLines[i])) {
          return '';
        }
        const nextClean = cleanRecipeTitle(rawLines[i]);
        if (nextClean) return nextClean;
      }
      return '';
    }
  }

  let s = normalizedRaw.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return '';

  // Reject pure social-platform / uploader metadata titles outright
  if (
    /^@?[a-z0-9._\s-]{1,60}\s*\(\s*@[a-z0-9._]+\s*\)\s*[•·|\-–—]\s*(?:instagram|tiktok|threads).*$/i.test(s) ||
    /^(?:video|reel|post|photo)\s+by\s+@?[a-z0-9._\s-]{1,60}$/i.test(s) ||
    /^instagram(?:\s+(?:reel|post|video|photo))?\s*[:|\-–—•·]?\s*$/i.test(s)
  ) {
    return '';
  }

  // Strip "<Creator Name> on Instagram:" / "on TikTok:" / "on YouTube:" wrapper prefixes
  s = s.replace(
    /^[^:\n]{1,70}\s+on\s+(?:instagram|tiktok|youtube|facebook|threads)\s*:?\s*/i,
    ''
  );
  // Strip trailing "| Instagram", "• Instagram reel", etc.
  s = s.replace(/\s*[|•·\-–—]\s*(?:instagram|tiktok|youtube(?:\s+shorts)?|facebook|threads).*$/i, '');

  // Strip leading/trailing wrapping quotes left over from og:title (`Creator on Instagram: "Title"`)
  s = s.replace(/^["'“”‘’]+\s*/, '').replace(/\s*["'“”‘’]+\.?$/, '');

  // Strip series prefixes like "Day 14:", "Ep. 3 -", "Part 2:"
  s = s.replace(/^(?:day|ep\.?|episode|part)\s+\d+(?:\s+of\s+\d+)?\s*[:|\-–—]\s*/i, '');

  // Strip emojis, hashtags, and "(VIDEO)" / "[VIDEO]" markers
  s = s
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]+/gu, ' ')
    .replace(/\s+#[a-zA-Z0-9_]+/g, '')
    .replace(/^#[a-zA-Z0-9_]+\s*/g, '')
    .replace(/\s*[[(]\s*video\s*[\])]\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Preserve dish name when a leading CTA precedes a separator (e.g. "Get the recipe below: Pickle Dip")
  s = s.replace(LEADING_CTA_PREFIX_RE, '').trim();

  // Extract dish name from social intro lines like "It's #trendingtuesday and @creator is making Pickle Dip, the perfect ..."
  if (/@[a-zA-Z0-9._]+\s+(?:is|are|was)\s+(?:making|cooking|baking|whipping\s+up|sharing)\s+/i.test(s)) {
    s = s
      .replace(
        /^.*?@[a-zA-Z0-9._]+\s+(?:is|are|was)\s+(?:making|cooking|baking|whipping\s+up|sharing)\s+(?:an?|some|this|my|her|his|their|the|our)?\s*/i,
        ''
      )
      .replace(/[,;|•·\-–—]\s+(?:the|a|an|my|our)\s+(?:perfect|ultimate|best|easy|easiest|quick|classic|most\s+delicious)\b.*$/i, '')
      .trim();
  }

  // Reject ingredient lines (e.g. "1 cup plain greek yogurt"), section headers, and "to taste" lines
  if (
    NON_TITLE_MEASURED_INGREDIENT_RE.test(s) ||
    NON_TITLE_SECTION_OR_META_RE.test(s) ||
    NON_TITLE_TO_TASTE_RE.test(s)
  ) {
    return '';
  }

  // Strip promo / call-to-action clauses (even when they make up the entire string)
  for (const re of TITLE_CTA_STRIP_RES) {
    s = s.replace(re, '').trim();
  }
  if (
    /^(?:(?:to\s+)?(?:get|grab|find|check\s+out|see|view|read)\s+(?:the\s+|this\s+|my\s+)?(?:full\s+)?recipe|comment|drop|type|reply|dm\s+me|follow\s+(?:me|for)|save\s+this|tag\s+a|link\s+in\s+bio|full\s+recipe|check\s+out\s+my|try\s+this\s+viral|don['’]?t\s+forget\s+to)\b/i.test(
      s
    ) &&
    /(?:recipe|bio|link|comment|dm|send|message|follow|save|tag|profile|blog|website|below)/i.test(s)
  ) {
    return '';
  }

  // Strip leftover quotes, colons, dashes, and stray punctuation around edges
  s = s
    .replace(/^["'“”‘’\s•·\-–—:|,.!]+/, '')
    .replace(/["'“”‘’\s•·\-–—:|,!]+$/, '')
    .replace(/\.+$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  // If still a long caption blurb, grab the first clean sentence/clause when concise
  if (s.length > 80) {
    const firstClause = s.split(/(?<=[.!?])\s+|\s+[|—–]\s+/)[0]?.trim() || '';
    if (firstClause.length >= 3 && firstClause.length <= 75) {
      s = firstClause.replace(/[.!?]+$/, '').trim();
    } else {
      return '';
    }
  }

  const singleWordKey = s.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (
    s.length < 3 ||
    !/[a-zA-Z]{3,}/.test(s) ||
    GENERIC_NON_TITLE_RE.test(s) ||
    (!/\s/.test(s) && NON_TITLE_SINGLE_WORDS.has(singleWordKey))
  ) {
    return '';
  }

  return s.slice(0, 100).trim();
}
