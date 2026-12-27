import type { Ingredient, RecipeDraft, RecipeStep } from '../types';
import {
  detectStepDurationSeconds,
  parseSingleIngredientLine,
  suggestCoverKey,
} from './recipeEngine';

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();
}

function parseIsoOrNumberMinutes(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.round(value);
  }
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;

  if (/^\d+$/.test(trimmed)) {
    const n = Number(trimmed);
    return n > 0 ? n : undefined;
  }

  const iso = trimmed.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/i);
  if (iso && (iso[1] || iso[2] || iso[3] || iso[4])) {
    const days = Number(iso[1] || 0);
    const hours = Number(iso[2] || 0);
    const mins = Number(iso[3] || 0);
    const secs = Number(iso[4] || 0);
    const total = days * 1440 + hours * 60 + mins + Math.round(secs / 60);
    return total > 0 ? total : undefined;
  }

  return undefined;
}

function parseServingsYield(value: unknown): number {
  if (typeof value === 'number' && value > 0 && value < 200) return Math.round(value);
  const str = Array.isArray(value) ? String(value[0] ?? '') : typeof value === 'string' ? value : '';
  const match = str.match(/\d+/);
  const n = match ? Number(match[0]) : 4;
  return n > 0 && n < 200 ? n : 4;
}

function parseNutritionNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value);
  if (typeof value === 'string') {
    const match = value.match(/[\d.]+/);
    if (match) return Math.round(Number(match[0]));
  }
  return 0;
}

function sanitizeHttpUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : '';
}

