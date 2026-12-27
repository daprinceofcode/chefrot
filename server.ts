import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import os from 'os';
import fs from 'fs/promises';
import dns from 'dns/promises';
import net from 'net';
import multer from 'multer';
import * as cheerio from 'cheerio';
import { GoogleGenAI } from '@google/genai';
import {
  checkLocalVideoTools,
  fetchReelMetadataOnly,
  processReelUrlLocally,
  processUploadedVideoLocally,
} from './videoPipeline';
import {
  captionLooksLikeRecipe,
  extractWebsiteUrlsFromCaption,
} from './src/utils/captionLinks';

const app = express();
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const videoUpload = multer({
  dest: path.join(os.tmpdir(), 'chefrot-uploads'),
  limits: { fileSize: 80 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('video/') || /\.(mp4|mov|webm|mkv|m4v)$/i.test(file.originalname)) {
      cb(null, true);
    } else {
      cb(new Error('Please upload a video file (MP4, MOV, WebM, or MKV).'));
    }
  },
});

app.use(express.json({ limit: '1mb' }));

// Shared Gemini client (text-only opt-in polish & nutrition estimates)
const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

// --- SSRF Protection Helper ---
function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
  if (parts[0] === 10) return true;
  if (parts[0] === 127) return true;
  if (parts[0] === 0) return true;
  if (parts[0] === 169 && parts[1] === 254) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  if (parts[0] >= 224) return true;
  return false;
}

function isPrivateIPv6(ip: string): boolean {
  const norm = ip.toLowerCase();
  return (
    norm === '::1' ||
    norm === '::' ||
    norm.startsWith('fc') ||
    norm.startsWith('fd') ||
    norm.startsWith('fe80:') ||
    norm.startsWith('::ffff:127.') ||
    norm.startsWith('::ffff:10.') ||
    norm.startsWith('::ffff:192.168.') ||
    norm.startsWith('::ffff:169.254.')
  );
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Please enter a valid web URL starting with https://');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are supported.');
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Local or internal URLs are not allowed.');
  }
  if (net.isIPv4(host) && isPrivateIPv4(host)) {
    throw new Error('Private IP addresses are not allowed.');
  }
  if (net.isIPv6(host) && isPrivateIPv6(host)) {
    throw new Error('Private IP addresses are not allowed.');
  }
  const lookup = await dns.lookup(host, { all: true });
  if (!lookup.length) {
    throw new Error('Could not resolve hostname.');
  }
  for (const addr of lookup) {
    if (addr.family === 4 && isPrivateIPv4(addr.address)) {
      throw new Error('URL resolves to a private network address.');
    }
    if (addr.family === 6 && isPrivateIPv6(addr.address)) {
      throw new Error('URL resolves to a private network address.');
    }
  }
  return parsed;
}

// Parse ISO 8601 duration like "PT1H20M" or "PT25M" -> minutes
function parseIsoDurationMinutes(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  const match = value.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/i);
  if (!match) return undefined;
  const days = Number(match[1] || 0);
  const hours = Number(match[2] || 0);
  const mins = Number(match[3] || 0);
  const secs = Number(match[4] || 0);
  const total = days * 1440 + hours * 60 + mins + Math.round(secs / 60);
  return total > 0 ? total : undefined;
}

function parseServingsYield(value: unknown): number | undefined {
  if (typeof value === 'number' && value > 0) return value;
  const str = Array.isArray(value) ? String(value[0] ?? '') : typeof value === 'string' ? value : '';
  const match = str.match(/(\d+(?:\.\d+)?)/);
  if (!match) return undefined;
  const num = Number(match[1]);
  return num > 0 && num <= 100 ? num : undefined;
}

function parseNutritionNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value);
  if (typeof value !== 'string') return undefined;
  const m = value.match(/(\d+(?:\.\d+)?)/);
  return m ? Math.round(Number(m[1])) : undefined;
}

function extractInstructions(raw: unknown): string[] {
  if (!raw) return [];
  if (typeof raw === 'string') {
    return raw
      .split(/\r?\n+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 3);
  }
  if (Array.isArray(raw)) {
    const out: string[] = [];
    for (const item of raw) {
      if (typeof item === 'string' && item.trim()) {
        out.push(item.trim());
      } else if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        if (typeof obj.text === 'string' && obj.text.trim()) {
          out.push(obj.text.trim());
        } else if (Array.isArray(obj.itemListElement)) {
          out.push(...extractInstructions(obj.itemListElement));
        }
      }
    }
    return out;
  }
  return [];
}

