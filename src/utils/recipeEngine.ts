import { parseIngredient } from 'parse-ingredient';
import type { Aisle, Ingredient, Recipe, RecipeDraft, RecipeStep, UnitSystem } from '../types';
import { cleanRecipeTitle } from './captionLinks';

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
      'baking powder', 'baking soda', 'white pepper', 'black pepper', 'msg', 'bouillon', 'gochugaru', 'paprika',
    ],
  },
  {
    aisle: 'Dairy & Eggs',
    words: [
      'butter', 'milk', 'cream', 'heavy cream', 'sour cream', 'yogurt', 'yoghurt', 'greek yogurt', 'greek yoghurt',
      'cheese', 'parmesan', 'mozzarella', 'cheddar', 'feta', 'ricotta', 'cream cheese',
      'egg', 'eggs', 'ghee', 'buttermilk', 'mascarpone', 'half-and-half', 'creme fraiche',
    ],
  },
  {
    aisle: 'Protein',
    words: [
      'chicken', 'drumstick', 'thigh', 'wings', 'beef', 'mince', 'steak', 'pork', 'bacon', 'sausage', 'salmon', 'shrimp',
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
      'chili', 'chilli', 'spinach', 'kale', 'arugula', 'lettuce', 'cucumber', 'zucchini', 'courgette', 'mushroom',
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
      'sriracha', 'hot sauce', 'worcestershire', 'fish sauce', 'oyster sauce', 'hoisin',
      'gochujang', 'sambal', 'chili oil', 'chili crisp', 'rice vinegar', 'black vinegar',
      'shaoxing', 'cooking wine', 'mirin', 'dashi', 'corn starch', 'potato starch',
      'wine', 'chocolate', 'cocoa', 'walnut', 'almond', 'pecan', 'pine nut', 'bean',
      'water',
    ],
  },
];

export function classifyAisle(itemName: string): Aisle {
  const matchAisle = (text: string): Aisle => {
    const lower = text.toLowerCase();
    for (const group of AISLE_KEYWORDS) {
      for (const w of group.words) {
        if (lower.includes(w)) return group.aisle;
      }
    }
    return 'Other';
  };
  const withoutParens = itemName.replace(/\([^)]*\)/g, '').trim();
  if (withoutParens && withoutParens !== itemName) {
    const headAisle = matchAisle(withoutParens);
    if (headAisle !== 'Other') return headAisle;
  }
  return matchAisle(itemName);
}

const INGREDIENT_EMOJI_RULES: Array<[RegExp, string]> = [
  // Multi-word specifics first
  [/\b(?:soy sauce|tamari|teriyaki|hoisin|oyster sauce|worcestershire|fish sauce)\b/i, '🫙'],
  [/\b(?:hot sauce|sriracha|gochujang|sambal|chili crisp|chili oil)\b/i, '🌶️'],
  [/\b(?:olive oil|vegetable oil|canola oil|avocado oil|sesame oil|coconut oil|neutral oil|cooking oil|oil)\b/i, '🫙'],
  [/\b(?:peanut butter|almond butter|tahini)\b/i, '🥜'],
  [/\b(?:cream cheese|sour cream|heavy cream|whipping cream|creme fraiche|mascarpone)\b/i, '🥛'],
  [/\b(?:green onions?|spring onions?|scallions?|chives?)\b/i, '🧅'],
  [/\b(?:sweet potatoes?)\b/i, '🍠'],
  [/\b(?:bell peppers?|capsicum)\b/i, '🫑'],
  [/\b(?:chili flakes?|red pepper flakes?|cayenne|paprika|harissa|chili|chilli|chile|jalapeno|serrano)\b/i, '🌶️'],
  [/\b(?:garlic powder|onion powder|ginger powder|curry powder|cumin|turmeric|cinnamon|nutmeg|cardamom|coriander|garam masala|ras el hanout|five spice|italian seasoning|msg|bouillon|baking powder|baking soda|vanilla)\b/i, '🧂'],
  [/\b(?:black pepper|white pepper|peppercorns?|pepper)\b/i, '🧂'],
  [/\b(?:sea salt|kosher salt|table salt|salt)\b/i, '🧂'],
  [/\b(?:brown sugar|powdered sugar|caster sugar|icing sugar|sugar|honey|maple syrup|agave)\b/i, '🍯'],
  [/\b(?:rice vinegar|black vinegar|apple cider vinegar|balsamic|vinegar|mirin|shaoxing|cooking wine|wine)\b/i, '🍾'],
  [/\b(?:tomato paste|tomato sauce|canned tomato|crushed tomato|cherry tomato|tomatoes?|tomato)\b/i, '🍅'],
  [/\b(?:corn\s*starch|potato starch|tapioca|all[- ]purpose flour|bread flour|flour)\b/i, '🌾'],
  [/\b(?:chicken broth|beef broth|vegetable broth|broth|stock|dashi|water)\b/i, '🥣'],
  [/\b(?:coconut milk|almond milk|oat milk|buttermilk|milk|half[- ]and[- ]half|yogurt|yoghurt)\b/i, '🥛'],
  [/\b(?:mayo|mayonnaise|mustard|dijon|ketchup|miso)\b/i, '🫙'],
  [/\b(?:egg\s*whites?|egg\s*yolks?|eggs?|egg)\b/i, '🥚'],
  [/\b(?:butter|ghee|margarine)\b/i, '🧈'],
  [/\b(?:parmesan|mozzarella|cheddar|feta|ricotta|gruyere|pecorino|cheese)\b/i, '🧀'],
  // Proteins
  [/\b(?:chicken|drumsticks?|thighs?|wings?|turkey|poultry)\b/i, '🍗'],
  [/\b(?:bacon|prosciutto|pancetta)\b/i, '🥓'],
  [/\b(?:beef|mince|steak|ribeye|sirloin|brisket|lamb|pork|ham|sausage|carnitas)\b/i, '🥩'],
  [/\b(?:shrimp|prawns?|lobster|crab|scallops?)\b/i, '🦐'],
  [/\b(?:salmon|tuna|cod|tilapia|fish|trout|mackerel|sardine|anchov)\b/i, '🐟'],
  [/\b(?:tofu|tempeh)\b/i, '🧊'],
  [/\b(?:chickpeas?|lentils?|black beans?|kidney beans?|beans?)\b/i, '🫘'],
  // Produce
  [/\b(?:garlic)\b/i, '🧄'],
  [/\b(?:onions?|shallots?)\b/i, '🧅'],
  [/\b(?:ginger)\b/i, '🫚'],
  [/\b(?:lemons?|lemon)\b/i, '🍋'],
  [/\b(?:limes?|lime)\b/i, '🍋‍🟩'],
  [/\b(?:oranges?|orange)\b/i, '🍊'],
  [/\b(?:avocados?|avocado)\b/i, '🥑'],
  [/\b(?:carrots?|carrot)\b/i, '🥕'],
  [/\b(?:broccoli|cauliflower)\b/i, '🥦'],
  [/\b(?:corn)\b/i, '🌽'],
  [/\b(?:potatoes?|potato)\b/i, '🥔'],
  [/\b(?:mushrooms?|mushroom)\b/i, '🍄'],
  [/\b(?:cucumbers?|cucumber|zucchini|courgettes?|courgette)\b/i, '🥒'],
  [/\b(?:eggplants?|aubergine)\b/i, '🍆'],
  [/\b(?:spinach|kale|arugula|lettuce|cabbage|bok choy|greens)\b/i, '🥬'],
  [/\b(?:cilantro|parsley|basil|mint|dill|rosemary|thyme|sage|oregano|herbs?|bay lea)\b/i, '🌿'],
  [/\b(?:apples?|apple)\b/i, '🍎'],
  [/\b(?:bananas?|banana)\b/i, '🍌'],
  [/\b(?:strawberr|raspberr|blueberr|blackberr|berr)\b/i, '🍓'],
  [/\b(?:peas?|edamame)\b/i, '🫛'],
  [/\b(?:olives?|olive|capers?)\b/i, '🫒'],
  // Grains & Bakery
  [/\b(?:pasta|spaghetti|rigatoni|penne|fettuccine|linguine|macaroni)\b/i, '🍝'],
  [/\b(?:noodles?|ramen|udon|soba|vermicelli)\b/i, '🍜'],
  [/\b(?:rice|jasmine|basmati|quinoa|couscous|farro|oats?)\b/i, '🍚'],
  [/\b(?:bread|sourdough|baguette|buns?|toast|breadcrumbs?|panko|croutons?)\b/i, '🍞'],
  [/\b(?:tortillas?|pita|naan|wraps?)\b/i, '🫓'],
  // Pantry extras
  [/\b(?:chocolate|cocoa)\b/i, '🍫'],
  [/\b(?:walnuts?|almonds?|pecans?|cashews?|peanuts?|pine nuts?|sesame seeds?|seeds?|nuts?)\b/i, '🥜'],
  [/\b(?:coffee|espresso)\b/i, '☕'],
  [/\b(?:tea|matcha)\b/i, '🍵'],
];

const AISLE_FALLBACK_EMOJI: Record<Aisle, string> = {
  Produce: '🥬',
  'Dairy & Eggs': '🥛',
  Protein: '🍖',
  'Bakery & Grains': '🥖',
  Pantry: '🫙',
  'Spices & Herbs': '🧂',
  Other: '🥄',
};

export function getIngredientEmoji(itemName: string, aisle?: Aisle): string {
  const matchEmoji = (text: string): string | null => {
    const lower = (text || '').toLowerCase();
    for (const [re, emoji] of INGREDIENT_EMOJI_RULES) {
      if (re.test(lower)) return emoji;
    }
    return null;
  };
  const withoutParens = (itemName || '').replace(/\([^)]*\)/g, '').trim();
  if (withoutParens && withoutParens !== itemName) {
    const headEmoji = matchEmoji(withoutParens);
    if (headEmoji) return headEmoji;
  }
  const direct = matchEmoji(itemName);
  if (direct) return direct;
  const resolvedAisle = aisle || classifyAisle(itemName);
  return AISLE_FALLBACK_EMOJI[resolvedAisle] || '🥄';
}

// --- Clean OCR edge noise & reject gibberish / spoken narration lines ---
export function cleanOcrLine(raw: string): string {
  return raw
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00AD]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\uFF1A/g, ':')
    .replace(/^[\s•·\-–—*◦▪▸►✓✔□☐)\]}\\|/_~`'^.,;:!+]+/, '')
    .replace(/[\s(\[{\\|/_~`'^]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const SHORT_FOOD_WORDS = new Set([
  'egg', 'ham', 'oil', 'pie', 'tea', 'jam', 'oat', 'nut', 'pea', 'cod', 'fig', 'rye',
  'gin', 'rum', 'ice', 'soy', 'yam', 'bun', 'dip', 'rub', 'ale', 'thy', 'bay', 'msg',
]);

const SHORT_ALLOWED_CAPS = new Set([
  'TSP', 'TBSP', 'MSG', 'BBQ', 'BLT', 'IPA', 'OZ', 'LB', 'LBS', 'ML', 'KG', 'CUP', 'CUPS', 'MIN', 'MAX',
]);

const COMMON_TWO_LETTER_WORDS = new Set([
  'in', 'on', 'at', 'to', 'of', 'by', 'or', 'no', 'so', 'go', 'up', 'an', 'as', 'is', 'it', 'be', 'do', 'my', 'we', 'us',
]);

export function isLikelyOcrGibberish(raw: string): boolean {
  const line = cleanOcrLine(raw);
  if (!line || line.length < 3) return true;

  // Reject UI/video overlay prefixes (e.g., "Title: Still Affect", "Font: Classic", "Audio: ...")
  if (/^(?:title|subtitle|font|style|filter|audio|sound|original audio|music|track|sticker|caption|watermark|pov|part\s+\d+|day\s+\d+)\s*:/i.test(line)) {
    return true;
  }

  // Strip numbered-list prefix like "3. Ler" so the bullet number doesn't disguise junk fragments
  const withoutListNum = cleanOcrLine(line.replace(/^\d+[.)]\s+/, ''));
  if (!withoutListNum || withoutListNum.length < 3) return true;

  // Must contain at least one alphabetic word of 3+ letters (avoids "fr . se mi", "N es Os.", "VE S", "fe")
  const alphaWords = withoutListNum.match(/[a-zA-Z]+/g) || [];
  if (!alphaWords.some((w) => w.length >= 3)) return true;

  // Reject lone 3-letter OCR fragments like "Ler", "3. Ler", "Rie", "Sre" unless it's a real short food word or has a real quantity digit
  const hasRealQtyDigit = /\d/.test(withoutListNum);
  if (!hasRealQtyDigit && alphaWords.length === 1 && alphaWords[0].length <= 3) {
    if (!SHORT_FOOD_WORDS.has(alphaWords[0].toLowerCase())) return true;
  }

  // Allow valid short singular whole-food phrases like "an egg", "a lime", "a pear"
  if (matchSingularWholeFood(withoutListNum)) return false;

  // Reject 2-word junk where one word is a stray 1-letter token (e.g. "Bate, j", "wer a", "Ye e")
  // or a random 2-letter OCR fragment (e.g. "ante eg", "al ae")
  if (!hasRealQtyDigit && alphaWords.length === 2) {
    const maxLen = Math.max(alphaWords[0].length, alphaWords[1].length);
    const minLen = Math.min(alphaWords[0].length, alphaWords[1].length);
    if (minLen === 1) return true;
    const shorter = alphaWords[0].length <= alphaWords[1].length ? alphaWords[0] : alphaWords[1];
    if (minLen === 2 && !COMMON_TWO_LETTER_WORDS.has(shorter.toLowerCase())) return true;
    if (maxLen <= 3 && minLen <= 2) return true;
    // Reject mixed lowercase + random short ALL-CAPS OCR noise like "soy NEF"
    const w0 = alphaWords[0];
    const w1 = alphaWords[1];
    const w0AllCaps = w0.length >= 2 && w0.length <= 4 && w0 === w0.toUpperCase() && !SHORT_ALLOWED_CAPS.has(w0);
    const w1AllCaps = w1.length >= 2 && w1.length <= 4 && w1 === w1.toUpperCase() && !SHORT_ALLOWED_CAPS.has(w1);
    const w0AllLower = w0 === w0.toLowerCase();
    const w1AllLower = w1 === w1.toLowerCase();
    if ((w0AllLower && w1AllCaps) || (w1AllLower && w0AllCaps)) return true;
  }

  // Too many 1-2 character broken word fragments (classic Tesseract background noise)
  if (alphaWords.length >= 3) {
    const shortWords = alphaWords.filter((w) => w.length <= 2).length;
    if (shortWords / alphaWords.length >= 0.55) return true;
  }

  // Excessive stray punctuation / symbol density
  const alnumCount = (withoutListNum.match(/[a-zA-Z0-9]/g) || []).length;
  const nonSpaceCount = withoutListNum.replace(/\s/g, '').length;
  if (nonSpaceCount > 0 && alnumCount / nonSpaceCount < 0.62) return true;

  // Weird single-letter bursts separated by spaces/dots (e.g. "a b c d", "N es Os. sy")
  if (/(?:\b[a-zA-Z]\s+){2,}[a-zA-Z]\b/.test(withoutListNum)) return true;

  // Repeated single punctuation noise like ". . ." or "_ _ _"
  if (/(?:[._-]\s*){3,}/.test(withoutListNum)) return true;

  // Suspiciously short single all-lowercase OCR word fragment with no food meaning (e.g. "eras")
  if (!hasRealQtyDigit && alphaWords.length === 1 && alphaWords[0].length <= 4 && alphaWords[0] === alphaWords[0].toLowerCase()) {
    if (!SHORT_FOOD_WORDS.has(alphaWords[0]) && classifyAisle(alphaWords[0]) === 'Other') return true;
  }

  return false;
}