function extractInstructions(raw: unknown): string[] {
  if (!raw) return [];
  if (typeof raw === 'string') {
    return raw
      .split(/\n+/)
      .map((s) => decodeHtmlEntities(s))
      .filter((s) => s.length >= 3);
  }
  if (Array.isArray(raw)) {
    const out: string[] = [];
    for (const item of raw) {
      if (typeof item === 'string') {
        const cleaned = decodeHtmlEntities(item);
        if (cleaned.length >= 3) out.push(cleaned);
      } else if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        if (typeof obj.text === 'string' && obj.text.trim()) {
          out.push(decodeHtmlEntities(obj.text));
        } else if (Array.isArray(obj.itemListElement)) {
          out.push(...extractInstructions(obj.itemListElement));
        } else if (typeof obj.name === 'string' && obj.name.trim()) {
          out.push(decodeHtmlEntities(obj.name));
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
      const hit = findRecipeJsonLd(item);
      if (hit) return hit;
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
    if (Array.isArray(obj['@graph'])) return findRecipeJsonLd(obj['@graph']);
  }
  return null;
}

function buildDraftFromObject(obj: Record<string, unknown>, fallbackUrl = ''): RecipeDraft | null {
  // Accept both compact bookmarklet keys (t, i, s, ...) and standard schema.org/Recipe keys
  const isCompact = 'i' in obj || 's' in obj || 't' in obj;

  const titleRaw = isCompact ? obj.t ?? obj.name : obj.name ?? obj.t;
  const descRaw = isCompact ? obj.d ?? obj.description : obj.description ?? obj.d;
  const urlRaw = isCompact ? obj.u ?? obj.url : obj.url ?? obj.u;
  const prepRaw = isCompact ? obj.p ?? obj.prepTime : obj.prepTime ?? obj.p;
  const cookRaw = isCompact ? obj.c ?? obj.cookTime : obj.cookTime ?? obj.c;
  const yieldRaw = isCompact ? obj.y ?? obj.recipeYield : obj.recipeYield ?? obj.y;

  const rawAuthor = isCompact ? obj.a ?? obj.author : obj.author ?? obj.a;
  const author =
    typeof rawAuthor === 'string'
      ? rawAuthor
      : Array.isArray(rawAuthor) && rawAuthor[0] && typeof rawAuthor[0] === 'object'
      ? String((rawAuthor[0] as Record<string, unknown>).name ?? '')
      : rawAuthor && typeof rawAuthor === 'object'
      ? String((rawAuthor as Record<string, unknown>).name ?? '')
      : '';

  const rawIngList = isCompact ? obj.i ?? obj.recipeIngredient : obj.recipeIngredient ?? obj.i;
  const ingredientLines = Array.isArray(rawIngList)
    ? rawIngList.map((line) => decodeHtmlEntities(String(line))).filter(Boolean)
    : [];

  const parsedIngs: Ingredient[] = ingredientLines
    .map((line) => parseSingleIngredientLine(line))
    .filter((x): x is Ingredient => Boolean(x));

  const rawStepsVal = isCompact
    ? obj.s ?? obj.recipeInstructions
    : obj.recipeInstructions ?? obj.s;
  const stepStrings = extractInstructions(rawStepsVal);
  const parsedSteps: RecipeStep[] = stepStrings.map((text, idx) => ({
    order: idx + 1,
    text,
    durationSeconds: detectStepDurationSeconds(text),
  }));

  if (parsedIngs.length === 0 && parsedSteps.length === 0) {
    return null;
  }

  const rawTags = isCompact
    ? obj.g ?? obj.tags
    : [obj.recipeCategory, obj.recipeCuisine].flat();
  const tags = Array.isArray(rawTags)
    ? Array.from(
        new Set(
          rawTags
            .map((t) => decodeHtmlEntities(String(t ?? '')))
            .filter((t) => t.length > 0 && t.length <= 32)
        )
      ).slice(0, 8)
    : [];

  const rawNut = (isCompact ? obj.n ?? obj.nutrition : obj.nutrition ?? obj.n) as
    | Record<string, unknown>
    | undefined;
  const nutrition =
    rawNut && typeof rawNut === 'object'
      ? {
          calories: parseNutritionNumber(rawNut.cal ?? rawNut.calories),
          proteinG: parseNutritionNumber(rawNut.p ?? rawNut.proteinContent ?? rawNut.proteinG),
          carbsG: parseNutritionNumber(rawNut.c ?? rawNut.carbohydrateContent ?? rawNut.carbsG),
          fatG: parseNutritionNumber(rawNut.f ?? rawNut.fatContent ?? rawNut.fatG),
          fiberG: parseNutritionNumber(rawNut.fib ?? rawNut.fiberContent ?? rawNut.fiberG),
        }
      : undefined;

  const hasMeaningfulNutrition =
    nutrition &&
    (nutrition.calories > 0 ||
      nutrition.proteinG > 0 ||
      nutrition.carbsG > 0 ||
      nutrition.fatG > 0 ||
      nutrition.fiberG > 0);

  const title =
    typeof titleRaw === 'string' && titleRaw.trim()
      ? decodeHtmlEntities(titleRaw).slice(0, 140)
      : 'Saved Web Recipe';

  const sourceUrl = sanitizeHttpUrl(urlRaw) || sanitizeHttpUrl(fallbackUrl);

  return {
    title,
    description: typeof descRaw === 'string' ? decodeHtmlEntities(descRaw).slice(0, 500) : '',
    sourceUrl,
    creatorHandle: decodeHtmlEntities(author).slice(0, 80),
    extractionSource: 'blog',
    coverImageKey: suggestCoverKey(title, parsedIngs, tags),
    prepMinutes: parseIsoOrNumberMinutes(prepRaw),
    cookMinutes: parseIsoOrNumberMinutes(cookRaw),
    baseServings: parseServingsYield(yieldRaw),
    ingredients: parsedIngs,
    steps: parsedSteps,
    nutrition: hasMeaningfulNutrition ? nutrition : undefined,
    tags,
    collectionIds: [],
    isFavorite: false,
    notes: '',
  };
}

export function parseBrowserRecipePayload(rawJson: string, fallbackUrl = ''): RecipeDraft | null {
  if (!rawJson || !rawJson.trim()) return null;
  try {
    const parsed = JSON.parse(rawJson);
    const ldRecipe = findRecipeJsonLd(parsed);
    if (ldRecipe) {
      return buildDraftFromObject(ldRecipe, fallbackUrl);
    }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return buildDraftFromObject(parsed as Record<string, unknown>, fallbackUrl);
    }
    return null;
  } catch {
    return null;
  }
}

export function tryExtractRecipeFromPastedText(
  rawText: string,
  fallbackUrl = ''
): RecipeDraft | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // Direct JSON-LD or compact bookmarklet JSON pasted into the box
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const fromJson = parseBrowserRecipePayload(trimmed, fallbackUrl);
    if (fromJson) return fromJson;
  }

  // Raw HTML pasted (e.g., from View Source) — parse safely with DOMParser
  if (/<script[^>]*application\/ld\+json|itemprop=["']recipeIngredient|wprm-recipe-ingredient|tasty-recipes-ingredients/i.test(trimmed)) {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(trimmed, 'text/html');
      const scripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'));
      for (const el of scripts) {
        const text = (el.textContent || '').trim();
        if (!text) continue;
        try {
          const parsed = JSON.parse(text);
          const recipe = findRecipeJsonLd(parsed);
          if (recipe) {
            const draft = buildDraftFromObject(recipe, fallbackUrl);
            if (draft) return draft;
          }
        } catch {
          // continue checking remaining script blocks
        }
      }

      const microIngs = Array.from(
        doc.querySelectorAll(
          '[itemprop="recipeIngredient"], .wprm-recipe-ingredient, .tasty-recipes-ingredients li'
        )
      )
        .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
        .filter((s) => s.length >= 2 && s.length <= 240);

      const microSteps = Array.from(
        doc.querySelectorAll(
          '[itemprop="recipeInstructions"] li, .wprm-recipe-instruction-text, .tasty-recipes-instructions li'
        )
      )
        .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
        .filter((s) => s.length >= 6);

      if (microIngs.length >= 2 || microSteps.length >= 2) {
        const titleEl = doc.querySelector('.wprm-recipe-name, .tasty-recipes-title, [itemprop="name"], h1');
        return buildDraftFromObject(
          {
            t: titleEl?.textContent?.trim() || 'Saved Web Recipe',
            u: fallbackUrl,
            i: Array.from(new Set(microIngs)).slice(0, 60),
            s: Array.from(new Set(microSteps)).slice(0, 45),
          },
          fallbackUrl
        );
      }
    } catch {
      return null;
    }
  }

  return null;
}