function findRecipeJsonLd(node: unknown): Record<string, unknown> | null {
  if (!node) return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findRecipeJsonLd(item);
      if (found) return found;
    }
    return null;
  }
  if (typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    const type = obj['@type'];
    const isRecipe =
      type === 'Recipe' ||
      (Array.isArray(type) && type.some((t) => String(t).toLowerCase() === 'recipe'));
    if (isRecipe) return obj;
    if (Array.isArray(obj['@graph'])) {
      const found = findRecipeJsonLd(obj['@graph']);
      if (found) return found;
    }
  }
  return null;
}

function decodeHtmlEntities(text: string): string {
  return cheerio.load(`<div>${text}</div>`).text().trim();
}

function parseRecipeFromHtml(html: string, safeUrl: URL) {
  const $ = cheerio.load(html);

  // 1. Check schema.org/Recipe JSON-LD (zero-token goldmine for blog links!)
  let recipeLd: Record<string, unknown> | null = null;
  $('script[type="application/ld+json"]').each((_, el) => {
    if (recipeLd) return;
    const content = $(el).contents().text().trim();
    if (!content) return;
    try {
      const parsed = JSON.parse(content);
      recipeLd = findRecipeJsonLd(parsed);
    } catch {
      // Skip malformed JSON-LD blocks
    }
  });

  if (recipeLd) {
    const r = recipeLd as Record<string, unknown>;
    const rawIngredients = Array.isArray(r.recipeIngredient)
      ? r.recipeIngredient.map((i) => decodeHtmlEntities(String(i))).filter(Boolean)
      : [];
    const rawSteps = extractInstructions(r.recipeInstructions).map(decodeHtmlEntities);
    const nut = r.nutrition && typeof r.nutrition === 'object' ? (r.nutrition as Record<string, unknown>) : null;
    const authorObj = r.author;
    const creatorName =
      typeof authorObj === 'string'
        ? authorObj
        : Array.isArray(authorObj) && authorObj[0] && typeof authorObj[0] === 'object'
        ? String((authorObj[0] as Record<string, unknown>).name ?? '')
        : authorObj && typeof authorObj === 'object'
        ? String((authorObj as Record<string, unknown>).name ?? '')
        : '';

    const category = [r.recipeCategory, r.recipeCuisine]
      .flat()
      .filter(Boolean)
      .map((x) => String(x).trim())
      .filter(Boolean);

    if (rawIngredients.length > 0 || rawSteps.length > 0) {
      return {
        source: 'blog',
        foundRecipe: true,
        title: typeof r.name === 'string' ? decodeHtmlEntities(r.name) : '',
        description: typeof r.description === 'string' ? decodeHtmlEntities(r.description).slice(0, 500) : '',
        creatorHandle: creatorName.slice(0, 80),
        prepMinutes: parseIsoDurationMinutes(r.prepTime),
        cookMinutes: parseIsoDurationMinutes(r.cookTime),
        baseServings: parseServingsYield(r.recipeYield),
        ingredientsText: rawIngredients,
        stepsText: rawSteps,
        tags: category.slice(0, 8),
        nutrition: nut
          ? {
              calories: parseNutritionNumber(nut.calories),
              proteinG: parseNutritionNumber(nut.proteinContent),
              carbsG: parseNutritionNumber(nut.carbohydrateContent),
              fatG: parseNutritionNumber(nut.fatContent),
              fiberG: parseNutritionNumber(nut.fiberContent),
            }
          : undefined,
      };
    }
  }

  // 2. Check HTML Microdata / WPRM / Tasty recipe plugins (0 tokens)
  const microIngredients = $(
    '[itemprop="recipeIngredient"], .wprm-recipe-ingredient, .tasty-recipes-ingredients li'
  )
    .map((_, el) => $(el).text().replace(/\s+/g, ' ').trim())
    .get()
    .filter((s) => s.length >= 2 && s.length <= 240);

  const microSteps = $(
    '[itemprop="recipeInstructions"] li, .wprm-recipe-instruction-text, .tasty-recipes-instructions li'
  )
    .map((_, el) => $(el).text().replace(/\s+/g, ' ').trim())
    .get()
    .filter((s) => s.length >= 6);

  if (microIngredients.length >= 2 || microSteps.length >= 2) {
    const titleText =
      $('.wprm-recipe-name, .tasty-recipes-title, [itemprop="name"]').first().text().trim() ||
      $('meta[property="og:title"]').attr('content') ||
      $('h1').first().text().trim() ||
      '';
    return {
      source: 'blog',
      foundRecipe: true,
      title: decodeHtmlEntities(titleText).slice(0, 140),
      description: decodeHtmlEntities($('meta[property="og:description"]').attr('content') || '').slice(0, 500),
      creatorHandle: safeUrl.hostname.replace(/^www\./, ''),
      ingredientsText: Array.from(new Set(microIngredients)).slice(0, 60),
      stepsText: Array.from(new Set(microSteps)).slice(0, 45),
      tags: [],
    };
  }

  return null;
}

