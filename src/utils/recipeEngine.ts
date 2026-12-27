import { parseIngredient } from 'parse-ingredient';
import type { Aisle, Ingredient, Recipe, RecipeDraft, RecipeStep, UnitSystem } from '../types';

export function makeId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

// --- Aisle Classifier (0 tokens) ---
const AISLE_KEYWORDS: Array<{ aisle: Aisle; words: string[] }> = [
  {
    aisle: 'Spices & Herbs',
    words: [
      'salt', 'pepper', 'paprika', 'cumin', 'turmeric', 'cinnamon', 'oregano', 'thyme',
      'rosemary', 'sage', 'chili flake', 'red pepper flake', 'cayenne', 'nutmeg',
      'cardamom', 'coriander', 'curry powder', 'garam masala', 'bay leaf', 'garlic powder',
      'onion powder', 'italian seasoning', 'five spice', 'sesame seed', 'vanilla extract',
      'baking powder', 'baking soda',
    ],
  },
  {
    aisle: 'Dairy & Eggs',
    words: [
      'butter', 'milk', 'cream', 'heavy cream', 'sour cream', 'yogurt', 'greek yogurt',
      'cheese', 'parmesan', 'mozzarella', 'cheddar', 'feta', 'ricotta', 'cream cheese',
      'egg', 'eggs', 'ghee', 'buttermilk', 'mascarpone', 'half-and-half', 'creme fraiche',
    ],
  },
  {
    aisle: 'Protein',
    words: [
      'chicken', 'beef', 'steak', 'pork', 'bacon', 'sausage', 'salmon', 'shrimp',
      'prawn', 'tuna', 'cod', 'fish', 'tofu', 'tempeh', 'turkey', 'lamb', 'prosciutto',
      'pancetta', 'egg white', 'ground beef', 'ground turkey', 'chickpea', 'lentil',
    ],
  },
  {
    aisle: 'Produce',
    words: [
      'garlic', 'onion', 'shallot', 'scallion', 'green onion', 'spring onion', 'tomato',
      'cherry tomato', 'lemon', 'lime', 'orange', 'avocado', 'cilantro', 'parsley', 'basil',
      'mint', 'dill', 'chive', 'ginger', 'carrot', 'celery', 'bell pepper', 'jalapeno',
      'chili', 'spinach', 'kale', 'arugula', 'lettuce', 'cucumber', 'zucchini', 'mushroom',
      'potato', 'sweet potato', 'broccoli', 'cauliflower', 'cabbage', 'blueberry',
      'raspberry', 'strawberry', 'blackberry', 'berry', 'berries', 'apple', 'pear', 'banana',
      'corn', 'pea', 'asparagus', 'eggplant', 'radish', 'herb',
    ],
  },
  {
    aisle: 'Bakery & Grains',
    words: [
      'pasta', 'spaghetti', 'rigatoni', 'penne', 'fettuccine', 'noodle', 'ramen', 'udon',
      'rice', 'jasmine', 'basmati', 'quinoa', 'oat', 'oats', 'bread', 'sourdough', 'baguette',
      'tortilla', 'pita', 'naan', 'bun', 'breadcrumb', 'panko', 'couscous', 'farro', 'flour',
    ],
  },
  {
    aisle: 'Pantry',
    words: [
      'olive oil', 'oil', 'sesame oil', 'soy sauce', 'tamari', 'vinegar', 'balsamic',
      'honey', 'maple syrup', 'sugar', 'brown sugar', 'broth', 'stock', 'cornstarch',
      'tomato paste', 'canned tomato', 'coconut milk', 'peanut butter', 'tahini', 'miso',
      'mustard', 'dijon', 'mayo', 'mayonnaise', 'olive', 'olives', 'caper', 'capers',
      'sriracha', 'hot sauce', 'worcestershire', 'fish sauce', 'rice vinegar', 'mirin',
      'wine', 'chocolate', 'cocoa', 'walnut', 'almond', 'pecan', 'pine nut', 'bean',
    ],
  },
];

export function classifyAisle(itemName: string): Aisle {
  const lower = itemName.toLowerCase();
  // Check exact-ish multi-word matches first (e.g. olive oil -> Pantry, garlic powder -> Spices)
  for (const group of AISLE_KEYWORDS) {
    for (const w of group.words) {
      if (lower.includes(w)) return group.aisle;
    }
  }
  return 'Other';
}

// --- Clean Single Ingredient Line with parse-ingredient ---
export function parseSingleIngredientLine(rawLine: string): Ingredient | null {
  const cleaned = rawLine
    .replace(/^[\s•·\-–—*◦▪▸►✓✔□☐]+\s*/, '')
    .replace(/^\d+[.)]\s+(?=[a-zA-Z])/, '')
    .trim();
  if (!cleaned || cleaned.length < 2) return null;
  if (isNonIngredientMetaLine(cleaned)) return null;

  try {
    const results = parseIngredient(cleaned);
    if (results.length > 0) {
      const first = results[0];
      let description = (first.description || cleaned).trim();
      let prepNote = '';
      const commaIdx = description.indexOf(',');
      if (commaIdx > 1) {
        prepNote = description.slice(commaIdx + 1).trim();
        description = description.slice(0, commaIdx).trim();
      }
      const amount =
        typeof first.quantity === 'number' && Number.isFinite(first.quantity)
          ? first.quantity
          : null;
      const unit = (first.unitOfMeasureID || first.unitOfMeasure || '').trim();
      return {
        id: makeId('ing'),
        amount,
        unit: normalizeUnitDisplay(unit),
        item: description,
        prepNote,
        aisle: classifyAisle(`${description} ${prepNote}`),
      };
    }
  } catch {
    // Fallback below
  }

  return {
    id: makeId('ing'),
    amount: null,
    unit: '',
    item: cleaned,
    prepNote: '',
    aisle: classifyAisle(cleaned),
  };
}

