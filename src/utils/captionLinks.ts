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