async function fetchWithTimeout(url: string, headers: Record<string, string>, ms = 8500) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers,
    });
  } finally {
    clearTimeout(timeout);
  }
}

// --- Route 1: 0-Token Public Metadata & schema.org/Recipe Scraper ---
// Shared blog recipe fetcher (minimal headers bypass Cloudflare fake-browser-header blocks, plus WP REST API fallback)
async function tryFetchRecipeBlog(
  safeUrl: URL,
  minimalHeaders: Record<string, string>,
  desktopHeaders: Record<string, string>,
  safariHeaders: Record<string, string>
): Promise<{ parsedBlog: ReturnType<typeof parseRecipeFromHtml>; response: globalThis.Response; html: string }> {
  let response = await fetchWithTimeout(safeUrl.toString(), minimalHeaders, 8500);
  if (!response.ok && [401, 402, 403, 406, 429, 503].includes(response.status)) {
    response = await fetchWithTimeout(safeUrl.toString(), desktopHeaders, 8500);
  }
  if (!response.ok && [401, 402, 403, 406, 429, 503].includes(response.status)) {
    response = await fetchWithTimeout(safeUrl.toString(), safariHeaders, 8500);
  }

  const html = response.ok ? (await response.text()).slice(0, 1_500_000) : '';
  if (html) {
    const parsedBlog = parseRecipeFromHtml(html, safeUrl);
    if (parsedBlog) {
      return { parsedBlog, response, html };
    }
  }

  // WordPress REST API fallback for food blogs blocked by HTML bot checks (e.g. Cloudflare 403/503)
  const pathSegments = safeUrl.pathname.split('/').filter(Boolean);
  const slug = pathSegments[pathSegments.length - 1] || '';
  if (slug && /^[a-z0-9][a-z0-9-]{1,120}$/i.test(slug)) {
    try {
      const wpUrl = `${safeUrl.origin}/wp-json/wp/v2/posts?slug=${encodeURIComponent(slug)}`;
      const wpRes = await fetchWithTimeout(wpUrl, minimalHeaders, 7000);
      if (wpRes.ok) {
        const wpPosts = (await wpRes.json()) as Array<{
          yoast_head?: string;
          content?: { rendered?: string };
          title?: { rendered?: string };
        }>;
        const post = Array.isArray(wpPosts) ? wpPosts[0] : undefined;
        if (post) {
          const combinedWpHtml = [
            '<!doctype html><html><head>',
            post.yoast_head || '',
            `<title>${post.title?.rendered || ''}</title>`,
            '</head><body>',
            post.content?.rendered || '',
            '</body></html>',
          ].join('\n');
          const parsedWp = parseRecipeFromHtml(combinedWpHtml, safeUrl);
          if (parsedWp) {
            return { parsedBlog: parsedWp, response, html };
          }
        }
      }
    } catch {
      // Non-WordPress or WP REST API disabled
    }
  }

  return { parsedBlog: null, response, html };
}

async function tryFetchRecipeFromCaptionLinks(
  captionText: string,
  minimalHeaders: Record<string, string>,
  desktopHeaders: Record<string, string>,
  safariHeaders: Record<string, string>
): Promise<(NonNullable<ReturnType<typeof parseRecipeFromHtml>> & { sourceUrl: string }) | null> {
  if (!captionText || captionLooksLikeRecipe(captionText)) return null;
  const candidateUrls = extractWebsiteUrlsFromCaption(captionText);
  for (const candidate of candidateUrls) {
    try {
      const safeCandidate = await assertSafePublicUrl(candidate);
      if (safeCandidate.hostname.toLowerCase().includes('instagram.com')) continue;
      const { parsedBlog } = await tryFetchRecipeBlog(
        safeCandidate,
        minimalHeaders,
        desktopHeaders,
        safariHeaders
      );
      if (parsedBlog && parsedBlog.ingredientsText.length > 0) {
        return { ...parsedBlog, sourceUrl: safeCandidate.toString() };
      }
    } catch {
      // Skip unreachable or invalid link and try next candidate
    }
  }
  return null;
}