function normalizeUnitDisplay(unit: string): string {
  const u = unit.toLowerCase().trim();
  const map: Record<string, string> = {
    teaspoon: 'tsp',
    teaspoons: 'tsp',
    tablespoon: 'tbsp',
    tablespoons: 'tbsp',
    ounce: 'oz',
    ounces: 'oz',
    pound: 'lb',
    pounds: 'lb',
    gram: 'g',
    grams: 'g',
    kilogram: 'kg',
    kilograms: 'kg',
    milliliter: 'ml',
    milliliters: 'ml',
    liter: 'L',
    liters: 'L',
    cup: 'cup',
    cups: 'cups',
    clove: 'clove',
    cloves: 'cloves',
  };
  return map[u] || u;
}

// --- Auto-Detect Timer Duration in Step Text (0 tokens) ---
export function detectStepDurationSeconds(text: string): number | undefined {
  const lower = text.toLowerCase();
  // Match ranges like "10-12 minutes" -> pick midpoint or upper? Upper-middle gives reliable cue.
  const hourMinMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:hr|hrs|hour|hours)\s*(?:and\s*)?(\d+)?\s*(?:min|mins|minute|minutes)?/);
  if (hourMinMatch) {
    const hrs = Number(hourMinMatch[1]);
    const mins = hourMinMatch[2] ? Number(hourMinMatch[2]) : 0;
    const total = Math.round(hrs * 3600 + mins * 60);
    if (total >= 30 && total <= 36000) return total;
  }

  const rangeMinMatch = lower.match(/(\d+)\s*(?:-|–|to)\s*(\d+)\s*(?:min|mins|minute|minutes)\b/);
  if (rangeMinMatch) {
    const low = Number(rangeMinMatch[1]);
    const high = Number(rangeMinMatch[2]);
    return Math.round(((low + high) / 2) * 60);
  }

  const minMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:min|mins|minute|minutes)\b/);
  if (minMatch) {
    const total = Math.round(Number(minMatch[1]) * 60);
    if (total >= 15 && total <= 28800) return total;
  }

  const secMatch = lower.match(/(\d+)\s*(?:sec|secs|second|seconds)\b/);
  if (secMatch) {
    const total = Number(secMatch[1]);
    if (total >= 10 && total <= 3600) return total;
  }

  return undefined;
}

const UNICODE_FRACTIONS: Record<string, number> = {
  '¼': 0.25,
  '½': 0.5,
  '¾': 0.75,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '⅛': 0.125,
};

function parseLooseNumber(str: string): number {
  const s = str.trim();
  const mixed = s.match(/^(\d+)\s*([¼½¾⅓⅔⅛])$/);
  if (mixed) return Number(mixed[1]) + (UNICODE_FRACTIONS[mixed[2]] || 0);
  const mixedSlash = s.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixedSlash) return Number(mixedSlash[1]) + Number(mixedSlash[2]) / Number(mixedSlash[3]);
  const slash = s.match(/^(\d+)\/(\d+)$/);
  if (slash) return Number(slash[1]) / Number(slash[2]);
  if (UNICODE_FRACTIONS[s] !== undefined) return UNICODE_FRACTIONS[s];
  return Number(s);
}