export function buildBookmarkletCode(origin: string): string {
  const safeOrigin = JSON.stringify(origin.replace(/\/+$/, ''));
  return `javascript:(()=>{const B=${safeOrigin},find=n=>{if(!n)return null;if(Array.isArray(n)){for(const x of n){const h=find(x);if(h)return h}return null}if(typeof n==='object'){const t=n['@type'];if(t==='Recipe'||(Array.isArray(t)&&t.some(v=>String(v).toLowerCase()==='recipe')))return n;if(Array.isArray(n['@graph']))return find(n['@graph'])}return null},steps=r=>{if(!r)return[];if(typeof r==='string')return r.split(/\\n+/).map(x=>x.trim()).filter(Boolean);if(Array.isArray(r)){const o=[];for(const x of r){if(typeof x==='string'&&x.trim())o.push(x.trim());else if(x&&typeof x==='object'){if(x.text)o.push(String(x.text).trim());else if(Array.isArray(x.itemListElement))o.push(...steps(x.itemListElement));else if(x.name)o.push(String(x.name).trim())}}return o}return[]},open=u=>{const w=window.open(u,'_blank');if(!w)location.href=u};let rec=null;for(const el of document.querySelectorAll('script[type="application/ld+json"]')){try{const h=find(JSON.parse(el.textContent||''));if(h){rec=h;break}}catch{}}let p=null;if(rec){const a=rec.author,an=typeof a==='string'?a:Array.isArray(a)&&a[0]?a[0].name||'':a&&a.name||'',nu=rec.nutrition;p={t:String(rec.name||'').slice(0,120),d:String(rec.description||'').slice(0,260),u:location.href,a:String(an).slice(0,60),p:rec.prepTime||'',c:rec.cookTime||'',y:Array.isArray(rec.recipeYield)?rec.recipeYield[0]:rec.recipeYield||'',i:Array.isArray(rec.recipeIngredient)?rec.recipeIngredient.map(String).slice(0,50):[],s:steps(rec.recipeInstructions).slice(0,35),g:[rec.recipeCategory,rec.recipeCuisine].flat().filter(Boolean).map(String).slice(0,6)};if(nu&&typeof nu==='object')p.n={cal:nu.calories,p:nu.proteinContent,c:nu.carbohydrateContent,f:nu.fatContent,fib:nu.fiberContent}}else{const i=Array.from(new Set(Array.from(document.querySelectorAll('[itemprop="recipeIngredient"],.wprm-recipe-ingredient,.tasty-recipes-ingredients li')).map(e=>(e.textContent||'').replace(/\\s+/g,' ').trim()).filter(x=>x.length>1))).slice(0,50),s=Array.from(new Set(Array.from(document.querySelectorAll('[itemprop="recipeInstructions"] li,.wprm-recipe-instruction-text,.tasty-recipes-instructions li')).map(e=>(e.textContent||'').replace(/\\s+/g,' ').trim()).filter(x=>x.length>5))).slice(0,35);if(i.length>=2||s.length>=2){const tt=document.querySelector('.wprm-recipe-name,.tasty-recipes-title,[itemprop="name"],h1');p={t:(tt&&tt.textContent||'').trim().slice(0,120),u:location.href,a:location.hostname.replace(/^www\\./,''),i,s}}}if(!p){open(B+'/?import='+encodeURIComponent(location.href));return}let enc=encodeURIComponent(JSON.stringify(p));if(enc.length>7500){delete p.d;delete p.g;enc=encodeURIComponent(JSON.stringify(p))}if(enc.length>7500){const j=JSON.stringify(p);navigator.clipboard?.writeText(j).then(()=>alert('Recipe copied! Paste it into ChefRot.'),()=>prompt('Copy this recipe text and paste into ChefRot:',j));open(B+'/?paste=1');return}open(B+'/?recipe='+enc)})();`;
}