const DEFAULT_MINIMAL_HEADERS: Record<string, string> = {
  Accept: '*/*',
  'Accept-Language': 'en-US,en;q=0.9',
};

const DEFAULT_DESKTOP_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept:
    'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Cache-Control': 'no-cache',
  'Upgrade-Insecure-Requests': '1',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
  'Sec-Fetch-User': '?1',
};

const DEFAULT_SAFARI_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  Referer: 'https://www.google.com/',
};

app.post('/api/fetch-recipe-meta', async (req: Request, res: Response) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  if (!rawUrl) {
    res.status(400).json({ error: 'Please provide a URL to inspect.' });
    return;
  }

  try {
    const safeUrl = await assertSafePublicUrl(rawUrl);
    const isInstagram = safeUrl.hostname.toLowerCase().includes('instagram.com');

    const desktopHeaders = DEFAULT_DESKTOP_HEADERS;
    const safariHeaders = DEFAULT_SAFARI_HEADERS;
    const minimalHeaders = DEFAULT_MINIMAL_HEADERS;

    const isInstagramLoginUrl = (urlStr: string) => {
      const lower = urlStr.toLowerCase();
      return lower.includes('/accounts/login') || lower.includes('/challenge/') || lower.includes('/accounts/suspended');
    };

    const isInstagramBoilerplate = (text: string) => {
      const lower = text.trim().toLowerCase();
      if (!lower) return true;
      return (
        lower === 'instagram' ||
        lower.includes('welcome back to instagram') ||
        lower.includes('sign in to check out') ||
        lower.includes('create an account or log in') ||
        lower.includes('see instagram photos and videos') ||
        lower.includes('log in to instagram') ||
        lower.includes('login • instagram') ||
        lower.includes('login - instagram') ||
        lower.includes('to continue to instagram') ||
        lower.includes('you need to log in') ||
        (lower.includes('watch this reel by') && lower.length < 60)
      );
    };

    let response: globalThis.Response;
    let html = '';

    if (!isInstagram) {
      const blogAttempt = await tryFetchRecipeBlog(safeUrl, minimalHeaders, desktopHeaders, safariHeaders);
      if (blogAttempt.parsedBlog) {
        res.json(blogAttempt.parsedBlog);
        return;
      }
      response = blogAttempt.response;
      html = blogAttempt.html;
    } else {
      response = await fetchWithTimeout(safeUrl.toString(), desktopHeaders, 8500);
      if (!response.ok && [401, 402, 403, 406, 429, 503].includes(response.status)) {
        response = await fetchWithTimeout(safeUrl.toString(), safariHeaders, 8500);
      }
      html = response.ok ? (await response.text()).slice(0, 1_500_000) : '';
    }

    let finalUrl = response.url || safeUrl.toString();

    // 1. Try schema.org JSON-LD + HTML microdata (WPRM / Tasty) if Instagram returned HTML
    if (isInstagram && html && !isInstagramLoginUrl(finalUrl)) {
      const parsedBlog = parseRecipeFromHtml(html, safeUrl);
      if (parsedBlog) {
        res.json(parsedBlog);
        return;
      }
    }

    if (!html && !response.ok) {
      res.status(200).json({
        source: isInstagram ? 'instagram' : 'web',
        foundRecipe: false,
        isLoginWalled: isInstagram,
        message: isInstagram
          ? 'Instagram restricted direct access to this Reel. Paste the caption text or use Scan Video to process the Reel.'
          : `This site blocks automated server readers (HTTP ${response.status}). Open the page in Safari, tap "Print Recipe" or copy the recipe text, and paste it below to parse instantly.`,
      });
      return;
    }

    // Extract public OpenGraph metadata (unless Instagram redirected straight to login)
    let cleanTitle = '';
    let cleanDesc = '';
    let extractedCaption = '';
    let embedHandle = '';

    if (html && !(isInstagram && isInstagramLoginUrl(finalUrl))) {
      const $ = cheerio.load(html);
      const ogTitle = $('meta[property="og:title"]').attr('content') || $('title').text() || '';
      const ogDesc =
        $('meta[property="og:description"]').attr('content') ||
        $('meta[name="description"]').attr('content') ||
        '';
      cleanDesc = decodeHtmlEntities(ogDesc);
      cleanTitle = decodeHtmlEntities(ogTitle);
      extractedCaption = cleanDesc;

      if (isInstagram) {
        const quoteIdx = cleanDesc.indexOf(': "');
        if (quoteIdx !== -1) {
          extractedCaption = cleanDesc.slice(quoteIdx + 3).replace(/"\.?$/, '').trim();
        }
        if (isInstagramBoilerplate(extractedCaption)) {
          extractedCaption = '';
        }
        if (isInstagramBoilerplate(cleanTitle)) {
          cleanTitle = '';
        }
      }
    }

    // 2. Instagram fallback: try the public /embed/captioned/ page
    if (isInstagram && !extractedCaption) {
      const shortcodeMatch = safeUrl.pathname.match(/\/(?:reel|reels|p)\/([A-Za-z0-9_-]+)/);
      if (shortcodeMatch) {
        try {
          const embedUrl = `https://www.instagram.com/p/${shortcodeMatch[1]}/embed/captioned/`;
          const embedRes = await fetchWithTimeout(embedUrl, desktopHeaders, 4500);
          finalUrl = embedRes.url || embedUrl;
          if (embedRes.ok && !isInstagramLoginUrl(finalUrl)) {
            const embedHtml = (await embedRes.text()).slice(0, 800_000);
            const $e = cheerio.load(embedHtml);
            const captionEl = $e('.Caption');
            if (captionEl.length > 0) {
              const handleText = captionEl.find('.CaptionUsername').first().text().trim();
              if (handleText) embedHandle = handleText.replace(/^@/, '');
              captionEl.find('.CaptionUsername, .CaptionComments').remove();
              captionEl.find('br').replaceWith('\n');
              captionEl.find('p, div, li').append('\n');
              const rawEmbedCaption = captionEl
                .text()
                .replace(/\r\n/g, '\n')
                .replace(/[ \t]+\n/g, '\n')
                .replace(/\n[ \t]+/g, '\n')
                .replace(/\n{3,}/g, '\n\n')
                .trim();
              if (rawEmbedCaption && !isInstagramBoilerplate(rawEmbedCaption)) {
                extractedCaption = rawEmbedCaption;
              }
            }
          }
        } catch {
          // Graceful fallback to login-wall message below
        }
      }
    }

    // Instagram OG descriptions often look like: `12K likes, 300 comments - chefhandle on ...: "actual caption"`
    const igHandleMatch =
      embedHandle
        ? [embedHandle, embedHandle]
        : cleanDesc.match(/-\s*([a-zA-Z0-9._]{2,35})\s+on\s+/i) ||
          cleanTitle.match(/@([a-zA-Z0-9._]{2,35})/) ||
          safeUrl.pathname.match(/^\/([a-zA-Z0-9._]{2,35})\/reel/i);

    const isLikelyWall =
      isInstagram &&
      (!extractedCaption ||
        isInstagramLoginUrl(finalUrl) ||
        isInstagramBoilerplate(extractedCaption));

    // If an Instagram caption has no recipe yet, check if it links to a recipe website
    if (isInstagram && extractedCaption && !isInstagramLoginUrl(finalUrl)) {
      const linkedRecipe = await tryFetchRecipeFromCaptionLinks(
        extractedCaption,
        minimalHeaders,
        desktopHeaders,
        safariHeaders
      );
      if (linkedRecipe) {
        res.json({
          ...linkedRecipe,
          fromCaptionLink: true,
          captionText: extractedCaption.slice(0, 6000),
          creatorHandle:
            linkedRecipe.creatorHandle ||
            (igHandleMatch ? `@${igHandleMatch[1].replace(/^@/, '')}` : ''),
        });
        return;
      }
    }

    res.json({
      source: isInstagram ? 'instagram' : 'web',
      foundRecipe: false,
      isLoginWalled: isLikelyWall,
      title: isLikelyWall ? '' : cleanTitle.replace(/\s*\|\s*Instagram.*$/i, '').slice(0, 120),
      creatorHandle: !isLikelyWall && igHandleMatch ? `@${igHandleMatch[1].replace(/^@/, '')}` : '',
      captionText: isLikelyWall ? '' : extractedCaption.slice(0, 6000),
      message: isLikelyWall
        ? 'Instagram requires a sign-in to view this Reel from our server. Copy the Reel caption and paste it below, or tap Scan Video to convert the Reel.'
        : extractedCaption
        ? 'Pulled public text from the link! Review and parse below.'
        : 'No structured recipe found on this link. Paste the caption text below to parse it.',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to fetch link metadata.';
    res.status(200).json({
      source: 'web',
      foundRecipe: false,
      isLoginWalled: true,
      message: `${msg} You can still paste the caption text or use Scan Video.`,
    });
  }
});

// --- Self-Hosted Local Video Processing Pipeline (yt-dlp + ffmpeg + Whisper + Tesseract) ---
app.get('/api/local-video/status', async (_req: Request, res: Response) => {
  try {
    const status = await checkLocalVideoTools();
    res.json(status);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to check local video tools.';
    res.json({
      available: false,
      canFetchUrls: false,
      canProcessUploads: false,
      tools: { ytdlp: false, ffmpeg: false, whisper: false, whisperKind: null, tesseract: false },
      missing: ['yt-dlp', 'ffmpeg', 'whisper'],
      model: process.env.LOCAL_WHISPER_MODEL?.trim() || 'base.en',
      error: message,
    });
  }
});

app.post('/api/local-video/process', (req: Request, res: Response) => {
  const isMultipart = (req.headers['content-type'] || '').toLowerCase().includes('multipart/form-data');

  if (isMultipart) {
    videoUpload.single('video')(req, res, async (uploadErr) => {
      if (uploadErr) {
        res.status(400).json({ error: uploadErr.message || 'Invalid video upload.' });
        return;
      }
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Please attach a video file to process.' });
        return;
      }
      try {
        const status = await checkLocalVideoTools();
        if (!status.canProcessUploads) {
          await fs.rm(file.path, { force: true }).catch(() => undefined);
          res.status(501).json({
            error: `Server-side video processing is not available on this host (missing: ${status.missing
              .filter((m) => m !== 'yt-dlp')
              .join(', ')}). Deploy with the included Dockerfile to enable it.`,
            missing: status.missing,
          });
          return;
        }
        const result = await processUploadedVideoLocally(file.path);
        res.json(result);
      } catch (err) {
        await fs.rm(file.path, { force: true }).catch(() => undefined);
        const msg = err instanceof Error ? err.message : 'Failed to process uploaded video.';
        res.status(500).json({ error: msg });
      }
    });
    return;
  }

  // JSON body with Instagram Reel URL (or any yt-dlp-supported public recipe video URL)
  (async () => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Please provide a Reel or video URL to process.' });
      return;
    }

    try {
      const status = await checkLocalVideoTools();
      if (!status.canFetchUrls) {
        res.status(501).json({
          error: `Server-side Reel downloading is not available on this host (missing: ${status.missing.join(
            ', '
          )}). Deploy with the included Dockerfile to enable yt-dlp, ffmpeg, and local Whisper.`,
          missing: status.missing,
        });
        return;
      }

      const safeUrl = await assertSafePublicUrl(rawUrl);

      // Step 1: Check Reel caption first — if it has no recipe, try pulling from a website link in the caption before downloading video / running OCR
      const meta = await fetchReelMetadataOnly(safeUrl.toString());
      if (meta?.captionText && !captionLooksLikeRecipe(meta.captionText)) {
        const linkedRecipe = await tryFetchRecipeFromCaptionLinks(
          meta.captionText,
          DEFAULT_MINIMAL_HEADERS,
          DEFAULT_DESKTOP_HEADERS,
          DEFAULT_SAFARI_HEADERS
        );
        if (linkedRecipe) {
          res.json({
            captionText: meta.captionText,
            creatorHandle: meta.creatorHandle || linkedRecipe.creatorHandle || '',
            title: linkedRecipe.title || meta.title || '',
            transcript: '',
            ocrText: '',
            sourceUrl: safeUrl.toString(),
            toolsUsed: ['yt-dlp', 'website-link'],
            blogRecipe: linkedRecipe,
          });
          return;
        }
      }

      // Step 2: No caption recipe and no working website link — fall back to Whisper + OCR
      const result = await processReelUrlLocally(safeUrl.toString());
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to process that video URL locally.';
      res.status(400).json({ error: msg });
    }
  })();
});