// Normalize WordPress Recipe Maker screen-reader duplicate duration units
// (e.g. "3hours hrs 15minutes mins" -> "3 hours 15 minutes", "15minutes" -> "15 minutes")
function normalizeDurationText(raw: string): string {
  return raw
    .replace(/(\d)(hours?|hrs?|hr\.?|minutes?|mins?|min\.?|seconds?|secs?|sec\.?|days?)\b/gi, '$1 $2')
    .replace(/\b(?:hours?|hrs?|hr\.)\s+(?:hours?|hrs?|hr\.?)\b/gi, 'hours')
    .replace(/\b(?:minutes?|mins?|min\.)\s+(?:minutes?|mins?|min\.?)\b/gi, 'minutes')
    .replace(/\b(?:seconds?|secs?|sec\.)\s+(?:seconds?|secs?|sec\.?)\b/gi, 'seconds')
    .replace(/\b(?:days?)\s+(?:days?|d)\b/gi, 'days')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseDurationToMinutes(text: string): number | undefined {
  const lower = normalizeDurationText(text).toLowerCase().replace(/[.,;:]+$/, '');
  const numTok = '(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+\\s*[¼½¾⅓⅔⅛]|\\d+(?:\\.\\d+)?|[¼½¾⅓⅔⅛])';
  const hrMin = lower.match(
    new RegExp(
      `^(${numTok})\\s*(?:hrs?|hours?|hr\\.?|h)(?:\\s*,?\\s*(?:and\\s+)?(${numTok})\\s*(?:mins?|minutes?|min\\.?|m))?(?:\\s*\\([^)]{0,30}\\))?$`
    )
  );
  if (hrMin) {
    const hrs = parseLooseNumber(hrMin[1]);
    const mins = hrMin[2] ? parseLooseNumber(hrMin[2]) : 0;
    if (Number.isFinite(hrs) && Number.isFinite(mins)) {
      return Math.round(hrs * 60 + mins);
    }
  }
  const minOnly = lower.match(new RegExp(`^(${numTok})\\s*(?:mins?|minutes?|min\\.?|m)(?:\\s*\\([^)]{0,30}\\))?$`));
  if (minOnly) {
    const mins = parseLooseNumber(minOnly[1]);
    if (Number.isFinite(mins)) return Math.round(mins);
  }
  return undefined;
}

// Matches standalone durations, temps, nutrition lines, ratings, or recipe-card metadata
// that should NEVER be treated as ingredients.
function isNonIngredientMetaLine(raw: string): boolean {
  const line = normalizeDurationText(raw.replace(/^[\s•·\-–—*◦▪▸►✓✔□☐]+\s*/, ''));
  if (!line) return true;
  const lower = line.toLowerCase();

  // Bare numbers or standalone time units (common when copying from CSS grid recipe cards)
  if (/^\d+(?:\.\d+)?\s*[.,;:]*$/.test(line)) return true;
  if (/^(?:hrs?|hours?|hr\.?|mins?|minutes?|min\.?|secs?|seconds?|sec\.?|days?|weeks?|overnight)\s*[.,;:]*$/i.test(line)) {
    return true;
  }

  // Compact durations: "15m", "1h", "1h 30m", "2h15m", "45s"
  if (/^(?:about\s+|approx\.?\s*|~\s*)?(?:\d+(?:\.\d+)?\s*h\s*)?(?:\d+(?:\.\d+)?\s*m\s*)?(?:\d+\s*s)?$/i.test(line) && /\d/.test(line) && /[hms]/i.test(line)) {
    return true;
  }

  // Pure duration lines: "15 minutes", "1 hr 30 mins", "3hours hrs 15minutes mins", "1 hour, 20 minutes",
  // "1½ hours", "2 hours (plus chilling)", "10–12 min", "15 mins prep", "30 minutes, plus cooling"
  const numTok = '(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+\\s*[¼½¾⅓⅔⅛]|\\d+(?:\\.\\d+)?|[¼½¾⅓⅔⅛])';
  const rangeTok = `(?:${numTok}\\s*(?:-|–|—|to)\\s*)?${numTok}`;
  const unitTok = '(?:hrs?|hours?|hr\\.?|mins?|minutes?|min\\.?|secs?|seconds?|sec\\.?|days?)';
  const trailingQual =
    '(?:total|prep|cook(?:ing)?|bake|baking|active|inactive|passive|rest(?:ing)?|chill(?:ing)?|cool(?:ing)?|stand(?:ing)?|soak(?:ing)?|hands[- ]?on|hands[- ]?off|ris(?:e|ing)|marinat(?:e|ing)|time|or\\s+overnight|or\\s+more|or\\s+less|each\\s+side|per\\s+side)';
  const pureDuration = new RegExp(
    `^(?:about\\s+|approx\\.?\\s*|roughly\\s*|around\\s*|~\\s*|over\\s+|under\\s+|up\\s+to\\s+)?${rangeTok}\\s*${unitTok}\\b(?:\\s+(?:hrs?|hours?|hr\\.?|mins?|minutes?|min\\.?|secs?|seconds?|sec\\.?|days?)\\b)?(?:\\s*,?\\s*(?:and\\s+)?${rangeTok}\\s*${unitTok}\\b(?:\\s+(?:hrs?|hours?|hr\\.?|mins?|minutes?|min\\.?|secs?|seconds?|sec\\.?|days?)\\b)?)*(?:\\s+${trailingQual})*(?:,?\\s+plus\\s+[^,]{1,35})?(?:\\s*\\([^)]{0,45}\\))?\\s*[.,;:]*$`,
    'i'
  );
  if (pureDuration.test(line)) return true;

  // Compact durations mixed with qualifiers: "1h 20m total", "15m prep", "2h chill"
  if (new RegExp(`^(?:\\d+\\s*h\\s*)?(?:\\d+\\s*m\\s*)(?:\\d+\\s*s\\s*)?(?:${trailingQual})*$`, 'i').test(line) && /\d/.test(line)) {
    return true;
  }

  // Combined horizontal recipe-card metadata bars (e.g. "Prep Time 15 mins Cook Time 30 mins Total Time 45 mins" or "Course: Main CourseCuisine: American Servings: 6 Author: Chris Joe")
  const metaKeywordHits = lower.match(
    /\b(?:prep(?:\s*time)?|cook(?:\s*time)?|bake(?:\s*time)?|total(?:\s*time)?|active(?:\s*time)?|inactive(?:\s*time)?|rest(?:\s*time)?|chill(?:\s*time)?|hands[- ]?on(?:\s*time)?|course|cuisine|author|keywords?|diet|difficulty|servings?|yields?|calories?|carbs?|carbohydrates?|protein|fat|sodium|fiber|sugar)\b/g
  );
  if (metaKeywordHits && metaKeywordHits.length >= 2 && (/\d/.test(line) || line.includes('|') || line.includes(':'))) {
    return true;
  }

  // Labeled time/meta lines: "Prep Time: 15 minutes", "Total: 1 hr 10 mins", "Calories: 420 kcal", etc.
  // Word boundary \b prevents dropping real ingredients like "Cooked rice", "Baked beans", "Chilled butter", "Soaked cashews".
  if (
    /^(?:prep(?:\s*time)?|cook(?:\s*time)?|bake(?:\s*time)?|total(?:\s*time)?|active(?:\s*time)?|inactive(?:\s*time)?|passive(?:\s*time)?|hands[- ]?on(?:\s*time)?|rest(?:ing)?(?:\s*time)?|chill(?:\s*time)?|rise(?:\s*time)?|marinat(?:e|ing)(?:\s*time)?|additional(?:\s*time)?|soak(?:\s*time)?|wait(?:\s*time)?|time|servings?|serves?|yields?|makes?|portions?|course|cuisine|category|author|keywords?|diet|difficulty|calories?|nutrition|rating|votes?)\b\s*:?\s*.*$/i.test(
      line
    ) &&
    line.length < 75 &&
    !/^(?:prep|bake|cook|rest|chill|marinate|soak)\s+(?:the|a|an|your|in|on)\b/i.test(line)
  ) {
    if (line.includes(':') || line.split(/\s+/).length <= 5) return true;
  }

  // Standalone serving/portion counts: "4 servings", "6–8 portions", "4 people"
  if (/^(?:\d+\s*(?:-|–|—|to)\s*)?\d+\s*(?:servings?|portions?|people|persons?)\b/i.test(line) && line.length < 32) {
    return true;
  }

  // Pure temperature lines: "400°F", "200 °C"
  if (/^\d{2,3}\s*°?\s*[fc]\b\s*[.,;:]*$/i.test(line)) return true;

  // Nutrition values: "420 kcal", "18g protein", "24 g carbs", "Calories: 350", "Fat: 12g"
  if (
    /^(?:\d+(?:\.\d+)?\s*(?:kcal|cal(?:ories?)?|kj|mg|mcg|g)\b(?:\s*(?:protein|carbs?|carbohydrates?|fat|saturated fat|fiber|fibre|sugar|sodium|cholesterol))?)$/i.test(
      line
    )
  ) {
    return true;
  }
  if (/^(?:total\s+fat|saturated\s+fat|trans\s+fat|cholesterol|sodium|total\s+carbohydrates?|carbohydrates?|carbs?|dietary\s+fiber|fiber|fibre|sugars?|protein|potassium|calcium|iron|vitamin\s+[a-z0-9]+)\b\s*:?\s*\d/i.test(line)) {
    return true;
  }

  // Common recipe blog chrome / ratings
  if (/^\d+(?:\.\d+)?\s*(?:\/\s*5|stars?|from\s+\d+\s+votes?)\b/i.test(lower)) return true;
  if (/^(?:print(?:\s+recipe)?|save(?:\s+recipe)?|jump to recipe|pin(?:\s+recipe)?|share|rate this recipe|scale|us customary|metric|1x|2x|3x)$/i.test(lower)) {
    return true;
  }

  return false;
}

// --- Deterministic Caption / OCR Text -> Recipe Draft Parser (0 tokens) ---
export function parseCaptionToRecipe(
  rawText: string,
  meta?: {
    sourceUrl?: string;
    title?: string;
    creatorHandle?: string;
    prepMinutes?: number;
    cookMinutes?: number;
    baseServings?: number;
    extractionSource?: 'caption' | 'blog' | 'ocr';
  }
): RecipeDraft {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    // Strip hashtags-only lines at the end of Instagram captions
    .filter((l) => !(l.startsWith('#') && l.split(/\s+/).every((t) => t.startsWith('#'))));

  let detectedTitle = meta?.title?.trim() || '';
  let detectedServings = meta?.baseServings || 4;
  let detectedPrep = meta?.prepMinutes;
  let detectedCook = meta?.cookMinutes;
  let detectedCreator = meta?.creatorHandle?.trim() || '';
  let detectedCourse = '';

  const ingHeaderRegex = /^(?:ingredients|what you(?:'ll| will)? need|for the (?:sauce|marinade|base|topping|bowl|glaze|crumble|dressing)|you(?:'ll| will) need)\s*:?\s*$/i;
  const stepHeaderRegex = /^(?:instructions|directions|method|steps|how to make|preparation|to make|to assemble)\s*:?\s*$/i;
  const noteHeaderRegex = /^(?:notes?|tips?|chef'?s note|serve with|storage)\s*:?\s*$/i;
  const ignoreSectionHeaderRegex = /^(?:equipment|tools|utensils|nutrition(?:\s+(?:facts?|info(?:rmation)?))?|keywords?|course|cuisine|author|video|did you make this\??)\s*:?\s*$/i;
  const ignorePromoRegex = /^(?:save this|follow (?:me|for)|comment ["']?recipe|link in bio|drop a |like &|share this|tag a friend|tried this recipe\??|mention @)/i;

  const ingLines: string[] = [];
  const stepLines: string[] = [];
  const noteLines: string[] = [];
  let mode: 'intro' | 'ingredients' | 'steps' | 'notes' | 'ignore' = 'intro';
  let pendingMeta: 'prep' | 'cook' | 'total' | 'servings' | null = null;
  let pendingNumber: number | null = null;

  for (const line of lines) {
    if (ignorePromoRegex.test(line)) continue;

    // Handle multi-line Print Recipe labels (e.g. "Prep Time" / "15 minutes" or "Prep Time" / "15" / "minutes")
    if (pendingMeta) {
      if (pendingNumber !== null) {
        const unitMatch = line.toLowerCase().match(/^(hrs?|hours?|hr\.?|h|mins?|minutes?|min\.?|m)\.?$/);
        if (unitMatch) {
          const mins = /^h/.test(unitMatch[1]) ? Math.round(pendingNumber * 60) : Math.round(pendingNumber);
          if (pendingMeta === 'prep') detectedPrep = mins;
          if (pendingMeta === 'cook') detectedCook = mins;
          pendingMeta = null;
          pendingNumber = null;
          continue;
        }
        pendingNumber = null;
      }

      const dur = parseDurationToMinutes(line);
      if (dur !== undefined) {
        if (pendingMeta === 'prep') detectedPrep = dur;
        if (pendingMeta === 'cook') detectedCook = dur;
        pendingMeta = null;
        pendingNumber = null;
        continue;
      }
      const bareNum = line.match(/^(\d+(?:\.\d+)?)$/);
      if (bareNum && (pendingMeta === 'prep' || pendingMeta === 'cook' || pendingMeta === 'total')) {
        pendingNumber = Number(bareNum[1]);
        continue;
      }
      const numMatch = line.match(/^(\d+(?:\.\d+)?)\b/);
      if (pendingMeta === 'servings' && numMatch && line.length < 24) {
        detectedServings = Math.min(48, Math.max(1, Number(numMatch[1])));
        pendingMeta = null;
        continue;
      }
      pendingMeta = null;
      pendingNumber = null;
    }

    if (/^prep(?:\s*time)?\s*:?$/i.test(line)) {
      pendingMeta = 'prep';
      continue;
    }
    if (/^(?:cook|bake)(?:\s*time)?\s*:?$/i.test(line)) {
      pendingMeta = 'cook';
      continue;
    }
    if (/^total(?:\s*time)?\s*:?$/i.test(line)) {
      pendingMeta = 'total';
      continue;
    }
    if (/^(?:servings?|serves?|yields?|portions?)\s*:?$/i.test(line)) {
      pendingMeta = 'servings';
      continue;
    }

    // Inline metadata pulls
    if (!detectedCreator) {
      const hm = line.match(/^@([a-zA-Z0-9._]{2,35})/);
      if (hm) detectedCreator = `@${hm[1]}`;
    }

    // Combined single-line metadata bar (e.g. "Prep Time 15 mins Cook Time 1 hr 10 mins Servings 4"
    // or "Course: Main CourseCuisine: American Servings: 6 Author: Chris Joe")
    const comboHits = line.toLowerCase().match(
      /\b(?:prep(?:\s*time)?|cook(?:\s*time)?|bake(?:\s*time)?|total(?:\s*time)?|course|cuisine|author|servings?|serves?|yields?|calories?)\b/g
    );
    if (comboHits && comboHits.length >= 2 && (/\d/.test(line) || line.includes(':') || line.includes('|'))) {
      const normLine = normalizeDurationText(line);
      const durPattern = '(\\d+(?:\\.\\d+)?\\s*(?:hrs?|hours?|h)(?:\\s*(?:and\\s+)?\\d+\\s*(?:mins?|minutes?|m))?|\\d+(?:\\.\\d+)?\\s*(?:mins?|minutes?|m))';
      const pMatch = normLine.match(new RegExp(`\\bprep(?:\\s*time)?\\s*:?\\s*${durPattern}`, 'i'));
      const cMatch = normLine.match(new RegExp(`\\b(?:cook|bake)(?:\\s*time)?\\s*:?\\s*${durPattern}`, 'i'));
      const sMatch = normLine.match(/\b(?:servings?|serves?|yields?)\s*:?\s*(\d+)/i);
      const courseMatch = line.match(/\bcourse\s*:\s*([^|:]+?)(?=(?:cuisine|servings?|serves?|yields?|author|calories?|prep|cook|total|keywords?)\s*:|$)/i);
      if (pMatch) {
        const d = parseDurationToMinutes(pMatch[1]);
        if (d !== undefined) detectedPrep = d;
      }
      if (cMatch) {
        const d = parseDurationToMinutes(cMatch[1]);
        if (d !== undefined) detectedCook = d;
      }
      if (sMatch) {
        detectedServings = Math.min(48, Math.max(1, Number(sMatch[1])));
      }
      if (courseMatch) {
        detectedCourse = courseMatch[1].trim();
      }
      continue;
    }

    const courseInline = line.match(/^course\s*:\s*(.+)$/i);
    if (courseInline && line.length < 48) {
      detectedCourse = courseInline[1].trim();
      continue;
    }

    const servingsMatch =
      line.match(/\b(?:serves?|servings?|makes?|yields?)\s*:?\s*(\d+)/i) ||
      line.match(/^(\d+)\s*(?:servings?|portions?)\b/i);
    if (servingsMatch && line.length < 36) {
      detectedServings = Math.min(48, Math.max(1, Number(servingsMatch[1])));
      continue;
    }

    const prepInline = line.match(/^prep(?:\s*time)?\s*:?\s*(.+)$/i);
    if (prepInline && line.length < 48) {
      const dur = parseDurationToMinutes(prepInline[1]);
      if (dur !== undefined) {
        detectedPrep = dur;
        continue;
      }
    }

    const cookInline = line.match(/^(?:cook|bake)(?:\s*time)?\s*:?\s*(.+)$/i);
    if (cookInline && line.length < 48) {
      const dur = parseDurationToMinutes(cookInline[1]);
      if (dur !== undefined) {
        detectedCook = dur;
        continue;
      }
    }

    if (ingHeaderRegex.test(line)) {
      mode = 'ingredients';
      continue;
    }
    if (stepHeaderRegex.test(line)) {
      mode = 'steps';
      continue;
    }
    if (noteHeaderRegex.test(line)) {
      mode = 'notes';
      continue;
    }
    if (ignoreSectionHeaderRegex.test(line)) {
      mode = 'ignore';
      continue;
    }

    // Inline header prefix like "Ingredients: 2 eggs, ..."
    if (/^ingredients?\s*:/i.test(line)) {
      mode = 'ingredients';
      const rest = line.replace(/^ingredients?\s*:/i, '').trim();
      if (rest && !isNonIngredientMetaLine(rest)) ingLines.push(rest);
      continue;
    }
    if (/^(?:instructions?|directions?|method|steps?)\s*:/i.test(line)) {
      mode = 'steps';
      const rest = line.replace(/^(?:instructions?|directions?|method|steps?)\s*:/i, '').trim();
      if (rest) stepLines.push(rest);
      continue;
    }

    if (mode === 'ignore') {
      continue;
    }

    if (mode === 'ingredients') {
      if (isNonIngredientMetaLine(line)) continue;
      // Auto-switch if user forgot a header and starts writing numbered sentences
      if (/^\d+[.)]\s+[A-Z]/.test(line) && line.length > 35) {
        mode = 'steps';
        stepLines.push(line);
      } else {
        ingLines.push(line);
      }
    } else if (mode === 'steps') {
      if (/^(?:print(?:\s+recipe)?|save(?:\s+recipe)?|pin|share)$/i.test(line)) continue;
      stepLines.push(line);
    } else if (mode === 'notes') {
      noteLines.push(line);
    } else {
      // Skip non-ingredient durations/metadata before using intro heuristics
      if (isNonIngredientMetaLine(line)) continue;

      // Intro heuristic: first short clean line is title; lines starting with quantities are ingredients!
      const startsWithQty = /^[\s•·\-*]*(\d+|[¼½¾⅓⅔⅛])/.test(line);
      const isBullet = /^[•·\-*◦▪]\s*/.test(line);
      if (!detectedTitle && line.length >= 3 && line.length <= 90 && !startsWithQty && !isBullet) {
        detectedTitle = line.replace(/[\u{1F300}-\u{1FAFF}]+/gu, '').trim();
      } else if (startsWithQty || isBullet) {
        if (/^\d+[.)]\s+\S+\s+\S+\s+\S+\s+\S+/.test(line) && line.length > 42) {
          stepLines.push(line);
        } else {
          ingLines.push(line);
        }
      } else if (line.length > 45 && /[.]/.test(line)) {
        stepLines.push(line);
      }
    }
  }

  const ingredients = ingLines
    .filter((line) => !isNonIngredientMetaLine(line))
    .map(parseSingleIngredientLine)
    .filter((i): i is Ingredient => Boolean(i));

  const steps: RecipeStep[] = stepLines
    .map((line, idx) => {
      const text = line.replace(/^(?:step\s*\d+[:.)\-]?\s*|\d+[.)]\s*|[•·\-*]\s*)/i, '').trim();
      return {
        order: idx + 1,
        text,
        durationSeconds: detectStepDurationSeconds(text),
      };
    })
    .filter((s) => s.text.length > 2);

  // Guess lightweight tags from title, course, and parsed ingredients using word boundaries (0 tokens)
  const hasWord = (text: string, words: string[]) =>
    words.some((w) => {
      const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`\\b${escaped}\\b`, 'i').test(text);
    });

  const titleText = detectedTitle;
  const courseText = detectedCourse;
  const ingText = ingredients.map((i) => i.item).join(' ');
  const mainContext = `${titleText} ${ingText}`;
  const totalMinutes = (detectedPrep ?? 0) + (detectedCook ?? 0);

  const isSavoryCourse = hasWord(courseText, [
    'main', 'main course', 'entree', 'entrée', 'dinner', 'lunch', 'appetizer', 'side', 'soup', 'salad', 'breakfast',
  ]);
  const isDessertCourse = hasWord(courseText, ['dessert', 'sweets', 'treat']);
  const hasMeatOrFish = hasWord(mainContext, [
    'chicken', 'drumsticks', 'thighs', 'wings', 'beef', 'steak', 'pork', 'bacon', 'sausage',
    'salmon', 'shrimp', 'prawn', 'tuna', 'cod', 'fish', 'turkey', 'lamb', 'prosciutto', 'pancetta',
  ]);

  const tags: string[] = [];

  // Quick: trust parsed total time when present; otherwise only trust title hints
  if (
    (totalMinutes > 0 && totalMinutes <= 30) ||
    (totalMinutes === 0 && hasWord(titleText, ['quick', 'weeknight', '10 min', '10-minute', '15 min', '15-minute', '20 min', '20-minute']))
  ) {
    tags.push('Quick');
  }

  // Pasta
  if (
    hasWord(titleText, ['pasta', 'spaghetti', 'rigatoni', 'penne', 'fettuccine', 'linguine', 'noodle', 'noodles', 'ramen', 'udon', 'lasagna', 'mac and cheese']) ||
    hasWord(ingText, ['pasta', 'spaghetti', 'rigatoni', 'penne', 'fettuccine', 'linguine', 'ramen', 'udon'])
  ) {
    tags.push('Pasta');
  }

  // High Protein
  if (
    hasWord(titleText, ['high protein', 'protein']) ||
    hasMeatOrFish ||
    hasWord(mainContext, ['tofu', 'tempeh'])
  ) {
    tags.push('High Protein');
  }

  // Vegetarian (never when meat/poultry/fish is in title or ingredients)
  if (
    !hasMeatOrFish &&
    (hasWord(titleText, ['vegetarian', 'veggie', 'vegan', 'tofu', 'tempeh', 'chickpea', 'lentil']) ||
      hasWord(courseText, ['vegetarian', 'vegan']))
  ) {
    tags.push('Vegetarian');
  }

  // Dessert (word-bounded so "crispy" never matches "crisp" and "pierce" never matches "pie")
  const dessertWords = [
    'dessert', 'cake', 'cupcake', 'cookie', 'cookies', 'brownie', 'brownies', 'blondie',
    'pie', 'tart', 'crisp', 'crumble', 'cobbler', 'cheesecake', 'pudding', 'mousse',
    'ice cream', 'sorbet', 'fudge', 'truffle', 'donut', 'doughnut', 'muffin', 'scone',
    'biscotti', 'tiramisu', 'panna cotta', 'macaron', 'pavlova', 'shortbread', 'candy',
  ];
  if (isDessertCourse || (!isSavoryCourse && !hasMeatOrFish && hasWord(titleText, dessertWords))) {
    tags.push('Dessert');
  }

  // One Pan
  if (hasWord(titleText, ['sheet pan', 'one pan', 'one-pan', 'one pot', 'one-pot', 'skillet'])) {
    tags.push('One Pan');
  }

  return {
    title: detectedTitle || 'Untitled Reel Recipe',
    description: '',
    sourceUrl: meta?.sourceUrl?.trim() || '',
    creatorHandle: detectedCreator,
    extractionSource: meta?.extractionSource || 'caption',
    coverImageKey: suggestCoverKey(detectedTitle, ingredients, tags),
    prepMinutes: detectedPrep,
    cookMinutes: detectedCook,
    baseServings: detectedServings,
    ingredients,
    steps,
    nutrition: undefined,
    tags: tags.slice(0, 6),
    collectionIds: [],
    isFavorite: false,
    notes: noteLines.join(' ').slice(0, 1200),
  };
}