export function isLikelySpokenDialogueLine(raw: string): boolean {
  const line = cleanOcrLine(raw);
  if (!line) return true;

  // Real measured ingredients starting with a number/fraction are never spoken narration
  if (/^(?:\d+|[¼½¾⅓⅔⅛])/.test(line)) return false;

  // Spoken narration / commentary sentences (e.g., "We add the meat", "I'm going to...")
  if (
    /^(?:we|i|i['’]m|i['’]ll|i['’]ve|i['’]d|you|you['’]re|you['’]ll|you['’]ve|he|she|they|we['’]re|we['’]ll|it['’]s|that['’]s|this is|here is|here['’]s|now we|then we|next we|so we|let['’]s|gonna|wanna|okay|ok|alright|look at|watch|boom|yummy|so good|trust me|literally|basically|honestly|everybody|everyone|guys)\b/i.test(
      line
    )
  ) {
    return true;
  }

  return false;
}

const COOKING_UNIT_PATTERN =
  '(?:tsp|tbsp|tbs|teaspoons?|tablespoons?|cups?|oz|ounces?|lb|lbs|pounds?|g|gr|grams?|kg|kilograms?|ml|milliliters?|l|liters?|cloves?|pinch(?:es)?|dash(?:es)?|cans?|jars?|bunch(?:es)?|slices?|sticks?|sprigs?|stalks?|heads?|pieces?|pcs?|bags?|packs?|packages?|inch(?:es)?|drops?|handfuls?)';

// Use (?<=\d) so compact quantities like "1kg", "500g", "2tbsp", "1/2cup" match cleanly (since \d and letters are both \w)
const COOKING_UNIT_REGEX = new RegExp(`(?:^|\\b|(?<=\\d))${COOKING_UNIT_PATTERN}\\.?(?=\\s|$|[,;.)])`, 'i');

const QTY_TOKEN_PATTERN = '(?:\\d+(?:\\s+\\d+\\/\\d+|\\s*[¼½¾⅓⅔⅛]|\\/\\d+|\\.\\d+)?(?:\\s*[-–—]\\s*\\d+(?:\\/\\d+|\\.\\d+)?)?|\\.\\d+|[¼½¾⅓⅔⅛])';

const TRAILING_OCR_NOISE = `[.,;:!?)}\\]"'|\\s]*`;

// Matches a trailing quantity + cooking unit even with stray OCR punctuation (e.g. "Olive oil - 2 tbsp", "LIGHT SOY SAUCE 3 TSP !", "Garlic (3 cloves)")
const TRAILING_QTY_UNIT_REGEX = new RegExp(
  `^(.+?)\\s*(?:[-–—:,]|\\(\\s*)?\\s*(${QTY_TOKEN_PATTERN})\\s*(${COOKING_UNIT_PATTERN})\\.?${TRAILING_OCR_NOISE}$`,
  'i'
);

// Matches a stray leading 1-2 digit list number / misread bullet when NOT followed by a cooking unit (e.g. "4 LIGHT SOY SAUCE 3 TSP", "4. LIGHT SOY SAUCE 3 TSP !")
const LEADING_LIST_NUM_BEFORE_TRAILING_QTY = new RegExp(
  `^\\d{1,2}\\s*[^a-zA-Z0-9\\s]*\\s*(.+?)\\s*(?:[-–—:,]|\\(\\s*)?\\s*(${QTY_TOKEN_PATTERN})\\s*(${COOKING_UNIT_PATTERN})\\.?${TRAILING_OCR_NOISE}$`,
  'i'
);

// Safety-net regex: finds a trailing "<qty> <unit>" inside a parsed description even if OCR appended extra text/noise
const EMBEDDED_TRAILING_QTY_UNIT_REGEX = new RegExp(
  `^(.+?)\\s*(?:[-–—:,]|\\(\\s*)?\\s*(${QTY_TOKEN_PATTERN})\\s*(${COOKING_UNIT_PATTERN})\\.?(?:\\s*\\([^)]{0,20}\\))?${TRAILING_OCR_NOISE}$`,
  'i'
);

const WHOLE_FOOD_SINGULAR_NOUN =
  '(?:eggs?|avocados?|onions?|shallots?|lemons?|limes?|oranges?|potatoes?|sweet potato(?:es)?|carrots?|tomatoes?|cucumbers?|zucchinis?|bell peppers?|jalapenos?|apples?|bananas?|pears?|peaches?|mangos?|mangoes?|eggplants?|cabbages?|cauliflowers?|chicken breasts?|chicken thighs?|salmon fillets?|tofu blocks?)';

const FILLER_WHOLE_FOOD_ADJS = new Set([
  'lonely', 'lone', 'single', 'solo', 'sad', 'solitary', 'spare', 'extra',
  'one', 'plain', 'regular', 'random', 'whole', 'fresh', 'little', 'wee', 'good', 'nice',
]);

const SIZE_WHOLE_FOOD_ADJS = new Set(['small', 'medium', 'large', 'jumbo', 'big', 'tiny', 'mini']);

const SINGULAR_WHOLE_FOOD_RE = new RegExp(
  `^(?:a|an|1)\\s+(?:([a-zA-Z]+)\\s+)?(${WHOLE_FOOD_SINGULAR_NOUN})${TRAILING_OCR_NOISE}$`,
  'i'
);

function singularizeWholeFood(noun: string): string {
  const lower = noun.toLowerCase().trim();
  if (lower.endsWith('oes')) return lower.slice(0, -2);
  if (lower.endsWith('s') && !lower.endsWith('ss')) return lower.slice(0, -1);
  return lower;
}

function matchSingularWholeFood(raw: string): Ingredient | null {
  const cleaned = cleanOcrLine(raw.replace(/^[\s•·\-–—*◦▪▸►✓✔□☐]+\s*/, ''));
  const m = cleaned.match(SINGULAR_WHOLE_FOOD_RE);
  if (!m) return null;
  const adj = (m[1] || '').toLowerCase();
  if (adj && !FILLER_WHOLE_FOOD_ADJS.has(adj) && !SIZE_WHOLE_FOOD_ADJS.has(adj)) {
    return null;
  }
  const baseNoun = singularizeWholeFood(m[2]);
  const item = adj && SIZE_WHOLE_FOOD_ADJS.has(adj) ? `${adj} ${baseNoun}` : baseNoun;
  return {
    id: makeId('ing'),
    amount: 1,
    unit: 'each',
    item,
    prepNote: '',
    aisle: classifyAisle(item),
  };
}

function parseQtyToken(token: string): number | null {
  const s = token.trim().replace(/\s*[-–—].*$/, '');
  const mixed = s.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const mixedUni = s.match(/^(\d+)\s*([¼½¾⅓⅔⅛])$/);
  if (mixedUni) return Number(mixedUni[1]) + (UNICODE_FRACTIONS[mixedUni[2]] || 0);
  if (UNICODE_FRACTIONS[s]) return UNICODE_FRACTIONS[s];
  const frac = s.match(/^(\d+)\/(\d+)$/);
  if (frac && Number(frac[2]) > 0) return Number(frac[1]) / Number(frac[2]);
  const num = Number(s);
  return Number.isFinite(num) ? num : null;
}

function stripLeadingListNumIfTrailingQty(raw: string): string {
  const m = raw.match(LEADING_LIST_NUM_BEFORE_TRAILING_QTY);
  if (!m) return raw;
  const candidateItem = m[1].trim();
  // Do NOT strip if the first word of candidateItem is itself a cooking unit (e.g. "2 tbsp oil, 1 tsp salt")
  if (new RegExp(`^${COOKING_UNIT_PATTERN}\\.?\\b`, 'i').test(candidateItem)) return raw;
  // Require the item name to have at least one real alphabetic word of 2+ letters
  if (!/[a-zA-Z]{2,}/.test(candidateItem)) return raw;
  return `${candidateItem} ${m[2]} ${m[3]}`;
}

function looksLikeMeasuredIngredient(raw: string): boolean {
  const line = cleanOcrLine(raw);
  if (!line || isNonIngredientMetaLine(line)) return false;

  // Catch casual singular whole foods like "a lonely egg", "an egg", "a whole onion"
  if (matchSingularWholeFood(line)) return true;

  if (isLikelyOcrGibberish(line)) return false;

  // Normalize OCR-spaced fractions like "1 / 2 cup" -> "1/2 cup" for matching
  const norm = stripLeadingListNumIfTrailingQty(line.replace(/(\d+)\s*\/\s*(\d+)/g, '$1/$2'));

  // Avoid numbered instructions like "1. Heat the oil in a large pan for 3 minutes"
  if (/^\d+[.)]\s+[A-Z][a-z]+\s+\S+\s+\S+\s+\S+/.test(norm) && norm.length > 38) return false;

  // Case 1: Leading quantity with optional space before a cooking unit (e.g. "300g chicken", "2tbsp olive oil", "1/2cup milk", "2 tbsp oil")
  const hasLeadingQtyCompactOrSpaced =
    /^(?:\d+(?:\s+\d+\/\d+|\s*[¼½¾⅓⅔⅛]|\/\d+|\.\d+|\s*[-–]\s*\d+)?|\.\d+|[¼½¾⅓⅔⅛])\s*[a-zA-Z]/.test(norm);
  if (hasLeadingQtyCompactOrSpaced && COOKING_UNIT_REGEX.test(norm)) {
    return true;
  }

  // Case 2: Leading quantity with space for short counted items (e.g. "2 eggs", "1 whole cauliflower, florets, roasted...", "1 heap of kale, salted and pan fried")
  const isNumberedListStep = /^\d+[.)]\s+[A-Z]/.test(norm);
  const hasLeadingQtySpaced =
    /^(?:\d+(?:\s+\d+\/\d+|\s*[¼½¾⅓⅔⅛]|\/\d+|\.\d+|\s*[-–]\s*\d+)?|[¼½¾⅓⅔⅛])\s+[a-zA-Z]/.test(norm);
  if (hasLeadingQtySpaced && !isNumberedListStep) {
    const head = norm.split(/[,(]/)[0].trim();
    if (head.split(/\s+/).length <= 5 && !/[.!?]$/.test(head)) {
      return true;
    }
  }

  // Case 3: Trailing quantity + cooking unit (common on Reel overlays: "Olive oil - 2 tbsp", "Chicken: 1 lb", "Garlic (3 cloves)", "LIGHT SOY SAUCE 3 TSP !")
  if (
    norm.split(/\s+/).length <= 9 &&
    TRAILING_QTY_UNIT_REGEX.test(norm)
  ) {
    return true;
  }

  return false;
}