// --- Route 2: Opt-In Light-Text Gemini Polish & Estimated Nutrition ---
app.post('/api/polish-recipe', async (req: Request, res: Response) => {
  if (!ai) {
    res.status(503).json({
      error:
        'Gemini API key is not configured in Secrets yet. The local parser still works completely without it!',
    });
    return;
  }

  const rawText = typeof req.body?.rawText === 'string' ? req.body.rawText.trim() : '';
  const draftTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const baseServings = Number(req.body?.baseServings) > 0 ? Number(req.body.baseServings) : 4;

  if (!rawText || rawText.length < 15) {
    res.status(400).json({ error: 'Please include recipe text or ingredients to polish.' });
    return;
  }

  const boundedText = rawText.slice(0, 8000);

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction:
        'You are a concise cookbook editor. Clean up messy recipe captions or OCR text into structured JSON. Preserve exact ingredients and quantities from the source—never invent missing ingredients or steps. If cooking steps are truly absent from the text, return an empty steps array and explain in notes. Estimate reasonable per-serving nutrition (calories, proteinG, carbsG, fatG, fiberG) based on the listed ingredients and servings. Assign each ingredient an aisle from: Produce, Dairy & Eggs, Protein, Pantry, Spices & Herbs, Bakery & Grains, Other. Extract timer durationSeconds on steps when explicit times are mentioned (0 if none).',
      input: `Current title hint: ${draftTitle || 'Untitled'}\nServings hint: ${baseServings}\n\nRecipe text:\n${boundedText}`,
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            description: { type: 'string' },
            prepMinutes: { type: 'number' },
            cookMinutes: { type: 'number' },
            baseServings: { type: 'number' },
            notes: { type: 'string' },
            tags: { type: 'array', items: { type: 'string' } },
            ingredients: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  amount: { type: 'number' },
                  unit: { type: 'string' },
                  item: { type: 'string' },
                  prepNote: { type: 'string' },
                  aisle: {
                    type: 'string',
                    enum: [
                      'Produce',
                      'Dairy & Eggs',
                      'Protein',
                      'Pantry',
                      'Spices & Herbs',
                      'Bakery & Grains',
                      'Other',
                    ],
                  },
                },
                required: ['item', 'aisle'],
              },
            },
            steps: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  order: { type: 'number' },
                  text: { type: 'string' },
                  durationSeconds: { type: 'number' },
                },
                required: ['order', 'text'],
              },
            },
            nutrition: {
              type: 'object',
              properties: {
                calories: { type: 'number' },
                proteinG: { type: 'number' },
                carbsG: { type: 'number' },
                fatG: { type: 'number' },
                fiberG: { type: 'number' },
              },
              required: ['calories', 'proteinG', 'carbsG', 'fatG', 'fiberG'],
            },
          },
          required: ['title', 'ingredients', 'steps', 'nutrition'],
        },
      },
    });

    const outputText = interaction.output_text?.trim();
    if (!outputText) {
      res.status(502).json({ error: 'Gemini returned an empty response. Please try again.' });
      return;
    }

    const parsed = JSON.parse(outputText);
    res.json({ recipe: parsed });
  } catch (err) {
    console.error('Gemini polish error:', err);
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes('429') || message.includes('RESOURCE_EXHAUSTED')) {
      res.status(429).json({
        error:
          'API quota limit reached for now. Your local parser is still completely available!',
      });
      return;
    }
    res.status(500).json({
      error: `Could not polish recipe right now (${message.slice(0, 120)}). Try again or save your draft.`,
    });
  }
});

// --- Frontend Serving (Vite dev middleware or built dist/) ---
async function start() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });

    // Vite 8 emits an unconditional HMR WebSocket connect() in /@vite/client
    // even when hmr/ws are false. Keep all client exports (updateStyle,
    // createHotContext, etc.) intact while skipping the doomed WS handshake.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) return next();
        const patched = result.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            'transport.send = () => Promise.resolve(); /* HMR WebSocket disabled in this environment */'
          )
          .replace(
            'else throw new SendBeforeConnectError("send was called before connect");',
            'else return;'
          )
          .replace(
            'else throw new SendBeforeConnectError("invoke was called before connect");',
            'else return;'
          );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (
            base === 'index.html' ||
            base === 'sw.js' ||
            base === 'registerSW.js' ||
            base === 'manifest.webmanifest' ||
            base.startsWith('workbox-')
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ChefRot server listening on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start ChefRot server:', err);
  process.exit(1);
});