// Suggest the best cookbook illustration key based on dish title, tags, and main ingredients (0 tokens)
export function suggestCoverKey(
  title: string,
  ingredients: Array<{ item: string }> = [],
  tags: string[] = []
): string {
  const hasWord = (text: string, words: string[]) =>
    words.some((w) => {
      const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`\\b${escaped}\\b`, 'i').test(text);
    });

  const t = title || '';
  const tagText = tags.join(' ');
  const ingText = ingredients.map((i) => i.item).join(' ');

  if (hasWord(t, ['soup', 'stew', 'chili', 'broth', 'chowder', 'bisque', 'ramen', 'pho', 'gumbo', 'curry'])) {
    return 'soup';
  }
  if (hasWord(t, ['salad', 'slaw', 'greens', 'caesar', 'vinaigrette', 'cobb'])) {
    return 'salad';
  }
  if (
    hasWord(tagText, ['dessert']) ||
    hasWord(t, [
      'dessert', 'cake', 'cupcake', 'cookie', 'cookies', 'brownie', 'brownies', 'blondie',
      'tart', 'crisp', 'crumble', 'cobbler', 'cheesecake', 'pudding', 'mousse',
      'ice cream', 'sorbet', 'fudge', 'muffin', 'scone', 'tiramisu', 'panna cotta',
      'shortbread', 'donut', 'doughnut', 'pie',
    ]) && !hasWord(t, ['chicken', 'beef', 'pork', 'steak', 'salmon', 'shepherd'])
  ) {
    return 'dessert';
  }
  if (hasWord(t, ['chicken', 'wings', 'drumstick', 'drumsticks', 'thighs', 'turkey']) || hasWord(ingText, ['chicken', 'drumsticks'])) {
    return 'chicken';
  }
  if (hasWord(t, ['beef', 'steak', 'burger', 'burgers', 'brisket', 'ribeye', 'sirloin', 'meatball', 'meatballs', 'ragu', 'bolognese', 'roast beef']) || hasWord(ingText, ['beef', 'steak', 'chuck roast'])) {
    return 'beef';
  }
  if (hasWord(t, ['pork', 'bacon', 'ham', 'sausage', 'prosciutto', 'pancetta', 'carnitas', 'ribs', 'pork chop']) || hasWord(ingText, ['pork', 'bacon', 'sausage', 'pancetta'])) {
    return 'pork';
  }
  if (hasWord(t, ['salmon', 'shrimp', 'prawn', 'prawns', 'fish', 'tuna', 'cod', 'tilapia', 'crab', 'lobster', 'scallop', 'scallops', 'calamari', 'seafood']) || hasWord(ingText, ['salmon', 'shrimp', 'prawn', 'tuna', 'cod'])) {
    return 'seafood';
  }
  if (hasWord(t, ['tofu', 'tempeh', 'edamame', 'chickpea', 'chickpeas', 'lentil', 'lentils']) || hasWord(ingText, ['tofu', 'tempeh'])) {
    return 'tofu';
  }
  return 'other';
}