// --- Clean Single Ingredient Line with parse-ingredient ---
export function parseSingleIngredientLine(rawLine: string): Ingredient | null {
  const cleaned = cleanOcrLine(
    rawLine
      .replace(/^[\s•·\-–—*◦▪▸►✓✔□☐]+\s*/, '')
      .replace(/^\d+[.)]\s+(?=[a-zA-Z])/, '')
  );
  if (!cleaned || cleaned.length < 2) return null;
  if (isNonIngredientMetaLine(cleaned)) return null;
  // Reject standalone or quoted/markdown section labels ending in ":" (e.g. "RECIPE:", "‘RECIPE:’", "**RECIPE:**", "SAUCE:")
  const strippedLabel = cleaned.replace(/^["'“”‘’*_\s]+|["'“”‘’*_\s]+$/g, '');
  if (/^[a-zA-Z][a-zA-Z\s'-]{1,28}:\s*$/.test(strippedLabel)) return null;
  if (/^(?:(?:full|the)\s+)?recipes?\s*(?::|$)/i.test(strippedLabel)) return null;
  const singularWhole = matchSingularWholeFood(cleaned);
  if (singularWhole) return singularWhole;
  if (isLikelyOcrGibberish(cleaned)) return null;
  if (isLikelySpokenDialogueLine(cleaned)) return null;

  try {
    // Normalize OCR-spaced fractions and strip stray leading list numbers when a trailing qty+unit exists
    // (e.g. "4 LIGHT SOY SAUCE 3 TSP !" -> "LIGHT SOY SAUCE 3 TSP")
    const normFrac = stripLeadingListNumIfTrailingQty(cleaned.replace(/(\d+)\s*\/\s*(\d+)/g, '$1/$2'));
    // Reorder trailing parenthesized quantities (e.g. "Garlic (3 cloves)" -> "3 cloves Garlic")
    const parenQtyMatch = normFrac.match(
      new RegExp(`^([^(]+?)\\s*\\(\\s*(${QTY_TOKEN_PATTERN}\\s*${COOKING_UNIT_PATTERN}\\.?)\\s*\\)${TRAILING_OCR_NOISE}$`, 'i')
    );
    const forParse = parenQtyMatch ? `${parenQtyMatch[2]} ${parenQtyMatch[1].trim()}` : normFrac;
    const trailingMatch = normFrac.match(TRAILING_QTY_UNIT_REGEX);
    const results = parseIngredient(forParse);
    if (results.length > 0) {
      const first = results[0];
      let description = cleanOcrLine(first.description || cleaned);
      let prepNote = '';
      // Split prepNote only at a top-level comma (outside parentheses like "(Greek yoghurt, lemon juice, ...)")
      let parenDepth = 0;
      let commaIdx = -1;
      for (let i = 0; i < description.length; i += 1) {
        const ch = description[i];
        if (ch === '(') parenDepth += 1;
        else if (ch === ')' && parenDepth > 0) parenDepth -= 1;
        else if (ch === ',' && parenDepth === 0 && i > 1) {
          commaIdx = i;
          break;
        }
      }
      if (commaIdx > 1) {
        prepNote = description.slice(commaIdx + 1).trim();
        description = description.slice(0, commaIdx).trim();
      }
      if (!description || isLikelyOcrGibberish(description)) return null;
      let amount =
        typeof first.quantity === 'number' && Number.isFinite(first.quantity)
          ? first.quantity
          : null;
      let unit = (first.unitOfMeasureID || first.unitOfMeasure || '').trim();

      // Safety net: if description still contains a trailing "<qty> <unit>" (e.g. "LIGHT SOY SAUCE 3 TSP !"),
      // pull it out as amount/unit instead of leaving it inside the ingredient name with a bogus leading number.
      const descTrailing = description.match(EMBEDDED_TRAILING_QTY_UNIT_REGEX);
      if (descTrailing && (!unit || amount === null)) {
        const parsedQty = parseQtyToken(descTrailing[2]);
        const cleanItem = cleanOcrLine(descTrailing[1].replace(/[-–—:,(\s]+$/, ''));
        if (parsedQty !== null && cleanItem.length >= 2 && !new RegExp(`^${COOKING_UNIT_PATTERN}\\.?\\b`, 'i').test(cleanItem)) {
          amount = parsedQty;
          unit = descTrailing[3];
          description = cleanItem;
        }
      } else if (!unit && trailingMatch && !/^(?:\d+|[¼½¾⅓⅔⅛])/.test(forParse)) {
        // Fill missing unit when parse-ingredient dropped a trailing unit like "STALKS" in "SCALLIONS 2 STALKS"
        unit = trailingMatch[3];
        if (amount === null) {
          amount = parseQtyToken(trailingMatch[2]);
        }
      }

      // Normalize eggs without an explicit unit to "each"
      if (!unit && amount !== null && /^(?:small|medium|large|jumbo|big)?\s*eggs?$/i.test(description)) {
        unit = 'each';
      }

      // Classify aisle by main ingredient first so parenthetical seasonings ("salt, pepper") don't override a dressing or protein
      const itemOnlyAisle = classifyAisle(description);
      const resolvedAisle = itemOnlyAisle !== 'Other' ? itemOnlyAisle : classifyAisle(`${description} ${prepNote}`);

      return {
        id: makeId('ing'),
        amount,
        unit: normalizeUnitDisplay(unit),
        item: description,
        prepNote,
        aisle: resolvedAisle,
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
  const u = unit.toLowerCase().trim().replace(/\.$/, '');
  const map: Record<string, string> = {
    teaspoon: 'tsp',
    teaspoons: 'tsp',
    tablespoon: 'tbsp',
    tablespoons: 'tbsp',
    tbs: 'tbsp',
    ounce: 'oz',
    ounces: 'oz',
    pound: 'lb',
    pounds: 'lb',
    gram: 'g',
    grams: 'g',
    gr: 'g',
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
    stalk: 'stalk',
    stalks: 'stalks',
    inch: 'inch',
    inches: 'inches',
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
  const hasNonWeightCookingUnit = /\b(?:tsp|tbsp|tbs|teaspoons?|tablespoons?|cups?|oz|ounces?|lb|lbs|pounds?|cloves?|pinch(?:es)?|dash(?:es)?|cans?|jars?|bunch(?:es)?|slices?|sticks?|sprigs?|stalks?)\.?(?=\s|$|[,;.)])/i.test(line);
  if (
    !hasNonWeightCookingUnit &&
    /^(?:total\s+fat|saturated\s+fat|trans\s+fat|cholesterol|sodium|total\s+carbohydrates?|carbohydrates?|carbs?|dietary\s+fiber|fiber|fibre|sugars?|protein|potassium|calcium|iron|vitamin\s+[a-z0-9]+)\b\s*:?\s*\d/i.test(line)
  ) {
    return true;
  }

  // Common recipe blog chrome / ratings
  if (/^\d+(?:\.\d+)?\s*(?:\/\s*5|stars?|from\s+\d+\s+votes?)\b/i.test(lower)) return true;
  if (/^(?:print(?:\s+recipe)?|save(?:\s+recipe)?|jump to recipe|pin(?:\s+recipe)?|share|rate this recipe|scale|us customary|metric|1x|2x|3x)$/i.test(lower)) {
    return true;
  }
  const normalizedLabel = line
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00AD]/g, '')
    .replace(/\uFF1A/g, ':')
    .replace(/^["'“”‘’*_\s]+|["'“”‘’*_\s]+$/g, '');
  if (/^(?:(?:full|the)\s+)?recipes?\s*(?::|$)/i.test(normalizedLabel)) return true;

  return false;
}

const COOKING_STEP_START_RE =
  /^(?:step\s*\d+\b|\d+[.)]\s+|(?:preheat|heat|add|mix|stir|whisk|combine|pour|bake|boil|simmer|cook|sear|fry|saut[eé]|roast|grill|broil|blend|chop|dice|mince|slice|grate|shred|season|toss|spread|cover|drain|melt|coat|marinate|fold|transfer|place|arrange|drizzle|sprinkle|bring|reduce|flip|knead|roll|peel|mash|crush|beat|serve|garnish|plate|top|remove|let|finish|warm|cool|rest|set|brush|score|squeeze|scatter|stuff|wrap|layer|divide|spoon|ladle|baste|deglaze|strain|rinse|pat|dry|trim|cut|halve|quarter|pound|flatten|shape|form|brown|toast|char|blanch|steam|poach|braise|whip|cream|press|chill|freeze|refrigerate|soak|dissolve|check|taste|adjust|turn|lower|raise|increase|keep|continue|repeat|scoop|dip|dredge|shake|use|prepare|prep|make|start|begin|finally|lastly|next|then|now|meanwhile|while|when|once|after|before|in\s+(?:a|an|the)\s+(?:large|medium|small|hot|cold|separate|mixing|shallow|heavy|non[- ]?stick|cast[- ]?iron)?\s*(?:bowl|pan|pot|skillet|dish|tray|sheet|saucepan|oven|blender|food\s+processor|air\s+fryer|jar|cup|plate|wok)|on\s+(?:a|the)\s+(?:sheet|pan|baking|tray|stove|grill|board)|over\s+(?:low|medium|high)|using\s+(?:a|an|your|the))\b)/i;

const COOKING_STEP_ACTION_CUE_RE =
  /(?:\b(?:preheat|heat|add|mix|stir|whisk|combine|pour|bake|boil|simmer|cook|sear|fry|saut[eé]|roast|grill|broil|blend|chop|dice|mince|slice|grate|shred|season|toss|spread|cover|drain|melt|coat|marinate|fold|transfer|place|arrange|drizzle|sprinkle|bring\s+to|reduce|flip|knead|roll|peel|mash|crush|beat|serve|garnish|squeeze|scatter|score|brush|brown|toast|pat\s+dry)\b|\d{2,3}\s*°\s*[fc]\b|\b\d+\s*(?:-|–|to)?\s*\d*\s*(?:secs?|seconds?|mins?|minutes?|hrs?|hours?)\b|\buntil\s+(?:golden|crispy|crisp|tender|brown|soft|thick|bubbling|cooked|melted|fragrant|smooth|combined|sticky|translucent|charred|done|set)\b)/i;

const DESCRIPTIVE_BLURB_CUE_RE =
  /\b(?:juicy|crispy|creamy|fluffy|tender|homemade|bright|bold|savory|savoury|tangy|zesty|rich|hearty|delicious|flavorful|flavourful|fragrant|smoky|spicy|sweet|sticky|golden|velvety|silky|crunchy|vibrant|all\s+wrapped|all\s+tossed|all\s+served|all\s+layered|wrapped\s+in|tucked\s+in|served\s+(?:over|with|on|in)|topped\s+with|layered\s+with|drizzled\s+with|finished\s+with|packed\s+with|loaded\s+with|paired\s+with|nestled\s+in)\b/i;

function isLikelyRecipeDescription(raw: string): boolean {
  const s = (raw || '').trim();
  if (s.length < 24 || s.length > 360) return false;
  if (/^(?:step\s*\d+[:.)\-]?|\d+[.)])\s+/i.test(s)) return false;
  if (COOKING_STEP_START_RE.test(s)) return false;
  if (/\d{2,3}\s*°\s*[fc]\b/i.test(s)) return false;
  if (/\b(?:for\s+)?\d+\s*(?:-|–|to)?\s*\d*\s*(?:secs?|seconds?|mins?|minutes?|hrs?|hours?)\b/i.test(s)) return false;
  if (/\buntil\s+(?:golden|crispy|crisp|tender|brown|soft|thick|bubbling|cooked|melted|fragrant|smooth|combined|sticky|translucent|charred|done|set)\b/i.test(s)) return false;
  // Reject lines with a clear imperative verb after a clause separator (e.g. "For the sauce, mix garlic and soy.")
  if (/[,;:]\s*(?:add|mix|stir|whisk|combine|pour|bake|boil|simmer|cook|sear|fry|saut[eé]|roast|grill|broil|blend|chop|dice|mince|slice|grate|shred|season|toss|spread|cover|drain|melt|coat|marinate|fold|transfer|place|arrange|drizzle|sprinkle|squeeze|scatter|score|brush|serve|garnish|roll|top|plate)\b/i.test(s)) {
    return false;
  }
  if (DESCRIPTIVE_BLURB_CUE_RE.test(s)) return true;
  // No cooking action cues at all
  return !COOKING_STEP_ACTION_CUE_RE.test(s);
}

const CAPTION_ING_HEADER_RE =
  /^(?:ingredients?|what you(?:'ll| will)? need|you(?:'ll| will) need|for the (?:[a-z][a-z\s-]{1,28})|to serve)\s*:?\s*$/i;
const CAPTION_STEP_HEADER_RE =
  /^(?:instructions?|directions?|method|steps?|how (?:to|i) make(?:\s+(?:it|this|these|them))?|the method|here(?:'s| is) how (?:to|i) make(?:\s+(?:it|this))?|preparation|to make|to assemble)\s*:?\s*$/i;

const FALLBACK_TITLE_SMALL_WORDS = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);
const FALLBACK_TITLE_GENERIC_DISHES = new Set([
  'it', 'this', 'that', 'one', 'them', 'some', 'something', 'dinner', 'lunch', 'breakfast',
  'snack', 'meal', 'food', 'dish', 'recipe', 'easy recipe', 'quick dinner', 'delicious recipe',
  'video', 'reel', 'thing', 'stuff', 'here', 'now', 'home', 'scratch', 'way',
]);
const GENERIC_HASHTAGS = new Set([
  'recipe', 'recipes', 'easyrecipe', 'easyrecipes', 'quickrecipe', 'quickrecipes',
  'food', 'foodie', 'foodtok', 'instafood', 'cooking', 'cook', 'baking', 'bake',
  'dinner', 'lunch', 'breakfast', 'snack', 'snacks', 'meal', 'meals', 'mealprep',
  'healthy', 'healthyfood', 'healthyrecipes', 'highprotein', 'lowcarb', 'keto',
  'vegan', 'vegetarian', 'glutenfree', 'homemade', 'viral', 'viralrecipe', 'fyp',
  'foryou', 'foryoupage', 'explore', 'reels', 'reel', 'instagram', 'shorts',
  'yummy', 'yum', 'delicious', 'tasty', 'recipeoftheday', 'weeknightdinner', 'comfortfood',
]);

function toTitleCasePhrase(phrase: string): string {
  return phrase
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((word, idx) => {
      if (idx > 0 && FALLBACK_TITLE_SMALL_WORDS.has(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

function inferFallbackTitle(sources: {
  captionText?: string;
  description?: string;
  ocrText?: string;
  transcriptText?: string;
}): string {
  const candidatesText = [sources.description, sources.captionText, sources.transcriptText, sources.ocrText]
    .filter(Boolean)
    .join('\n');
  if (!candidatesText.trim()) return '';

  const introPatterns: RegExp[] = [
    /\b(?:get|grab|try|make)\s+(?:my|the|this)\s+([a-zA-Z][a-zA-Z\s'-]{2,42}?)\s+recipe\b/i,
    /\b(?:is|are|was)\s+(?:making|cooking|baking|whipping\s+up|sharing)\s+(?:an?|some|this|my|her|his|their|the|our)?\s*([a-zA-Z][a-zA-Z\s'-]{2,42}?)(?=\s+(?:recipe|with|in|for|that|and|because|using|ready|at\s+home|from\s+scratch)\b|[.,!?;:\n]|$)/i,
    /\b(?:let['’]?s\s+make|we(?:'re|\s+are)\s+making|i(?:'m|\s+am)\s+making|today\s+(?:we(?:'re|\s+are)|i(?:'m|\s+am))\s+making|how\s+to\s+make|here(?:'s|\s+is)\s+(?:how\s+(?:to|i)\s+make|my|the|a|this))\s+(?:an?|some|this|my|the|our)?\s*([a-zA-Z][a-zA-Z\s'-]{2,42}?)(?=\s+(?:recipe|with|in|for|that|because|using|ready|at\s+home|from\s+scratch)\b|[.,!?;:\n]|$)/i,
    /\bthis\s+([a-zA-Z][a-zA-Z\s'-]{2,36}?)\s+(?:is\s+(?:so|the|my|super|crazy|insanely|literally|seriously|absolutely)|tastes?\s+(?:so|just|like))\b/i,
  ];

  for (const re of introPatterns) {
    const match = candidatesText.match(re);
    if (!match || !match[1]) continue;
    const rawPhrase = match[1].replace(/^(?:a|an|the|my|this|some|our|favorite|favourite|easy|best|viral|quick|homemade)\s+/i, '').trim();
    const cleaned = cleanRecipeTitle(rawPhrase);
    const words = cleaned.split(/\s+/).filter(Boolean);
    if (
      cleaned &&
      words.length >= 1 &&
      words.length <= 6 &&
      !FALLBACK_TITLE_GENERIC_DISHES.has(cleaned.toLowerCase()) &&
      !looksLikeMeasuredIngredient(cleaned) &&
      !isNonIngredientMetaLine(cleaned) &&
      !isLikelyOcrGibberish(cleaned)
    ) {
      return toTitleCasePhrase(cleaned);
    }
  }

  // Fallback B: Match a recipe hashtag (e.g. #pickledip) to exact spaced words present in caption/OCR/transcript
  const captionHashtags = Array.from((sources.captionText || '').matchAll(/#([a-zA-Z]{5,32})/g))
    .map((m) => m[1].toLowerCase())
    .filter((tag) => !GENERIC_HASHTAGS.has(tag));

  if (captionHashtags.length > 0) {
    const searchLines = candidatesText.split(/\n+/);
    for (const tag of captionHashtags) {
      for (const line of searchLines) {
        if (line.trim().startsWith('#')) continue;
        const words = line
          .replace(/#[a-zA-Z0-9_]+/g, ' ')
          .match(/[a-zA-Z]+/g) || [];
        for (let i = 0; i < words.length; i += 1) {
          let joined = '';
          for (let j = i; j < Math.min(i + 4, words.length); j += 1) {
            joined += words[j].toLowerCase();
            if (joined === tag && j > i) {
              const phrase = words.slice(i, j + 1).join(' ');
              const cleaned = cleanRecipeTitle(phrase);
              if (
                cleaned &&
                !FALLBACK_TITLE_GENERIC_DISHES.has(cleaned.toLowerCase()) &&
                !looksLikeMeasuredIngredient(cleaned) &&
                !isNonIngredientMetaLine(cleaned)
              ) {
                return toTitleCasePhrase(cleaned);
              }
            }
            if (joined.length >= tag.length) break;
          }
        }
      }
    }
  }

  return '';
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
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00AD]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\uFF1A/g, ':')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    // Strip hashtags-only lines at the end of Instagram captions
    .filter((l) => !(l.startsWith('#') && l.split(/\s+/).every((t) => t.startsWith('#'))));

  const rawMetaTitle = cleanRecipeTitle(meta?.title || '');
  let detectedTitle =
    rawMetaTitle &&
    !isLikelyOcrGibberish(rawMetaTitle) &&
    !isNonIngredientMetaLine(rawMetaTitle) &&
    !looksLikeMeasuredIngredient(rawMetaTitle)
      ? rawMetaTitle
      : '';
  let detectedDescription = '';
  let detectedServings = meta?.baseServings || 4;
  let detectedPrep = meta?.prepMinutes;
  let detectedCook = meta?.cookMinutes;
  let detectedCreator = meta?.creatorHandle?.trim() || '';
  let detectedCourse = '';

  const ingHeaderRegex = CAPTION_ING_HEADER_RE;
  const stepHeaderRegex = CAPTION_STEP_HEADER_RE;
  const noteHeaderRegex = /^(?:notes?|tips?|chef'?s note|serve with|storage)\s*:?\s*$/i;
  const ignoreSectionHeaderRegex = /^(?:equipment|tools|utensils|nutrition(?:\s+(?:facts?|info(?:rmation)?))?|keywords?|course|cuisine|author|video|did you make this\??)\s*:?\s*$/i;
  const ignorePromoRegex = /^(?:save this|follow (?:me|for)|comment ["']?recipe|link in bio|drop a |like &|share this|tag a friend|tried this recipe\??|mention @|(?:get|grab|find|check out) (?:the |this |my )?(?:full )?recipe\b)/i;

  const ingLines: string[] = [];
  const stepLines: string[] = [];
  const noteLines: string[] = [];
  let mode: 'intro' | 'ingredients' | 'steps' | 'notes' | 'ignore' = 'intro';
  let pendingMeta: 'prep' | 'cook' | 'total' | 'servings' | null = null;
  let pendingNumber: number | null = null;

  for (const line of lines) {
    if (ignorePromoRegex.test(line)) continue;
    // Skip standalone URL lines (e.g. "https://thefeedfeed.com/...") so they never become steps or ingredients
    if (/^(?:https?:\/\/|www\.)\S+$/i.test(line)) continue;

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
    const recipeHeaderMatch = line.match(/^["'“”‘’*_\s]*(?:(?:full|the)\s+)?recipes?\s*:\s*(.*)$/i);
    if (recipeHeaderMatch) {
      const rest = recipeHeaderMatch[1].replace(/["'“”‘’*_]+$/, '').trim();
      if (rest) {
        mode = 'steps';
        stepLines.push(rest);
      } else if (mode === 'ingredients' && ingLines.length > 0) {
        mode = 'steps';
      }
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
      if (isLikelyOcrGibberish(line) || isLikelySpokenDialogueLine(line)) continue;
      // Auto-switch if user forgot a header and starts writing numbered sentences
      if (/^\d+[.)]\s+[A-Z]/.test(line) && line.length > 35) {
        mode = 'steps';
        stepLines.push(line);
      } else {
        ingLines.push(line);
      }
    } else if (mode === 'steps') {
      if (/^(?:print(?:\s+recipe)?|save(?:\s+recipe)?|pin|share)$/i.test(line)) continue;
      if (isLikelyOcrGibberish(line)) continue;
      stepLines.push(line);
    } else if (mode === 'notes') {
      if (!isLikelyOcrGibberish(line)) noteLines.push(line);
    } else {
      // Skip non-ingredient durations/metadata and OCR noise before using intro heuristics
      if (isNonIngredientMetaLine(line) || isLikelyOcrGibberish(line)) continue;

      // Intro heuristic: first short clean line is title; lines starting with quantities are ingredients!
      const cleanedIntro = cleanOcrLine(line);
      const startsWithQty = /^[\s•·\-*]*(\d+|[¼½¾⅓⅔⅛])/.test(cleanedIntro);
      const isBullet = /^[•·\-*◦▪]\s*/.test(line);
      if (!detectedTitle && cleanedIntro.length >= 3 && cleanedIntro.length <= 120 && !startsWithQty && !isBullet && !isLikelySpokenDialogueLine(cleanedIntro)) {
        const candidateTitle = cleanRecipeTitle(cleanedIntro);
        if (
          candidateTitle &&
          !isLikelyOcrGibberish(candidateTitle) &&
          !isNonIngredientMetaLine(candidateTitle) &&
          !looksLikeMeasuredIngredient(candidateTitle)
        ) {
          detectedTitle = candidateTitle;
        }
      } else if (startsWithQty || isBullet) {
        const isPromoBullet = /\b(?:link in bio|follow (?:me|for)|comment\b|profile page|store bought|better than|recipe below|in the video|save this|tag a friend|dm me|full recipe)\b/i.test(cleanedIntro);
        if (/^\d+[.)]\s+[A-Z]/.test(cleanedIntro) && !looksLikeMeasuredIngredient(cleanedIntro)) {
          mode = 'steps';
          stepLines.push(cleanedIntro);
        } else if (
          !isPromoBullet &&
          !isLikelySpokenDialogueLine(cleanedIntro) &&
          (looksLikeMeasuredIngredient(cleanedIntro) ||
            (isBullet && classifyAisle(cleanedIntro) !== 'Other' && cleanedIntro.split(/\s+/).length <= 7))
        ) {
          ingLines.push(cleanedIntro);
        }
      } else if (
        !detectedDescription &&
        !isLikelySpokenDialogueLine(cleanedIntro) &&
        !/\b(?:link in bio|follow (?:me|for)|comment\b|profile page|recipe below|in the video|save this|tag a|dm me|full recipe)\b/i.test(cleanedIntro) &&
        isLikelyRecipeDescription(cleanedIntro)
      ) {
        detectedDescription = cleanedIntro;
      } else if (
        cleanedIntro.length > 45 &&
        /[.]/.test(cleanedIntro) &&
        !isLikelyRecipeDescription(cleanedIntro) &&
        COOKING_STEP_ACTION_CUE_RE.test(cleanedIntro) &&
        !/\b(?:link in bio|follow (?:me|for)|comment\b|profile page|recipe below|in the video|save this|tag a|dm me|full recipe|best .* ever|my favorite|try this)\b/i.test(cleanedIntro)
      ) {
        stepLines.push(cleanedIntro);
      }
    }
  }

  // Extract inline cooking instructions tucked inside ingredient lines
  // (e.g. "1kg lean beef mince, seasoned with salt, pepper & cumin, pan fried til browned")
  const INLINE_COOKING_ACTION_RE =
    /\b(?:pan[\s-]?fried|air[\s-]?fried|deep[\s-]?fried|stir[\s-]?fried|roasted|baked|grilled|steamed|boiled|simmered|saut[eé]ed|seared|fried|charred|braised|poached|blanched|toasted|browned|caramelis(?:ed|ing)|carameliz(?:ed|ing)|marinated|seasoned|salted\s+and|cooked\s+(?:in|with|until|til)|tossed\s+(?:in|with))\b/i;

  const extractedComponentSteps: string[] = [];
  const ingredients = ingLines
    .filter((line) => !isNonIngredientMetaLine(line) && !isLikelyOcrGibberish(line) && !isLikelySpokenDialogueLine(line))
    .map(parseSingleIngredientLine)
    .filter((i): i is Ingredient => Boolean(i))
    .map((ing) => {
      if (!ing.prepNote || !INLINE_COOKING_ACTION_RE.test(ing.prepNote)) return ing;
      // Split prepNote clauses at top-level commas (outside parentheses)
      const clauses: string[] = [];
      let depth = 0;
      let segStart = 0;
      for (let i = 0; i < ing.prepNote.length; i += 1) {
        const ch = ing.prepNote[i];
        if (ch === '(') depth += 1;
        else if (ch === ')' && depth > 0) depth -= 1;
        else if (ch === ',' && depth === 0) {
          clauses.push(ing.prepNote.slice(segStart, i).trim());
          segStart = i + 1;
        }
      }
      clauses.push(ing.prepNote.slice(segStart).trim());

      const firstCookIdx = clauses.findIndex((c) => INLINE_COOKING_ACTION_RE.test(c));
      if (firstCookIdx === -1) return ing;
      const purePrep = clauses.slice(0, firstCookIdx).filter(Boolean).join(', ');
      const cookingDetail = clauses.slice(firstCookIdx).filter(Boolean).join(', ');
      if (cookingDetail.length >= 6) {
        const label = ing.item.charAt(0).toUpperCase() + ing.item.slice(1);
        const stepSentence = `${label}: ${cookingDetail}`.replace(/\.+$/, '') + '.';
        extractedComponentSteps.push(stepSentence);
      }
      return { ...ing, prepNote: purePrep };
    });

  const STEP_ABBREV_RE = /\b(?:tsp|tbsp|tbs|oz|lb|lbs|min|mins|hr|hrs|sec|secs|approx|deg|no|vs|etc|e\.g|i\.e)$/i;

  const capitalizeFirst = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

  const splitStepParagraph = (rawLine: string): string[] => {
    const cleaned = rawLine
      .replace(/^(?:step\s*\d+[:.)\-]?\s*|\d+[.)]\s*|[•·\-*]\s*)/i, '')
      .trim();
    if (!cleaned) return [];

    // Pass 1: Inline numbered markers on a single line (e.g. "1. Mix sauce. 2. Sear chicken. 3. Serve.")
    const inlineParts = cleaned
      .split(/\s+(?=(?:step\s+\d+[:.)\-]|\d+[.)]\s+[A-Z]))/i)
      .map((p) => p.replace(/^(?:step\s*\d+[:.)\-]?\s*|\d+[.)]\s*)/i, '').trim())
      .filter((p) => p.length > 2);
    const baseChunks = inlineParts.length >= 2 ? inlineParts : [cleaned];

    // Pass 2: Split multi-sentence paragraphs while respecting cooking abbreviations and decimals
    const sentenceChunks: string[] = [];
    for (const chunk of baseChunks) {
      const parts: string[] = [];
      let start = 0;
      for (let i = 0; i < chunk.length; i += 1) {
        const ch = chunk[i];
        if (ch !== '.' && ch !== '!' && ch !== '?') continue;
        // Skip decimals like 1.5 and ellipses
        if (ch === '.' && (/\d/.test(chunk[i - 1] || '') && /\d/.test(chunk[i + 1] || ''))) continue;
        if (chunk[i + 1] === '.' || chunk[i - 1] === '.') continue;
        // Must be followed by whitespace + capital letter/digit/quote
        const after = chunk.slice(i + 1);
        const wsMatch = after.match(/^(\s+)([A-Z0-9"'(])/);
        if (!wsMatch) continue;
        // Skip common abbreviations like "tsp.", "tbsp.", "oz." (and time abbrevs unless followed by a capitalized cooking verb)
        const before = chunk.slice(start, i).trim();
        if (ch === '.' && STEP_ABBREV_RE.test(before)) {
          const isTimeAbbrev = /\b(?:min|mins|hr|hrs|sec|secs)$/i.test(before);
          const nextWord = after.trim().match(/^([A-Z][a-z]+)\b/)?.[1] || '';
          const startsNewStep =
            /^(?:Add|Stir|Mix|Whisk|Combine|Pour|Bake|Boil|Simmer|Cook|Sear|Fry|Saut|Roast|Grill|Broil|Blend|Chop|Dice|Mince|Slice|Season|Toss|Spread|Cover|Drain|Melt|Coat|Marinate|Fold|Transfer|Place|Arrange|Drizzle|Sprinkle|Bring|Reduce|Flip|Knead|Roll|Peel|Mash|Crush|Beat|Serve|Garnish|Plate|Top|Remove|Let|Enjoy|Finish|Warm|Cool|Rest|Set|Heat|Preheat)$/i.test(
              nextWord
            );
          if (!(isTimeAbbrev && startsNewStep)) continue;
        }

        const seg = chunk.slice(start, i + 1).trim();
        if (seg.length > 0) {
          if (parts.length > 0 && seg.length < 14) {
            parts[parts.length - 1] = `${parts[parts.length - 1]} ${seg}`;
          } else {
            parts.push(seg);
          }
          start = i + 1 + wsMatch[1].length;
          i = start - 1;
        }
      }
      const tail = chunk.slice(start).trim();
      if (tail) {
        if (parts.length > 0 && tail.length < 14) {
          parts[parts.length - 1] = `${parts[parts.length - 1]} ${tail}`;
        } else {
          parts.push(tail);
        }
      }
      sentenceChunks.push(...(parts.length > 0 ? parts : [chunk]));
    }

    // Pass 3: Split long single-sentence run-ons at semicolons or clear transition words
    const finalParts: string[] = [];
    for (const sent of sentenceChunks) {
      if (sent.length >= 100 && sent.includes(';')) {
        const semiParts = sent
          .split(/\s*;\s*/)
          .map((p) => p.replace(/^[,;\s]+|[,;\s]+$/g, '').trim())
          .filter((p) => p.length > 2);
        if (semiParts.length >= 2 && semiParts.every((p) => p.length >= 18)) {
          finalParts.push(...semiParts.map(capitalizeFirst));
          continue;
        }
      }

      if (sent.length >= 110) {
        const runOnParts = sent
          .split(/[,;]?\s+(?=(?:then|next|after\s+that|meanwhile|finally|lastly)\s+(?:[a-z]+))/i)
          .map((p) => p.replace(/^[,;\s]+|[,;\s]+$/g, '').trim())
          .filter((p) => p.length > 2);
        if (runOnParts.length >= 2 && runOnParts.every((p) => p.length >= 22)) {
          finalParts.push(...runOnParts.map(capitalizeFirst));
          continue;
        }
      }

      finalParts.push(sent);
    }

    return finalParts;
  };

  const parsedStepTexts = stepLines.flatMap(splitStepParagraph);
  // Place inline component cooking steps right after "Prepare all components." when present, otherwise before the numbered steps
  let mergedStepTexts = parsedStepTexts;
  if (extractedComponentSteps.length > 0) {
    const prepAllIdx = parsedStepTexts.findIndex((t) =>
      /\b(?:prepare|prep|cook)\s+all\s+(?:the\s+)?components\b/i.test(t)
    );
    if (prepAllIdx !== -1) {
      mergedStepTexts = [
        ...parsedStepTexts.slice(0, prepAllIdx + 1),
        ...extractedComponentSteps,
        ...parsedStepTexts.slice(prepAllIdx + 1),
      ];
    } else {
      mergedStepTexts = [...extractedComponentSteps, ...parsedStepTexts];
    }
  }

  const steps: RecipeStep[] = mergedStepTexts
    .map((text, idx) => ({
      order: idx + 1,
      text: text.trim(),
      durationSeconds: detectStepDurationSeconds(text),
    }))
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

  if (!detectedTitle) {
    detectedTitle = inferFallbackTitle({
      captionText: rawText,
      description: detectedDescription,
    });
  }

  return {
    title: detectedTitle || 'Untitled Reel Recipe',
    description: detectedDescription,
    sourceUrl: meta?.sourceUrl?.trim() || '',
    creatorHandle: detectedCreator,
    extractionSource: meta?.extractionSource || 'caption',
    coverImageKey: suggestCoverKey(detectedTitle, ingredients, tags, steps, detectedDescription),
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

// --- Spoken Transcript -> Candidate Ingredients Extractor (0 paid APIs) ---
const SPOKEN_NUMBER_WORDS: Record<string, string> = {
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  ten: '10',
  eleven: '11',
  twelve: '12',
  half: '1/2',
  quarter: '1/4',
};

const SPOKEN_FOOD_PHRASES: string[] = Array.from(
  new Set([
    // Multi-word ingredients first so specific matches win over single words
    'extra virgin olive oil', 'olive oil', 'vegetable oil', 'canola oil', 'avocado oil', 'sesame oil', 'coconut oil', 'chili oil',
    'soy sauce', 'fish sauce', 'hot sauce', 'worcestershire sauce', 'oyster sauce', 'hoisin sauce', 'teriyaki sauce', 'tomato sauce', 'barbecue sauce', 'bbq sauce',
    'rice vinegar', 'apple cider vinegar', 'balsamic vinegar', 'red wine vinegar', 'white wine vinegar', 'white vinegar',
    'heavy cream', 'heavy whipping cream', 'sour cream', 'cream cheese', 'greek yogurt', 'whipped cream', 'half and half', 'coconut milk', 'almond milk', 'oat milk', 'buttermilk', 'condensed milk', 'evaporated milk',
    'brown sugar', 'powdered sugar', 'white sugar', 'granulated sugar', 'cane sugar', 'maple syrup', 'vanilla extract', 'baking powder', 'baking soda',
    'garlic powder', 'onion powder', 'chili powder', 'curry powder', 'smoked paprika', 'black pepper', 'white pepper', 'red pepper flakes', 'chili flakes', 'crushed red pepper', 'cayenne pepper', 'kosher salt', 'sea salt', 'italian seasoning', 'everything seasoning', 'bay leaf', 'bay leaves', 'five spice', 'garam masala', 'chicken bouillon', 'beef bouillon', 'vegetable bouillon',
    'tomato paste', 'canned tomatoes', 'crushed tomatoes', 'diced tomatoes', 'cherry tomatoes', 'grape tomatoes', 'sun-dried tomatoes',
    'chicken broth', 'chicken stock', 'beef broth', 'beef stock', 'vegetable broth', 'vegetable stock', 'bone broth',
    'lemon juice', 'lime juice', 'orange juice', 'lemon zest', 'lime zest',
    'green onion', 'green onions', 'spring onion', 'spring onions', 'bell pepper', 'bell peppers', 'red bell pepper', 'green bell pepper', 'yellow bell pepper', 'sweet potato', 'sweet potatoes', 'red onion', 'white onion', 'yellow onion', 'garlic cloves', 'cloves of garlic',
    'chicken breast', 'chicken breasts', 'chicken thigh', 'chicken thighs', 'chicken wings', 'chicken drumsticks', 'ground chicken', 'ground beef', 'ground turkey', 'ground pork', 'stew meat', 'chuck roast', 'pork chops', 'pork belly', 'pork shoulder', 'italian sausage',
    'cream of mushroom', 'peanut butter', 'almond butter', 'all-purpose flour', 'bread flour', 'almond flour', 'corn starch', 'cornstarch', 'bread crumbs', 'breadcrumbs', 'panko breadcrumbs',
    'jasmine rice', 'basmati rice', 'white rice', 'brown rice', 'arborio rice', 'cauliflower rice',
    'green beans', 'black beans', 'kidney beans', 'pinto beans', 'refried beans', 'white beans', 'cannellini beans', 'garbanzo beans', 'chickpeas', 'snap peas', 'snow peas', 'brussels sprouts', 'bok choy', 'napa cabbage',
    'parmesan cheese', 'mozzarella cheese', 'cheddar cheese', 'feta cheese', 'goat cheese', 'cotija cheese', 'monterey jack', 'pepper jack', 'swiss cheese', 'gruyere', 'pecorino',
    'unsalted butter', 'salted butter', 'melted butter', 'dijon mustard', 'yellow mustard', 'spicy mustard', 'sesame seeds', 'pine nuts', 'chocolate chips', 'cocoa powder', 'dark chocolate', 'egg yolk', 'egg yolks', 'egg white', 'egg whites',
    // Single-word staples
    'parmesan', 'mozzarella', 'cheddar', 'feta', 'ricotta', 'mascarpone', 'ghee', 'butter', 'milk', 'cream', 'yogurt', 'cheese', 'eggs', 'egg',
    'chicken', 'beef', 'steak', 'pork', 'bacon', 'sausage', 'ham', 'prosciutto', 'pancetta', 'turkey', 'lamb', 'salmon', 'shrimp', 'prawns', 'prawn', 'tuna', 'cod', 'tilapia', 'crab', 'lobster', 'scallops', 'fish', 'tofu', 'tempeh', 'lentils',
    'garlic', 'onion', 'onions', 'shallot', 'shallots', 'scallion', 'scallions', 'ginger', 'tomato', 'tomatoes', 'lemon', 'lemons', 'lime', 'limes', 'orange', 'avocado', 'avocados', 'cilantro', 'parsley', 'basil', 'mint', 'dill', 'chives', 'rosemary', 'thyme', 'oregano', 'sage', 'tarragon',
    'carrot', 'carrots', 'celery', 'jalapeno', 'jalapenos', 'serrano', 'habanero', 'spinach', 'kale', 'arugula', 'lettuce', 'cucumber', 'zucchini', 'squash', 'mushroom', 'mushrooms', 'potato', 'potatoes', 'broccoli', 'cauliflower', 'cabbage', 'corn', 'peas', 'asparagus', 'eggplant', 'radish', 'beets',
    'apple', 'apples', 'banana', 'bananas', 'blueberries', 'strawberries', 'raspberries', 'blackberries', 'berries', 'pear', 'mango', 'pineapple', 'peach', 'cherries',
    'pasta', 'spaghetti', 'rigatoni', 'penne', 'fettuccine', 'linguine', 'orzo', 'noodles', 'ramen', 'udon', 'lasagna', 'rice', 'quinoa', 'oats', 'bread', 'sourdough', 'baguette', 'tortilla', 'tortillas', 'pita', 'naan', 'buns', 'panko', 'couscous', 'farro', 'flour',
    'salt', 'pepper', 'paprika', 'cumin', 'turmeric', 'cinnamon', 'nutmeg', 'cardamom', 'coriander', 'cayenne', 'chili', 'saffron', 'sumac', 'zaatar', 'bouillon',
    'honey', 'sugar', 'vinegar', 'tamari', 'miso', 'tahini', 'mustard', 'mayonnaise', 'mayo', 'ketchup', 'sriracha', 'gochujang', 'mirin', 'sake', 'wine', 'broth', 'stock', 'olives', 'capers', 'pickles', 'walnuts', 'almonds', 'pecans', 'cashews', 'peanuts', 'pistachios', 'raisins', 'dates',
    'msg', 'oil',
  ])
).sort((a, b) => b.length - a.length);

function normalizeSpokenMeasurements(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\bm\.s\.g\.?(?=\s|[.,;!?]|$)/gi, 'MSG')
    .replace(/\bthree\s+quarters?\s+(?:of\s+a\s+)?/gi, '3/4 ')
    .replace(/\btwo\s+thirds?\s+(?:of\s+a\s+)?/gi, '2/3 ')
    .replace(/\b(?:a\s+|one\s+)?half\s+(?:of\s+)?(?:a\s+|an\s+)?/gi, '1/2 ')
    .replace(/\b(?:a\s+|one\s+)?quarter\s+(?:of\s+)?(?:a\s+|an\s+)?/gi, '1/4 ')
    .replace(/\b(?:a\s+|one\s+)?third\s+(?:of\s+)?(?:a\s+|an\s+)?/gi, '1/3 ')
    .replace(/\b(?:a\s+couple(?:\s+of)?)\s+/gi, '2 ')
    .replace(/\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/gi, (m) => SPOKEN_NUMBER_WORDS[m.toLowerCase()] || m)
    .replace(/\b(?:an?|one)\s+(tablespoons?|tbsp|teaspoons?|tsp|cups?|ounces?|oz|pounds?|lbs?|cloves?|pinch(?:es)?|dash(?:es)?|cans?|jars?|bunch(?:es)?|sticks?|slices?|sprigs?|stalks?)\b/gi, '1 $1')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeSpokenUnit(raw: string): string {
  const u = raw.toLowerCase().replace(/\.$/, '').trim();
  const map: Record<string, string> = {
    tablespoon: 'tbsp',
    tablespoons: 'tbsp',
    teaspoon: 'tsp',
    teaspoons: 'tsp',
    ounce: 'oz',
    ounces: 'oz',
    pound: 'lb',
    pounds: 'lb',
    lbs: 'lb',
    gram: 'g',
    grams: 'g',
    kilogram: 'kg',
    kilograms: 'kg',
    milliliter: 'ml',
    milliliters: 'ml',
    liter: 'L',
    liters: 'L',
  };
  return map[u] || u;
}

export function extractIngredientsFromTranscript(transcriptText: string): Ingredient[] {
  const raw = (transcriptText || '').trim();
  if (!raw) return [];

  const norm = normalizeSpokenMeasurements(raw);
  const found: Array<{ pos: number; ing: Ingredient; matchedLower: string }> = [];
  const usedKeys = new Set<string>();
  const coveredSpans: Array<[number, number]> = [];

  const isCovered = (start: number, end: number) =>
    coveredSpans.some(([s, e]) => start < e && end > s);

  const isKnownFood = (phrase: string): boolean => {
    const lower = phrase.toLowerCase().trim();
    if (lower.length < 3) return false;
    return SPOKEN_FOOD_PHRASES.some((fp) => {
      const esc = fp.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`\\b${esc}\\b`, 'i').test(lower);
    });
  };

  const stopWords = new Set([
    'and', 'or', 'then', 'into', 'onto', 'to', 'in', 'for', 'until', 'while', 'so',
    'that', 'which', 'with', 'before', 'after', 'once', 'when', 'over', 'from',
    'because', 'but', 'on', 'at', 'of', 'the', 'a', 'an', 'some', 'more', 'little',
    'bit', 'now', 'next', 'just', 'right', 'also', 'too', 'about', 'around', 'up',
    'down', 'out', 'off', 'back', 'is', 'are', 'was', 'will', 'your', 'my', 'our',
    'this', 'these', 'those', 'it', 'them', 'well', 'together', 'lightly', 'evenly',
    'all', 'both', 'each', 'cook', 'sear', 'bake', 'boil', 'simmer', 'fry', 'saute',
    'roast', 'grill', 'whisk', 'stir', 'mix', 'pour', 'add', 'put', 'toss', 'top',
    'serve', 'let', 'make', 'cover', 'heat', 'medium', 'high', 'low', 'minute',
    'minutes', 'min', 'mins', 'second', 'seconds', 'hour', 'hours', 'degree', 'degrees',
  ]);

  const trimTrailingStops = (phrase: string): string => {
    const words = phrase.trim().split(/\s+/);
    while (words.length > 0 && stopWords.has(words[words.length - 1].toLowerCase().replace(/[^a-z]/g, ''))) {
      words.pop();
    }
    while (words.length > 0 && stopWords.has(words[0].toLowerCase().replace(/[^a-z]/g, ''))) {
      words.shift();
    }
    return words.join(' ').trim();
  };

  // Pass A: Measured ingredients (e.g. "2 cloves of garlic", "1/2 cup chicken broth", "1 tbsp olive oil")
  const measuredRe =
    /\b(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)\s*(tablespoons?|tbsp\.?|teaspoons?|tsp\.?|cups?|ounces?|oz\.?|pounds?|lbs?\.?|grams?|g|kg|ml|liters?|cloves?|pinch(?:es)?|dash(?:es)?|cans?|jars?|bunch(?:es)?|sticks?|slices?|sprigs?|stalks?)\s+(?:of\s+)?([a-zA-Z][a-zA-Z\s'-]{1,36}?)(?=[,.;!?]|\b(?:and|or|then|into|onto|to|in|for|until|while|so|that|which|with|before|after|once|when|over|from|because|but|at|on|right|now|next|whisk|stir|mix|pour|add|cook|bake|simmer|sear|fry|top|serve|let|cover|heat)\b|$)/gi;

  let m: RegExpExecArray | null;
  while ((m = measuredRe.exec(norm)) !== null) {
    const qtyRaw = m[1].trim();
    const unit = normalizeSpokenUnit(m[2]);
    let item = trimTrailingStops(m[3].replace(/^(?:fresh|dried|frozen|cold|warm|hot|softened|melted|chopped|diced|minced|sliced|grated|shredded)\s+/i, (adj) => adj));
    const prepMatch = item.match(/\b(minced|diced|chopped|sliced|grated|shredded|melted|softened|crushed)\b/i);
    if (item.split(/\s+/).length > 4) {
      item = item.split(/\s+/).slice(0, 4).join(' ');
    }
    item = trimTrailingStops(item);
    if (!item || !isKnownFood(item)) continue;
    if (isLikelyOcrGibberish(item) || isNonIngredientMetaLine(item)) continue;

    const amount = parseLooseNumber(qtyRaw);
    const key = item.toLowerCase();
    if (!Number.isFinite(amount) || amount <= 0 || usedKeys.has(key)) continue;

    usedKeys.add(key);
    coveredSpans.push([m.index, m.index + m[0].length]);
    found.push({
      pos: m.index,
      matchedLower: key,
      ing: {
        id: makeId('ing'),
        amount,
        unit,
        item,
        prepNote: prepMatch ? prepMatch[1].toLowerCase() : '',
        aisle: classifyAisle(item),
      },
    });
  }

  // Pass B: Counted whole food items (e.g. "2 eggs", "1 large onion", "1 diced onion", "3 chicken thighs")
  const countedRe =
    /\b([1-9]|1[0-2])\s+(?:(small|medium|large|whole|fresh|ripe|boneless|skinless)\s+)?(?:(diced|minced|chopped|sliced|grated|shredded|crushed|peeled)\s+)?([a-zA-Z]+(?:\s+[a-zA-Z]+){0,2})/gi;
  while ((m = countedRe.exec(norm)) !== null) {
    if (isCovered(m.index, m.index + m[0].length)) continue;
    const qty = Number(m[1]);
    const sizeAdj = m[2] ? m[2].toLowerCase() : '';
    const prepAdj = m[3] ? m[3].toLowerCase() : '';
    const candidateRaw = trimTrailingStops(m[4]);
    if (!candidateRaw) continue;
    // Skip time/temp counts ("4 minutes", "2 hours", "3 seconds")
    if (/^(?:mins?|minutes?|secs?|seconds?|hrs?|hours?|days?|degrees?|times?|pieces?|steps?|sides?|batches?|minutes)\b/i.test(candidateRaw)) {
      continue;
    }

    const lowerCand = candidateRaw.toLowerCase();
    const matchedPhrase = SPOKEN_FOOD_PHRASES.find((fp) => {
      const esc = fp.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`^${esc}\\b`, 'i').test(lowerCand);
    });
    if (!matchedPhrase) continue;
    if (matchedPhrase === 'oil' || matchedPhrase === 'salt' || matchedPhrase === 'pepper' || matchedPhrase === 'water') continue;
    if (usedKeys.has(matchedPhrase)) continue;

    // Avoid grabbing a generic word if a measured ingredient already mentions it (e.g. "chicken broth" vs "chicken")
    if (found.some((f) => f.matchedLower.includes(matchedPhrase))) continue;

    const displayItem = sizeAdj ? `${sizeAdj} ${matchedPhrase}` : matchedPhrase;
    usedKeys.add(matchedPhrase);
    coveredSpans.push([m.index, m.index + m[0].length]);
    found.push({
      pos: m.index,
      matchedLower: matchedPhrase,
      ing: {
        id: makeId('ing'),
        amount: qty,
        unit: '',
        item: displayItem,
        prepNote: prepAdj,
        aisle: classifyAisle(displayItem),
      },
    });
  }

  // Pass B2: Singular whole-food mentions in speech (e.g. "a lonely egg", "an egg", "a whole onion")
  const singularSpokenRe = new RegExp(`\\b(a|an)\\s+(?:([a-zA-Z]+)\\s+)?(${WHOLE_FOOD_SINGULAR_NOUN})\\b`, 'gi');
  while ((m = singularSpokenRe.exec(norm)) !== null) {
    if (isCovered(m.index, m.index + m[0].length)) continue;
    const adj = (m[2] || '').toLowerCase();
    if (adj && !FILLER_WHOLE_FOOD_ADJS.has(adj) && !SIZE_WHOLE_FOOD_ADJS.has(adj)) continue;
    const baseNoun = singularizeWholeFood(m[3]);
    if (usedKeys.has(baseNoun) || usedKeys.has(`${baseNoun}s`)) continue;
    if (found.some((f) => f.matchedLower.includes(baseNoun))) continue;
    const displayItem = adj && SIZE_WHOLE_FOOD_ADJS.has(adj) ? `${adj} ${baseNoun}` : baseNoun;
    usedKeys.add(baseNoun);
    coveredSpans.push([m.index, m.index + m[0].length]);
    found.push({
      pos: m.index,
      matchedLower: baseNoun,
      ing: {
        id: makeId('ing'),
        amount: 1,
        unit: 'each',
        item: displayItem,
        prepNote: '',
        aisle: classifyAisle(displayItem),
      },
    });
  }

  // Pass C: Unmeasured named ingredients spoken in the video (longest phrases first)
  // Compute sentence ranges inside norm so coveredSpans indices stay 100% aligned
  const nonIngredientSentenceRe =
    /^(?:today\b|here\s+is\s+my\b|here['’]s\s+my\b|by\s+the\s+way\b|check\s+out\b|follow\s+me\b|let\s+me\s+know\b|gotta\s+love\b|there['’]s\s+a\s+slight\b|i\s+use\s+it\s+for\b|it['’]s\s+the\b)/i;
  const skippedRanges: Array<[number, number]> = [];
  const sentenceRe = /[^.!?]+(?:[.!?]+|$)/g;
  let sm: RegExpExecArray | null;
  while ((sm = sentenceRe.exec(norm)) !== null) {
    const sent = sm[0].trim();
    if (
      nonIngredientSentenceRe.test(sent) ||
      /\b(?:compared\s+to|profile\s+page|link\s+in\s+bio|homemade\s+recipes|taste\s+the\s+same)\b/i.test(sent)
    ) {
      skippedRanges.push([sm.index, sm.index + sm[0].length]);
    }
  }
  const isInSkippedSentence = (pos: number) => skippedRanges.some(([s, e]) => pos >= s && pos < e);

  const lowerNorm = norm.toLowerCase();
  const singleGenericSkip = new Set(['oil', 'pepper', 'salt', 'stock', 'broth', 'sugar', 'cheese', 'cream', 'beans', 'rice', 'sauce', 'vinegar', 'mustard', 'butter', 'milk']);
  for (const phrase of SPOKEN_FOOD_PHRASES) {
    const esc = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b${esc}\\b`, 'gi');
    let match: RegExpExecArray | null;
    let picked: { start: number; end: number } | null = null;
    while ((match = re.exec(lowerNorm)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      if (isInSkippedSentence(start) || isCovered(start, end)) continue;
      picked = { start, end };
      break;
    }
    if (!picked) continue;

    // Skip if already covered as a substring of a more specific ingredient (e.g. "garlic" inside "garlic powder")
    if (found.some((f) => f.matchedLower.includes(phrase) || (phrase.includes(f.matchedLower) && singleGenericSkip.has(phrase)))) {
      continue;
    }
    if (usedKeys.has(phrase)) continue;

    usedKeys.add(phrase);
    const displayItem = phrase === 'msg' ? 'MSG' : phrase;
    coveredSpans.push([picked.start, picked.end]);
    found.push({
      pos: picked.start,
      matchedLower: phrase,
      ing: {
        id: makeId('ing'),
        amount: null,
        unit: '',
        item: displayItem,
        prepNote: '',
        aisle: classifyAisle(phrase),
      },
    });
  }

  return found
    .sort((a, b) => a.pos - b.pos)
    .map((f) => f.ing)
    .slice(0, 24);
}

// --- Merge Caption, OCR, and Transcript Sources (Caption Ingredients Always Win) ---
export function mergeRecipeSources(input: {
  captionText?: string;
  ocrText?: string;
  transcriptText?: string;
  sourceUrl?: string;
  title?: string;
  creatorHandle?: string;
  extractionSource?: 'caption' | 'blog' | 'ocr';
}): {
  draft: RecipeDraft;
  usedCaptionIngredients: boolean;
  ingredientSource: 'caption' | 'ocr' | 'transcript' | 'mixed' | 'none';
} {
  const captionText = (input.captionText || '').trim();
  const ocrText = (input.ocrText || '').trim();
  const transcriptText = (input.transcriptText || '').trim();

  const captionParsed = captionText
    ? parseCaptionToRecipe(captionText, {
        sourceUrl: input.sourceUrl,
        title: input.title,
        creatorHandle: input.creatorHandle,
        extractionSource: input.extractionSource || 'caption',
      })
    : null;

  const hasExplicitCapIngHeader = captionText
    ? /^(?:ingredients?|what you(?:'ll| will)? need|you(?:'ll| will) need|for the (?:[a-z][a-z\s-]{1,28})|to serve)\s*(?::|$)/im.test(captionText)
    : false;
  const captionIngs = (captionParsed?.ingredients || []).filter(
    (i) =>
      !isNonIngredientMetaLine(i.item) &&
      !/\b(?:link in bio|follow (?:me|for)|comment\b|profile page|store bought|better than|recipe below|in the video|save this|tag a friend|dm me|full recipe)\b/i.test(i.item)
  );
  const usedCaptionIngredients = Boolean(
    captionIngs.length > 0 &&
      (hasExplicitCapIngHeader ||
        captionIngs.some((i) => (i.amount !== null && i.unit !== '') || classifyAisle(i.item) !== 'Other'))
  );

  const ignorePromoRegex =
    /^(?:save this|follow (?:me|for)|comment ["']?recipe|link in bio|drop a |like &|share this|tag a friend|tried this recipe\??|mention @|(?:get|grab|find|check out) (?:the |this |my )?(?:full )?recipe\b)/i;
  const ingHeaderRegex = CAPTION_ING_HEADER_RE;
  const stepHeaderRegex = CAPTION_STEP_HEADER_RE;

  // Strictly parse OCR text separately so background noise/dialogue never pollutes ingredients
  const ocrIngredients: Ingredient[] = [];
  const ocrSteps: RecipeStep[] = [];
  const seenOcrIngs = new Set<string>();
  const seenOcrSteps = new Set<string>();
  let ocrTitleCandidate = '';
  let ocrDescriptionCandidate = '';

  if (ocrText) {
    let ocrMode: 'intro' | 'ingredients' | 'steps' = 'intro';
    const rawOcrLines = ocrText
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((l) => cleanOcrLine(l))
      .filter((l) => l.length >= 3);

    for (const line of rawOcrLines) {
      if (ignorePromoRegex.test(line)) continue;
      if (ingHeaderRegex.test(line)) {
        ocrMode = 'ingredients';
        continue;
      }
      if (stepHeaderRegex.test(line)) {
        ocrMode = 'steps';
        continue;
      }
      // Handle two-line overlays where a standalone quantity+unit ("2 TBSP", "500G", "1/2 CUP") sits right below the ingredient name
      const standaloneQtyMatch = line
        .replace(/(\d+)\s*\/\s*(\d+)/g, '$1/$2')
        .match(new RegExp(`^(${QTY_TOKEN_PATTERN})\\s*(${COOKING_UNIT_PATTERN})\\.?$`, 'i'));
      if (standaloneQtyMatch && !usedCaptionIngredients && ocrIngredients.length > 0) {
        const prev = ocrIngredients[ocrIngredients.length - 1];
        if (prev.amount === null) {
          const parsedQty = parseQtyToken(standaloneQtyMatch[1]);
          if (parsedQty !== null) {
            prev.amount = parsedQty;
            prev.unit = normalizeUnitDisplay(standaloneQtyMatch[2]);
            seenOcrIngs.add(`${prev.amount}|${prev.unit.toLowerCase()}|${prev.item.toLowerCase()}`);
          }
        }
        continue;
      }

      if (isLikelyOcrGibberish(line) || isNonIngredientMetaLine(line)) continue;

      if (/^ingredients?\s*:/i.test(line)) {
        ocrMode = 'ingredients';
        const rest = cleanOcrLine(line.replace(/^ingredients?\s*:/i, ''));
        if (rest && !isLikelyOcrGibberish(rest) && !isLikelySpokenDialogueLine(rest) && looksLikeMeasuredIngredient(rest)) {
          const parsed = parseSingleIngredientLine(rest);
          if (parsed) {
            const key = `${parsed.amount ?? ''}|${parsed.unit.toLowerCase()}|${parsed.item.toLowerCase()}`;
            if (!seenOcrIngs.has(key)) {
              seenOcrIngs.add(key);
              ocrIngredients.push(parsed);
            }
          }
        }
        continue;
      }

      if (looksLikeMeasuredIngredient(line)) {
        if (!usedCaptionIngredients) {
          const parsed = parseSingleIngredientLine(line);
          if (parsed) {
            const key = `${parsed.amount ?? ''}|${parsed.unit.toLowerCase()}|${parsed.item.toLowerCase()}`;
            if (!seenOcrIngs.has(key)) {
              seenOcrIngs.add(key);
              ocrIngredients.push(parsed);
            }
          }
        }
        continue;
      }

      if (ocrMode === 'ingredients' && !usedCaptionIngredients) {
        // Inside an explicit OCR "Ingredients:" section, allow short clean non-dialogue food items
        const wordCount = line.split(/\s+/).length;
        if (
          !isLikelySpokenDialogueLine(line) &&
          wordCount <= 6 &&
          !/[.!?]$/.test(line) &&
          (COOKING_UNIT_REGEX.test(line) || classifyAisle(line) !== 'Other')
        ) {
          const parsed = parseSingleIngredientLine(line);
          if (parsed) {
            const key = `${parsed.amount ?? ''}|${parsed.unit.toLowerCase()}|${parsed.item.toLowerCase()}`;
            if (!seenOcrIngs.has(key)) {
              seenOcrIngs.add(key);
              ocrIngredients.push(parsed);
            }
          }
          continue;
        }
      }

      const alphaWords = line.match(/[a-zA-Z]+/g) || [];
      if (
        !ocrTitleCandidate &&
        ocrMode === 'intro' &&
        !isLikelySpokenDialogueLine(line) &&
        line.length >= 6 &&
        line.length <= 70 &&
        alphaWords.length >= 2 &&
        alphaWords.every((w) => w.length >= 2) &&
        !/[.,?]$/.test(line)
      ) {
        const cleanedOcrTitle = cleanRecipeTitle(line);
        if (cleanedOcrTitle && !isNonIngredientMetaLine(cleanedOcrTitle) && !looksLikeMeasuredIngredient(cleanedOcrTitle)) {
          ocrTitleCandidate = cleanedOcrTitle;
          continue;
        }
      }

      if (line.length >= 18 && alphaWords.length >= 4) {
        const cleanedStep = line.replace(/^(?:step\s*\d+[:.)\-]?\s*|\d+[.)]\s*)/i, '').trim();
        if (ocrMode !== 'steps' && isLikelyRecipeDescription(cleanedStep)) {
          if (!ocrDescriptionCandidate && !isLikelySpokenDialogueLine(cleanedStep)) {
            ocrDescriptionCandidate = cleanedStep;
          }
          continue;
        }
        const stepKey = cleanedStep.toLowerCase();
        if (cleanedStep.length >= 12 && !seenOcrSteps.has(stepKey)) {
          seenOcrSteps.add(stepKey);
          ocrSteps.push({
            order: ocrSteps.length + 1,
            text: cleanedStep,
            durationSeconds: detectStepDurationSeconds(cleanedStep),
          });
        }
      }
    }
  }

  // Parse spoken transcript into candidate steps AND (when caption/OCR lack ingredients) spoken ingredients
  const transcriptSteps: RecipeStep[] = [];
  const promoBanterRe =
    /\b(?:check out my profile|link in bio|profile page|follow (?:me|for)|let me know how i did|brand and it is|gotta love that stuff|taste the same|slight color difference)\b/i;
  if (transcriptText) {
    const rawParts = transcriptText.includes('\n')
      ? transcriptText.split('\n')
      : transcriptText.split(/(?<=[.!?])\s+/);
    const seenTr = new Set<string>();
    for (const raw of rawParts) {
      const cleaned = cleanOcrLine(raw);
      if (cleaned.length < 18) continue;
      if (
        ignorePromoRegex.test(cleaned) ||
        promoBanterRe.test(cleaned) ||
        isNonIngredientMetaLine(cleaned) ||
        isLikelyOcrGibberish(cleaned)
      ) {
        continue;
      }
      if (isLikelyRecipeDescription(cleaned)) {
        if (!ocrDescriptionCandidate && !isLikelySpokenDialogueLine(cleaned)) {
          ocrDescriptionCandidate = cleaned;
        }
        continue;
      }
      const alphaWords = cleaned.match(/[a-zA-Z]+/g) || [];
      if (alphaWords.length < 4) continue;
      const key = cleaned.toLowerCase();
      if (!seenTr.has(key)) {
        seenTr.add(key);
        transcriptSteps.push({
          order: transcriptSteps.length + 1,
          text: cleaned,
          durationSeconds: detectStepDurationSeconds(cleaned),
        });
      }
    }
  }

  // Choose ingredients with clear priority:
  // 1) Caption ingredients (always win when present)
  // 2) Clean OCR ingredients (merged with spoken transcript if OCR only caught 1-2 items)
  // 3) Spoken transcript ingredients (when caption and OCR have no valid ingredients)
  let finalIngredients: Ingredient[] = [];
  let ingredientSource: 'caption' | 'ocr' | 'transcript' | 'mixed' | 'none' = 'none';

  if (usedCaptionIngredients) {
    finalIngredients = captionIngs;
    ingredientSource = 'caption';
  } else {
    // Drop unmeasured OCR items when another OCR item has the same ingredient name WITH a quantity
    const measuredOcrNames = new Set(
      ocrIngredients.filter((oi) => oi.amount !== null).map((oi) => oi.item.toLowerCase().trim())
    );
    const dedupedOcr = ocrIngredients.filter(
      (oi) => oi.amount !== null || !measuredOcrNames.has(oi.item.toLowerCase().trim())
    );

    const transcriptIngredients = transcriptText ? extractIngredientsFromTranscript(transcriptText) : [];
    // If OCR found unmeasured ingredient names (e.g. "olive oil"), upgrade their amount/unit
    // when the spoken transcript mentions the same ingredient WITH a quantity.
    const enrichedOcr =
      transcriptIngredients.length > 0
        ? dedupedOcr.map((oi) => {
            if (oi.amount !== null) return oi;
            const ol = oi.item.toLowerCase();
            const match = transcriptIngredients.find((ti) => {
              if (ti.amount === null) return false;
              const tl = ti.item.toLowerCase();
              return tl === ol || tl.includes(ol) || ol.includes(tl);
            });
            return match ? { ...oi, amount: match.amount, unit: match.unit || oi.unit } : oi;
          })
        : dedupedOcr;

    if (enrichedOcr.length >= 3) {
      finalIngredients = enrichedOcr;
      ingredientSource = 'ocr';
    } else if (enrichedOcr.length > 0 && transcriptIngredients.length > 0) {
      const existingLower = enrichedOcr.map((i) => i.item.toLowerCase());
      const extras = transcriptIngredients.filter((ti) => {
        const tl = ti.item.toLowerCase();
        return !existingLower.some((el) => el.includes(tl) || tl.includes(el));
      });
      finalIngredients = extras.length > 0 ? [...enrichedOcr, ...extras] : enrichedOcr;
      ingredientSource = extras.length > 0 ? 'mixed' : 'ocr';
    } else if (enrichedOcr.length > 0) {
      finalIngredients = enrichedOcr;
      ingredientSource = 'ocr';
    } else if (transcriptIngredients.length > 0) {
      finalIngredients = transcriptIngredients;
      ingredientSource = 'transcript';
    }
  }

  finalIngredients = finalIngredients.filter(
    (ing) =>
      !isNonIngredientMetaLine(ing.item) &&
      !/^(?:(?:full|the)\s+)?recipes?\s*(?::|$)/i.test(ing.item.trim()) &&
      !/^[a-zA-Z][a-zA-Z\s'-]{1,28}:\s*$/.test(ing.item.trim())
  );

  const pickCleanTitle = (...candidates: Array<string | undefined>): string => {
    for (const c of candidates) {
      const t = cleanRecipeTitle(cleanOcrLine(c || ''));
      if (!t) continue;
      if (isLikelyOcrGibberish(t) || isNonIngredientMetaLine(t) || looksLikeMeasuredIngredient(t)) continue;
      return t;
    }
    return 'Untitled Reel Recipe';
  };

  const hasExplicitCapStepHeader = captionText
    ? /^(?:instructions?|directions?|method|steps?|how (?:to|i) make(?:\s+(?:it|this|these|them))?|the method|here(?:'s| is) how (?:to|i) make(?:\s+(?:it|this))?|preparation|to make|to assemble)\s*(?::|$)/im.test(captionText)
    : false;
  const captionHasRealSteps = Boolean(
    captionParsed &&
      captionParsed.steps.length > 0 &&
      (hasExplicitCapStepHeader || usedCaptionIngredients || captionParsed.steps.length >= 2)
  );
  const finalSteps = captionHasRealSteps
    ? captionParsed!.steps
    : transcriptSteps.length > 0
      ? transcriptSteps
      : ocrSteps;

  let finalTitle = pickCleanTitle(input.title, captionParsed?.title, ocrTitleCandidate);
  const finalDescription = captionParsed?.description || ocrDescriptionCandidate || '';
  if (finalTitle === 'Untitled Reel Recipe') {
    const inferred = inferFallbackTitle({
      captionText: [input.title, captionText].filter(Boolean).join('\n'),
      description: finalDescription,
      ocrText,
      transcriptText,
    });
    if (inferred) {
      finalTitle = inferred;
    }
  }
  const finalTags = captionParsed?.tags ? [...captionParsed.tags] : [];

  const draft: RecipeDraft = {
    title: finalTitle,
    description: finalDescription,
    sourceUrl: (input.sourceUrl || captionParsed?.sourceUrl || '').trim(),
    creatorHandle: (captionParsed?.creatorHandle || input.creatorHandle || '').trim(),
    extractionSource: input.extractionSource || (usedCaptionIngredients ? 'caption' : 'ocr'),
    coverImageKey: suggestCoverKey(finalTitle, finalIngredients, finalTags, finalSteps, finalDescription),
    prepMinutes: captionParsed?.prepMinutes,
    cookMinutes: captionParsed?.cookMinutes,
    baseServings: captionParsed?.baseServings || 4,
    ingredients: finalIngredients,
    steps: finalSteps,
    nutrition: captionParsed?.nutrition,
    tags: finalTags.slice(0, 6),
    collectionIds: [],
    isFavorite: false,
    notes: captionParsed?.notes || '',
  };

  return { draft, usedCaptionIngredients, ingredientSource };
}

// Suggest the best cookbook illustration key based on dish title, tags, and main ingredients (0 tokens)
export function suggestCoverKey(
  title: string,
  ingredients: Array<{ item: string }> = [],
  tags: string[] = [],
  steps: Array<{ text: string }> = [],
  description = ''
): string {
  const hasWord = (text: string, words: string[]) =>
    words.some((w) => {
      const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`\\b${escaped}\\b`, 'i').test(text);
    });

  // Strip flavoring/stock phrases so "chicken broth" or "beef bouillon" doesn't misclassify a non-meat dish
  const stripBrothWords = (text: string) =>
    text.replace(/\b(?:chicken|beef|pork|turkey|vegetable|veggie|fish|seafood)\s+(?:broth|stock|bouillon|base|powder|seasoning|flavor(?:ing)?|cubes?|paste)\b/gi, '');

  const t = title || '';
  const tagText = tags.join(' ');
  const ingText = stripBrothWords(ingredients.map((i) => i.item).join(' '));
  const bodyText = stripBrothWords(`${description} ${steps.map((s) => s.text).join(' ')}`);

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

  const chickenTitleWords = ['chicken', 'chickens', 'chkn', 'wings', 'wing', 'drumstick', 'drumsticks', 'thigh', 'thighs', 'breast', 'breasts', 'tender', 'tenders', 'turkey', 'poultry'];
  const chickenBodyWords = ['chicken', 'chickens', 'chkn', 'drumstick', 'drumsticks', 'chicken thigh', 'chicken thighs', 'chicken breast', 'chicken breasts', 'chicken wings', 'turkey'];
  const beefTitleWords = ['beef', 'steak', 'burger', 'burgers', 'brisket', 'ribeye', 'sirloin', 'meatball', 'meatballs', 'ragu', 'bolognese', 'roast beef'];
  const beefBodyWords = ['beef', 'steak', 'chuck roast', 'brisket', 'ribeye', 'sirloin'];
  const porkTitleWords = ['pork', 'bacon', 'ham', 'sausage', 'prosciutto', 'pancetta', 'carnitas', 'ribs', 'pork chop'];
  const porkBodyWords = ['pork', 'bacon', 'sausage', 'pancetta', 'prosciutto', 'pork chop'];
  const seafoodTitleWords = ['salmon', 'shrimp', 'prawn', 'prawns', 'fish', 'tuna', 'cod', 'tilapia', 'crab', 'lobster', 'scallop', 'scallops', 'calamari', 'seafood'];
  const seafoodBodyWords = ['salmon', 'shrimp', 'prawn', 'prawns', 'tuna', 'cod', 'tilapia', 'crab', 'lobster', 'scallops'];
  const tofuTitleWords = ['tofu', 'tempeh', 'edamame', 'chickpea', 'chickpeas', 'lentil', 'lentils'];
  const tofuBodyWords = ['tofu', 'tempeh'];

  if (hasWord(t, chickenTitleWords) || hasWord(ingText, chickenBodyWords)) return 'chicken';
  if (hasWord(t, beefTitleWords) || hasWord(ingText, beefBodyWords)) return 'beef';
  if (hasWord(t, porkTitleWords) || hasWord(ingText, porkBodyWords)) return 'pork';
  if (hasWord(t, seafoodTitleWords) || hasWord(ingText, seafoodBodyWords)) return 'seafood';
  if (hasWord(t, tofuTitleWords) || hasWord(ingText, tofuBodyWords)) return 'tofu';

  // Fallback: check recipe description & steps (e.g. when OCR missed the protein ingredient line or title is generic)
  if (bodyText.trim()) {
    if (hasWord(bodyText, chickenBodyWords)) return 'chicken';
    if (hasWord(bodyText, beefBodyWords)) return 'beef';
    if (hasWord(bodyText, porkBodyWords)) return 'pork';
    if (hasWord(bodyText, seafoodBodyWords)) return 'seafood';
    if (hasWord(bodyText, tofuBodyWords)) return 'tofu';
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
  ing: Pick<Ingredient, 'amount' | 'unit'>,
  scale: number,
  system: UnitSystem
): { amountText: string; unitText: string; rawAmount: number | null; rawUnit: string } {
  if (ing.amount === null || ing.amount === undefined || !Number.isFinite(ing.amount)) {
    return { amountText: '', unitText: ing.unit || '', rawAmount: null, rawUnit: ing.unit || '' };
  }

  let amount = ing.amount * scale;
  let unit = normalizeGroceryUnit(ing.unit || '');

  if (system === 'metric') {
    if (unit === 'cup') {
      amount = Math.round((amount * 240) / 5) * 5;
      unit = 'ml';
    } else if (unit === 'tbsp') {
      amount = Math.round(amount * 15);
      unit = 'ml';
    } else if (unit === 'tsp') {
      amount = Math.round(amount * 5 * 2) / 2;
      unit = 'ml';
    } else if (unit === 'fl oz') {
      amount = Math.round(amount * 30);
      unit = 'ml';
    } else if (unit === 'oz') {
      amount = Math.round((amount * 28.35) / 5) * 5;
      unit = 'g';
    } else if (unit === 'lb') {
      amount = Math.round((amount * 453.6) / 10) * 10;
      unit = 'g';
    } else if (unit === 'kg' && amount < 1) {
      amount = Math.round((amount * 1000) / 5) * 5;
      unit = 'g';
    } else if (unit === 'l' && amount < 1) {
      amount = Math.round((amount * 1000) / 5) * 5;
      unit = 'ml';
    }

    if (unit === 'g' && amount >= 1000) {
      amount = Math.round((amount / 1000) * 100) / 100;
      unit = 'kg';
    } else if (unit === 'ml' && amount >= 1000) {
      amount = Math.round((amount / 1000) * 100) / 100;
      unit = 'L';
    } else if (unit === 'l') {
      unit = 'L';
    }
  } else {
    // Convert metric -> US
    if (unit === 'l') {
      amount = amount * 1000;
      unit = 'ml';
    } else if (unit === 'kg') {
      amount = amount * 1000;
      unit = 'g';
    }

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
    } else if (unit === 'cup' && amount > 1.05) {
      unit = 'cups';
    }
  }

  const amountText =
    unit === 'kg' || unit === 'L'
      ? String(Math.round(amount * 10) / 10)
      : formatQuantity(amount);

  return {
    amountText,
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

// Normalize unit aliases so equivalent units share one canonical token
export function normalizeGroceryUnit(rawUnit: string): string {
  const u = (rawUnit || '').toLowerCase().replace(/\./g, '').trim();
  const map: Record<string, string> = {
    gram: 'g',
    grams: 'g',
    gm: 'g',
    gms: 'g',
    kilogram: 'kg',
    kilograms: 'kg',
    kilo: 'kg',
    kilos: 'kg',
    milliliter: 'ml',
    milliliters: 'ml',
    millilitre: 'ml',
    millilitres: 'ml',
    liter: 'l',
    liters: 'l',
    litre: 'l',
    litres: 'l',
    tablespoon: 'tbsp',
    tablespoons: 'tbsp',
    tbs: 'tbsp',
    teaspoon: 'tsp',
    teaspoons: 'tsp',
    cup: 'cup',
    cups: 'cup',
    c: 'cup',
    ounce: 'oz',
    ounces: 'oz',
    'fl oz': 'fl oz',
    floz: 'fl oz',
    pound: 'lb',
    pounds: 'lb',
    lbs: 'lb',
    clove: 'clove',
    cloves: 'clove',
    slice: 'slice',
    slices: 'slice',
    sprig: 'sprig',
    sprigs: 'sprig',
    stalk: 'stalk',
    stalks: 'stalk',
    bunch: 'bunch',
    bunches: 'bunch',
    can: 'can',
    cans: 'can',
    jar: 'jar',
    jars: 'jar',
    pinch: 'pinch',
    pinches: 'pinch',
    dash: 'dash',
    dashes: 'dash',
    stick: 'stick',
    sticks: 'stick',
    handful: 'handful',
    handfuls: 'handful',
    medium: '',
    large: '',
    small: '',
    whole: '',
    each: '',
    piece: '',
    pieces: '',
  };
  return Object.prototype.hasOwnProperty.call(map, u) ? map[u] : u.replace(/s$/, '');
}

const WEIGHT_TO_G: Record<string, number> = {
  g: 1,
  kg: 1000,
  oz: 28.3495,
  lb: 453.592,
};

const VOLUME_TO_ML: Record<string, number> = {
  ml: 1,
  l: 1000,
  tsp: 5,
  tbsp: 15,
  'fl oz': 29.5735,
  cup: 240,
};

export function getUnitFamily(rawUnit: string): string {
  const u = normalizeGroceryUnit(rawUnit);
  if (WEIGHT_TO_G[u] !== undefined) return 'weight';
  if (VOLUME_TO_ML[u] !== undefined) return 'volume';
  return u;
}

/**
 * Convert a quantity from one compatible unit to another (e.g. kg -> g, ml -> tbsp).
 * Returns null if units are from different families (e.g. weight vs count).
 */
export function convertBetweenCompatibleUnits(
  amount: number,
  fromRawUnit: string,
  toRawUnit: string
): number | null {
  const from = normalizeGroceryUnit(fromRawUnit);
  const to = normalizeGroceryUnit(toRawUnit);
  if (from === to) return amount;
  if (WEIGHT_TO_G[from] !== undefined && WEIGHT_TO_G[to] !== undefined) {
    return (amount * WEIGHT_TO_G[from]) / WEIGHT_TO_G[to];
  }
  if (VOLUME_TO_ML[from] !== undefined && VOLUME_TO_ML[to] !== undefined) {
    return (amount * VOLUME_TO_ML[from]) / VOLUME_TO_ML[to];
  }
  return null;
}

// Regional & spelling synonym canonicalizer so duplicates merge cleanly into one grocery row
export function canonicalizeIngredientName(rawName: string): string {
  let s = (rawName || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip common size / freshness / trivial modifiers that shouldn't split identical grocery items
  s = s
    .replace(/\b(?:small|medium|large|jumbo|fresh|whole|ripe|organic|raw|plain)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Singularize common plurals before synonym replacement
  const words = s.split(' ').filter(Boolean).map((w) => {
    if (w === 'tomatoes') return 'tomato';
    if (w === 'potatoes') return 'potato';
    if (w === 'chillies' || w === 'chilies' || w === 'chiles' || w === 'chilli' || w === 'chile') return 'chili';
    if (w === 'cloves') return 'clove';
    if (w === 'leaves') return 'leaf';
    if (w === 'berries') return 'berry';
    if (w === 'blueberries') return 'blueberry';
    if (w === 'strawberries') return 'strawberry';
    if (w === 'raspberries') return 'raspberry';
    if (w === 'blackberries') return 'blackberry';
    if (w === 'courgettes') return 'courgette';
    if (w === 'zucchinis' || w === 'zuchinni' || w === 'zuchinis' || w === 'zuchini' || w === 'zuccini' || w === 'zucini') return 'zucchini';
    if (w === 'capsicums') return 'capsicum';
    if (w === 'aubergines') return 'aubergine';
    if (w === 'scallions') return 'scallion';
    if (w === 'shallots') return 'shallot';
    if (w === 'onions') return 'onion';
    if (w === 'lemons') return 'lemon';
    if (w === 'limes') return 'lime';
    if (w === 'eggs') return 'egg';
    if (w === 'carrots') return 'carrot';
    if (w === 'cucumbers') return 'cucumber';
    if (w === 'mushrooms') return 'mushroom';
    if (w === 'olives') return 'olive';
    if (w === 'prawns') return 'prawn';
    if (w === 'chickpeas') return 'chickpea';
    if (w === 'lentils') return 'lentil';
    if (w === 'breadcrumbs' || w === 'panko') return 'breadcrumb';
    if (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us')) {
      return w.slice(0, -1);
    }
    return w;
  });
  s = words.join(' ').trim();

  // Multi-word and single-word regional/spelling synonyms
  s = s
    .replace(/\bcourgette\b/g, 'zucchini')
    .replace(/\baubergine\b/g, 'eggplant')
    .replace(/\b(?:spring onion|green onion)\b/g, 'scallion')
    .replace(/\brocket\b/g, 'arugula')
    .replace(/\byoghurt\b/g, 'yogurt')
    .replace(/\bprawn\b/g, 'shrimp')
    .replace(/\b(?:beef mince|minced beef)\b/g, 'ground beef')
    .replace(/\b(?:chicken mince|minced chicken)\b/g, 'ground chicken')
    .replace(/\b(?:pork mince|minced pork)\b/g, 'ground pork')
    .replace(/\b(?:turkey mince|minced turkey)\b/g, 'ground turkey')
    .replace(/\b(?:lamb mince|minced lamb)\b/g, 'ground lamb')
    .replace(/\b(?:cornflour|corn starch)\b/g, 'cornstarch')
    .replace(/\b(?:bicarbonate of soda|bicarb soda|bicarb)\b/g, 'baking soda')
    .replace(/\b(?:double cream|heavy whipping cream|whipping cream)\b/g, 'heavy cream')
    .replace(/\b(?:single cream|pouring cream)\b/g, 'light cream')
    .replace(/\b(?:caster sugar|superfine sugar|granulated sugar|white sugar)\b/g, 'sugar')
    .replace(/\b(?:icing sugar|confectioners sugar)\b/g, 'powdered sugar')
    .replace(/\b(?:all purpose flour|ap flour|plain flour)\b/g, 'all purpose flour')
    .replace(/\b(?:self raising flour|self rising flour)\b/g, 'self rising flour')
    .replace(/\brapeseed oil\b/g, 'canola oil')
    .replace(/\b(?:extra virgin olive oil|evoo)\b/g, 'olive oil')
    .replace(/\bgarbanzo bean\b/g, 'chickpea')
    .replace(/\bcos lettuce\b/g, 'romaine lettuce')
    .replace(/\bmangetout\b/g, 'snow pea')
    .replace(/\bpak choi\b/g, 'bok choy')
    .replace(/\bswede\b/g, 'rutabaga')
    .replace(/\bbread crumb\b/g, 'breadcrumb')
    .replace(/\bgarlic clove\b/g, 'garlic')
    .replace(/\bclove of garlic\b/g, 'garlic')
    .replace(/\bclove garlic\b/g, 'garlic');

  // Fresh coriander / coriander leaf -> cilantro (leave ground coriander / coriander seed untouched)
  if (!/\b(?:ground|seed|powder|dried)\b/.test(s)) {
    s = s.replace(/\bcoriander(?:\s+leaf)?\b/g, 'cilantro');
  }

  // Capsicums / sweet peppers / bare "pepper" -> bell pepper (never touch black/white/chili/cayenne/flake peppercorns!)
  const isNonBellPepper =
    /\b(?:black|white|pink|sichuan|szechuan|cracked|ground|lemon|cayenne|chili|jalapeno|serrano|habanero|ghost|poblano|chipotle|flake|peppercorn|corn)\b/.test(s);
  s = s.replace(/\b(?:capsicum|sweet pepper)\b/g, 'bell pepper');
  if (!isNonBellPepper) {
    s = s.replace(/\b(?:(red|yellow|orange|green)\s+)?pepper\b/g, (_, color) =>
      color ? `${color} bell pepper` : 'bell pepper'
    );
  }
  s = s.replace(/\bbell\s+bell\s+pepper\b/g, 'bell pepper');

  return s.replace(/\s+/g, ' ').trim();
}

// Normalize grocery item key for smart merging (groups synonyms + compatible unit families)
export function normalizeGroceryKey(name: string, unit: string): string {
  const cleanName = canonicalizeIngredientName(name);
  const unitFamily = getUnitFamily(unit);
  return `${cleanName}__${unitFamily}`;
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