// --- Fraction Formatter & Unit Converter ---
const FRACTIONS: Array<[number, string]> = [
  [0, ''],
  [0.125, '⅛'],
  [0.25, '¼'],
  [0.333, '⅓'],
  [0.5, '½'],
  [0.667, '⅔'],
  [0.75, '¾'],
  [0.875, '⅞'],
  [1, ''],
];

export function formatQuantity(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val) || val <= 0) return '';
  if (val >= 10) return Number.isInteger(val) ? String(val) : String(Math.round(val));
  const whole = Math.floor(val);
  const frac = val - whole;
  let best = FRACTIONS[0];
  let bestDiff = Infinity;
  for (const f of FRACTIONS) {
    const diff = Math.abs(frac - f[0]);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = f;
    }
  }
  if (best[0] === 1) return String(whole + 1);
  if (best[0] === 0) return String(whole);
  return whole > 0 ? `${whole} ${best[1]}` : best[1];
}

export function convertIngredientDisplay(
  ing: Ingredient,
  scale: number,
  system: UnitSystem
): { amountText: string; unitText: string; rawAmount: number | null; rawUnit: string } {
  if (ing.amount === null || ing.amount === undefined) {
    return { amountText: '', unitText: ing.unit || '', rawAmount: null, rawUnit: ing.unit || '' };
  }

  let amount = ing.amount * scale;
  let unit = (ing.unit || '').toLowerCase().trim();

  if (system === 'metric') {
    if (unit === 'cup' || unit === 'cups') {
      amount = Math.round((amount * 240) / 5) * 5;
      unit = 'ml';
    } else if (unit === 'tbsp') {
      amount = Math.round(amount * 15);
      unit = 'ml';
    } else if (unit === 'tsp') {
      amount = Math.round(amount * 5 * 2) / 2;
      unit = 'ml';
    } else if (unit === 'oz') {
      amount = Math.round((amount * 28.35) / 5) * 5;
      unit = 'g';
    } else if (unit === 'lb') {
      amount = Math.round((amount * 453.6) / 10) * 10;
      unit = 'g';
    } else if (unit === 'fl oz') {
      amount = Math.round(amount * 30);
      unit = 'ml';
    }
  } else {
    // Convert metric -> US
    if (unit === 'ml') {
      if (amount >= 60) {
        amount = amount / 240;
        unit = amount > 1.05 ? 'cups' : 'cup';
      } else if (amount >= 14) {
        amount = amount / 15;
        unit = 'tbsp';
      } else {
        amount = amount / 5;
        unit = 'tsp';
      }
    } else if (unit === 'g') {
      if (amount >= 450) {
        amount = Math.round((amount / 453.6) * 10) / 10;
        unit = 'lb';
      } else {
        amount = Math.round((amount / 28.35) * 4) / 4;
        unit = 'oz';
      }
    }
  }

  return {
    amountText: formatQuantity(amount),
    unitText: unit,
    rawAmount: amount,
    rawUnit: unit,
  };
}

// Convert Fahrenheit <-> Celsius inside step instructions
export function convertStepTemperatures(text: string, system: UnitSystem): string {
  if (system === 'metric') {
    return text.replace(/(\d{3})\s*°?\s*F\b/gi, (_, fStr) => {
      const f = Number(fStr);
      const c = Math.round(((f - 32) * 5) / 9 / 5) * 5;
      return `${c}°C`;
    });
  }
  return text.replace(/(\d{2,3})\s*°?\s*C\b/gi, (_, cStr) => {
    const c = Number(cStr);
    const f = Math.round(((c * 9) / 5 + 32) / 5) * 5;
    return `${f}°F`;
  });
}

export function formatTimerSeconds(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
}

// Normalize grocery item key for smart merging
export function normalizeGroceryKey(name: string, unit: string): string {
  const cleanName = name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .trim()
    .replace(/\b(tomatoes)\b/, 'tomato')
    .replace(/\b(cloves)\b/, 'clove')
    .replace(/\b(lemons)\b/, 'lemon')
    .replace(/\b(onions)\b/, 'onion')
    .replace(/\b(eggs)\b/, 'egg')
    .replace(/\b(scallions)\b/, 'scallion')
    .replace(/\b(shallots)\b/, 'shallot')
    .replace(/s$/, (m, offset, str) => (str.length > 4 && !str.endsWith('ss') ? '' : m));
  const cleanUnit = unit.toLowerCase().replace(/s$/, '');
  return `${cleanName}__${cleanUnit}`;
}

export function recipeToDraft(recipe: Recipe): RecipeDraft {
  return {
    id: recipe.id,
    title: recipe.title,
    description: recipe.description || '',
    sourceUrl: recipe.sourceUrl || '',
    creatorHandle: recipe.creatorHandle || '',
    extractionSource: recipe.extractionSource,
    coverImageKey: recipe.coverImageKey || 'other',
    prepMinutes: recipe.prepMinutes,
    cookMinutes: recipe.cookMinutes,
    baseServings: recipe.baseServings,
    ingredients: recipe.ingredients.map((i) => ({ ...i })),
    steps: recipe.steps.map((s) => ({ ...s })),
    nutrition: recipe.nutrition ? { ...recipe.nutrition } : undefined,
    tags: [...recipe.tags],
    collectionIds: [...recipe.collectionIds],
    isFavorite: recipe.isFavorite,
    notes: recipe.notes || '',
  };
}

// Gentle Web Audio chime when Cook Mode timer finishes
export function playTimerChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + idx * 0.14 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.14 + 0.65);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.14);
      osc.stop(ctx.currentTime + idx * 0.14 + 0.7);
    });
  } catch {
    // Silent fail on restricted autoplay
  }
}

// Format YYYY-MM-DD local date key
export function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentWeekDates(offsetWeeks = 0): Date[] {
  const now = new Date();
  const day = now.getDay(); // 0 = Sun
  const diffToMon = (day === 0 ? -6 : 1 - day) + offsetWeeks * 7;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMon);
  return Array.from({ length: 7 }, (_, i) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i));
}
