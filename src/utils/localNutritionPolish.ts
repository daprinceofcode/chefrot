import type { Aisle, Ingredient, NutritionInfo, RecipeDraft, RecipeStep } from '../types';
import { cleanRecipeTitle } from './captionLinks';
import {
  classifyAisle,
  detectStepDurationSeconds,
  makeId,
  suggestCoverKey,
} from './recipeEngine';

// Per-100g nutrition profile: [calories, proteinG, carbsG, fatG, fiberG]
type MacroTuple = [number, number, number, number, number];

interface NutritionEntry {
  re: RegExp;
  macros: MacroTuple;
  /** Grams per US cup (for volume conversions when density differs significantly from water) */
  gPerCup?: number;
  /** Grams per whole piece / count (when no volume/weight unit is specified) */
  gPerEach?: number;
}

// Ordered from most specific (multi-word) to most generic (single-word fallback)
const NUTRITION_DB: NutritionEntry[] = [
  // --- Oils & Fats ---
  { re: /\b(?:olive oil|extra virgin olive oil|vegetable oil|canola oil|avocado oil|sesame oil|coconut oil|sunflower oil|grapeseed oil|neutral oil|cooking oil|chili oil|chili crisp)\b/i, macros: [884, 0, 0, 100, 0], gPerCup: 216, gPerEach: 14 },
  { re: /\b(?:unsalted butter|salted butter|melted butter|butter|ghee|margarine)\b/i, macros: [717, 0.9, 0.1, 81, 0], gPerCup: 227, gPerEach: 14 },
  { re: /\b(?:mayo|mayonnaise|aioli)\b/i, macros: [680, 1, 0.6, 75, 0], gPerCup: 220, gPerEach: 14 },
  { re: /\b(?:tahini)\b/i, macros: [595, 17, 21, 54, 9], gPerCup: 240, gPerEach: 15 },
  { re: /\b(?:peanut butter|almond butter|cashew butter)\b/i, macros: [588, 25, 20, 50, 6], gPerCup: 256, gPerEach: 16 },
  { re: /\b(?:oil)\b/i, macros: [884, 0, 0, 100, 0], gPerCup: 216, gPerEach: 14 },

  // --- Broths / Stocks / Liquid Flavors (before meat keywords so "chicken broth" doesn't score as chicken!) ---
  { re: /\b(?:chicken broth|chicken stock|beef broth|beef stock|vegetable broth|vegetable stock|bone broth|dashi|broth|stock)\b/i, macros: [10, 1, 0.5, 0.2, 0], gPerCup: 240 },
  { re: /\b(?:chicken bouillon|beef bouillon|vegetable bouillon|bouillon)\b/i, macros: [160, 12, 20, 4, 0], gPerCup: 200 },
  { re: /\b(?:coconut milk)\b/i, macros: [197, 2, 2.8, 21, 0], gPerCup: 240 },
  { re: /\b(?:almond milk|oat milk|soy milk)\b/i, macros: [30, 1, 3, 1.5, 0.5], gPerCup: 240 },

  // --- Proteins ---
  { re: /\b(?:ground chicken|chicken mince|minced chicken)\b/i, macros: [143, 17.4, 0, 8.1, 0], gPerEach: 115 },
  { re: /\b(?:chicken breast|chicken breasts)\b/i, macros: [165, 31, 0, 3.6, 0], gPerEach: 175 },
  { re: /\b(?:chicken thigh|chicken thighs|chicken drumstick|chicken drumsticks|drumstick|drumsticks|chicken wing|chicken wings|wings)\b/i, macros: [209, 26, 0, 10.9, 0], gPerEach: 115 },
  { re: /\b(?:rotisserie chicken|chicken)\b/i, macros: [165, 29, 0, 4.5, 0], gPerEach: 140 },
  { re: /\b(?:ground turkey|turkey mince|turkey)\b/i, macros: [170, 20, 0, 9.4, 0], gPerEach: 140 },
  { re: /\b(?:lean beef mince|lean ground beef|93\/7 ground beef|90\/10 ground beef)\b/i, macros: [176, 20, 0, 10, 0], gPerEach: 120 },
  { re: /\b(?:beef mince|ground beef|minced beef)\b/i, macros: [215, 18.5, 0, 15, 0], gPerEach: 120 },
  { re: /\b(?:steak|ribeye|sirloin|flank steak|brisket|chuck roast|beef)\b/i, macros: [230, 25, 0, 14, 0], gPerEach: 170 },
  { re: /\b(?:lamb|ground lamb|lamb mince)\b/i, macros: [250, 22, 0, 17, 0], gPerEach: 140 },
  { re: /\b(?:bacon|pancetta|prosciutto)\b/i, macros: [417, 26, 1.4, 33, 0], gPerEach: 15 },
  { re: /\b(?:sausage|chorizo|italian sausage)\b/i, macros: [301, 16, 2, 25, 0], gPerEach: 85 },
  { re: /\b(?:pork belly)\b/i, macros: [420, 12, 0, 40, 0], gPerEach: 120 },
  { re: /\b(?:pork chop|pork shoulder|ground pork|pork|ham)\b/i, macros: [220, 24, 0, 13, 0], gPerEach: 140 },
  { re: /\b(?:salmon)\b/i, macros: [208, 20, 0, 13, 0], gPerEach: 150 },
  { re: /\b(?:shrimp|prawns?|prawn)\b/i, macros: [99, 24, 0.2, 0.3, 0], gPerEach: 15 },
  { re: /\b(?:tuna)\b/i, macros: [132, 28, 0, 1.3, 0], gPerEach: 140 },
  { re: /\b(?:cod|tilapia|halibut|haddock|sea bass|white fish|fish|trout|mackerel)\b/i, macros: [110, 22, 0, 2, 0], gPerEach: 150 },
  { re: /\b(?:egg white|egg whites)\b/i, macros: [52, 11, 0.7, 0.2, 0], gPerCup: 243, gPerEach: 33 },
  { re: /\b(?:egg yolk|egg yolks)\b/i, macros: [322, 16, 3.6, 27, 0], gPerEach: 17 },
  { re: /\b(?:eggs?|egg)\b/i, macros: [143, 12.6, 0.7, 9.5, 0], gPerEach: 50 },
  { re: /\b(?:tofu|tempeh)\b/i, macros: [115, 12, 2.5, 6, 1.2], gPerCup: 250, gPerEach: 200 },
  { re: /\b(?:edamame)\b/i, macros: [122, 11, 9, 5, 5], gPerCup: 155 },
  { re: /\b(?:chickpeas?|garbanzo|lentils?|black beans?|kidney beans?|pinto beans?|white beans?|cannellini beans?|beans?)\b/i, macros: [130, 8.5, 22, 0.8, 7.5], gPerCup: 175 },

  // --- Dairy & Eggs ---
  { re: /\b(?:greek yogurt|greek yoghurt)\b/i, macros: [97, 9, 3.6, 5, 0], gPerCup: 245, gPerEach: 15 },
  { re: /\b(?:garlic yogh?urt dressing|yogh?urt dressing)\b/i, macros: [110, 7, 5, 6, 0.2], gPerCup: 240, gPerEach: 15 },
  { re: /\b(?:yogurt|yoghurt)\b/i, macros: [61, 3.5, 4.7, 3.3, 0], gPerCup: 245 },
  { re: /\b(?:heavy cream|heavy whipping cream|double cream|whipping cream)\b/i, macros: [340, 2.1, 2.8, 36, 0], gPerCup: 238 },
  { re: /\b(?:sour cream|creme fraiche)\b/i, macros: [198, 2.4, 4.6, 19, 0], gPerCup: 230 },
  { re: /\b(?:cream cheese|mascarpone)\b/i, macros: [342, 6, 4.1, 34, 0], gPerCup: 232 },
  { re: /\b(?:parmesan|pecorino)\b/i, macros: [420, 38, 3.2, 28, 0], gPerCup: 100 },
  { re: /\b(?:feta|goat cheese)\b/i, macros: [264, 14, 4, 21, 0], gPerCup: 150 },
  { re: /\b(?:ricotta|cottage cheese)\b/i, macros: [135, 11, 3.4, 8, 0], gPerCup: 240 },
  { re: /\b(?:mozzarella|cheddar|gruyere|monterey jack|swiss cheese|halloumi|cheese)\b/i, macros: [330, 23, 2, 25, 0], gPerCup: 113, gPerEach: 28 },
  { re: /\b(?:half[- ]and[- ]half|buttermilk|milk)\b/i, macros: [55, 3.3, 4.8, 2.5, 0], gPerCup: 244 },

  // --- Grains, Pasta & Bakery ---
  { re: /\b(?:flatbreads?|lavash)\b/i, macros: [275, 9, 50, 4.5, 2.5], gPerEach: 65 },
  { re: /\b(?:pita|naan)\b/i, macros: [275, 9, 55, 2.5, 2.2], gPerEach: 60 },
  { re: /\b(?:tortillas?|wraps?)\b/i, macros: [300, 8, 50, 7, 2.8], gPerEach: 45 },
  { re: /\b(?:panko|breadcrumbs?|bread crumbs?)\b/i, macros: [395, 13, 72, 5.3, 4.5], gPerCup: 108 },
  { re: /\b(?:sourdough|baguette|bread|buns?|toast)\b/i, macros: [265, 9, 49, 3.2, 2.7], gPerEach: 35 },
  { re: /\b(?:pasta|spaghetti|rigatoni|penne|fettuccine|linguine|macaroni|orzo|lasagna|noodles?|ramen|udon|soba|vermicelli)\b/i, macros: [357, 13, 71, 1.5, 3.2], gPerCup: 100 },
  { re: /\b(?:jasmine|basmati|white rice|brown rice|arborio|rice)\b/i, macros: [360, 7, 79, 0.7, 1.5], gPerCup: 185 },
  { re: /\b(?:quinoa|couscous|farro)\b/i, macros: [368, 13, 68, 4, 5], gPerCup: 170 },
  { re: /\b(?:oats?|rolled oats?)\b/i, macros: [389, 17, 66, 7, 10.6], gPerCup: 85 },
  { re: /\b(?:all[- ]purpose flour|bread flour|whole wheat flour|almond flour|flour)\b/i, macros: [364, 10, 76, 1, 2.7], gPerCup: 120 },
  { re: /\b(?:corn\s*starch|cornstarch|potato starch|tapioca)\b/i, macros: [381, 0.3, 91, 0.1, 0.9], gPerCup: 128 },

  // --- Produce ---
  { re: /\b(?:lemon juice|lime juice|juice of (?:\d+(?:\/\d+)?|\d*\.\d+)?\s*(?:lemon|lime))\b/i, macros: [22, 0.4, 6.9, 0.2, 0.3], gPerCup: 244, gPerEach: 30 },
  { re: /\b(?:lemons?|lemon|limes?|lime)\b/i, macros: [29, 1.1, 9.3, 0.3, 2.8], gPerCup: 212, gPerEach: 60 },
  { re: /\b(?:orange juice)\b/i, macros: [45, 0.7, 10.4, 0.2, 0.2], gPerCup: 248 },
  { re: /\b(?:oranges?|orange)\b/i, macros: [47, 0.9, 12, 0.1, 2.4], gPerEach: 130 },
  { re: /\b(?:avocados?|avocado)\b/i, macros: [160, 2, 8.5, 14.7, 6.7], gPerCup: 150, gPerEach: 150 },
  { re: /\b(?:sweet potatoes?|sweet potato)\b/i, macros: [86, 1.6, 20, 0.1, 3], gPerCup: 133, gPerEach: 150 },
  { re: /\b(?:potatoes?|potato)\b/i, macros: [77, 2, 17, 0.1, 2.2], gPerCup: 150, gPerEach: 170 },
  { re: /\b(?:garlic cloves?|cloves? garlic|garlic)\b/i, macros: [149, 6.4, 33, 0.5, 2.1], gPerCup: 136, gPerEach: 4 },
  { re: /\b(?:ginger)\b/i, macros: [80, 1.8, 18, 0.8, 2], gPerCup: 96, gPerEach: 12 },
  { re: /\b(?:green onions?|spring onions?|scallions?|chives?)\b/i, macros: [32, 1.8, 7.3, 0.2, 2.6], gPerCup: 100, gPerEach: 15 },
  { re: /\b(?:yellow onion|red onion|white onion|onions?|onion|shallots?|shallot)\b/i, macros: [40, 1.1, 9.3, 0.1, 1.7], gPerCup: 160, gPerEach: 150 },
  { re: /\b(?:bell peppers?|red bell pepper|green bell pepper|yellow bell pepper|capsicum)\b/i, macros: [31, 1, 6, 0.3, 2.1], gPerCup: 149, gPerEach: 120 },
  { re: /\b(?:red chili|green chili|red chilli|green chilli|jalapenos?|serrano|chili|chilli|chile)\b/i, macros: [40, 1.9, 8.8, 0.4, 1.5], gPerCup: 150, gPerEach: 18 },
  { re: /\b(?:cherry tomatoes?|grape tomatoes?|tomatoes?|tomato)\b/i, macros: [18, 0.9, 3.9, 0.2, 1.2], gPerCup: 150, gPerEach: 125 },
  { re: /\b(?:english cucumber|cucumbers?|cucumber)\b/i, macros: [15, 0.7, 3.6, 0.1, 0.5], gPerCup: 120, gPerEach: 220 },
  { re: /\b(?:courgettes?|courgette|zucchini)\b/i, macros: [17, 1.2, 3.1, 0.3, 1], gPerCup: 124, gPerEach: 180 },
  { re: /\b(?:eggplants?|aubergine)\b/i, macros: [25, 1, 6, 0.2, 3], gPerCup: 82, gPerEach: 300 },
  { re: /\b(?:cauliflower)\b/i, macros: [25, 1.9, 5, 0.3, 2], gPerCup: 107, gPerEach: 580 },
  { re: /\b(?:broccoli)\b/i, macros: [34, 2.8, 7, 0.4, 2.6], gPerCup: 91, gPerEach: 300 },
  { re: /\b(?:carrots?|carrot)\b/i, macros: [41, 0.9, 10, 0.2, 2.8], gPerCup: 128, gPerEach: 61 },
  { re: /\b(?:celery)\b/i, macros: [16, 0.7, 3, 0.2, 1.6], gPerCup: 101, gPerEach: 40 },
  { re: /\b(?:mushrooms?|mushroom)\b/i, macros: [22, 3.1, 3.3, 0.3, 1], gPerCup: 70, gPerEach: 18 },
  { re: /\b(?:kale)\b/i, macros: [49, 4.3, 9, 0.9, 3.6], gPerCup: 67, gPerEach: 70 },
  { re: /\b(?:spinach|arugula|lettuce|cabbage|bok choy|greens)\b/i, macros: [23, 2.5, 3.6, 0.3, 2.2], gPerCup: 45, gPerEach: 60 },
  { re: /\b(?:corn)\b/i, macros: [86, 3.3, 19, 1.4, 2], gPerCup: 145, gPerEach: 90 },
  { re: /\b(?:peas?|snap peas?|green beans?)\b/i, macros: [81, 5.4, 14, 0.4, 5], gPerCup: 145 },
  { re: /\b(?:asparagus)\b/i, macros: [20, 2.2, 3.9, 0.1, 2.1], gPerCup: 134, gPerEach: 16 },
  { re: /\b(?:fresh parsley|parsley|cilantro|fresh dill|dill|basil|fresh mint|mint|rosemary|thyme|oregano|sage|herbs?)\b/i, macros: [36, 3, 6.3, 0.8, 3.3], gPerCup: 48, gPerEach: 15 },
  { re: /\b(?:bananas?|banana)\b/i, macros: [89, 1.1, 23, 0.3, 2.6], gPerEach: 118 },
  { re: /\b(?:apples?|apple|pears?|pear)\b/i, macros: [52, 0.3, 14, 0.2, 2.4], gPerEach: 180 },
  { re: /\b(?:blueberries?|strawberries?|raspberries?|blackberries?|berries)\b/i, macros: [48, 0.8, 12, 0.3, 3.2], gPerCup: 145 },

  // --- Pantry, Sauces, Sweeteners, Nuts & Olives ---
  { re: /\b(?:honey|maple syrup|agave)\b/i, macros: [304, 0.3, 82, 0, 0.2], gPerCup: 340, gPerEach: 21 },
  { re: /\b(?:brown sugar|powdered sugar|caster sugar|icing sugar|sugar)\b/i, macros: [387, 0, 100, 0, 0], gPerCup: 200, gPerEach: 12 },
  { re: /\b(?:soy sauce|tamari)\b/i, macros: [53, 8, 5, 0.1, 0.8], gPerCup: 255, gPerEach: 16 },
  { re: /\b(?:oyster sauce|hoisin|teriyaki)\b/i, macros: [120, 1.5, 27, 0.3, 0.5], gPerCup: 280, gPerEach: 18 },
  { re: /\b(?:gochujang|sambal|sriracha|harissa|hot sauce)\b/i, macros: [95, 2, 18, 1.5, 2.5], gPerCup: 240, gPerEach: 16 },
  { re: /\b(?:worcestershire|fish sauce)\b/i, macros: [78, 5, 11, 0, 0], gPerCup: 270, gPerEach: 16 },
  { re: /\b(?:rice vinegar|black vinegar|apple cider vinegar|balsamic|vinegar)\b/i, macros: [22, 0, 1, 0, 0], gPerCup: 240, gPerEach: 15 },
  { re: /\b(?:tomato paste)\b/i, macros: [82, 4.3, 19, 0.5, 4.1], gPerCup: 262, gPerEach: 16 },
  { re: /\b(?:canned tomato|crushed tomato|diced tomato|tomato sauce)\b/i, macros: [32, 1.6, 7.3, 0.2, 1.5], gPerCup: 240 },
  { re: /\b(?:miso)\b/i, macros: [199, 12, 26, 6, 5.4], gPerCup: 275, gPerEach: 17 },
  { re: /\b(?:mustard|dijon)\b/i, macros: [66, 4.4, 5.3, 4, 3.3], gPerCup: 249, gPerEach: 15 },
  { re: /\b(?:ketchup)\b/i, macros: [112, 1.3, 27, 0.1, 0.3], gPerCup: 240, gPerEach: 17 },
  { re: /\b(?:black olives?|green olives?|kalamata olives?|olives?|olive)\b/i, macros: [115, 0.8, 6.3, 10.7, 3.2], gPerCup: 135, gPerEach: 4 },
  { re: /\b(?:capers?)\b/i, macros: [23, 2.4, 5, 0.9, 3.2], gPerCup: 135, gPerEach: 2 },
  { re: /\b(?:walnuts?|almonds?|pecans?|cashews?|peanuts?|pistachios?|pine nuts?|sesame seeds?|seeds?|nuts?)\b/i, macros: [590, 18, 17, 52, 8], gPerCup: 130, gPerEach: 10 },
  { re: /\b(?:chocolate chips?|dark chocolate|chocolate)\b/i, macros: [535, 5, 60, 31, 7], gPerCup: 170 },
  { re: /\b(?:cocoa powder|cocoa)\b/i, macros: [228, 20, 58, 14, 33], gPerCup: 86 },
  { re: /\b(?:shaoxing|mirin|cooking wine|wine)\b/i, macros: [85, 0.1, 3, 0, 0], gPerCup: 240 },
  { re: /\b(?:water|ice)\b/i, macros: [0, 0, 0, 0, 0], gPerCup: 240 },

  // --- Dry Spices & Seasonings (small tsp weight so they never inflate calories) ---
  { re: /\b(?:garlic powder|onion powder|ginger powder|smoked paprika|paprika|cumin|turmeric|cinnamon|nutmeg|cardamom|coriander|curry powder|garam masala|ras el hanout|five spice|italian seasoning|chili powder|cayenne|chili flakes?|red pepper flakes?|baking powder|baking soda|vanilla)\b/i, macros: [290, 10, 55, 7, 15], gPerCup: 110 },
  { re: /\b(?:sea salt|kosher salt|table salt|salt|black pepper|white pepper|peppercorns?|pepper|msg)\b/i, macros: [10, 0.5, 2, 0.1, 0.5], gPerCup: 280 },
];

function lookupNutrition(item: string): NutritionEntry | null {
  // Strip parenthetical sub-ingredient notes (e.g. "garlic yoghurt dressing (Greek yoghurt, ...)")
  // so we match the main ingredient without double-counting notes inside parentheses.
  const withoutParens = item.replace(/\([^)]*\)/g, '').trim();
  const candidates = withoutParens && withoutParens !== item ? [withoutParens, item] : [item];
  for (const text of candidates) {
    const lower = text.toLowerCase();
    for (const entry of NUTRITION_DB) {
      if (entry.re.test(lower)) return entry;
    }
  }
  return null;
}

function estimateGrams(ing: Ingredient, entry: NutritionEntry): number {
  const unit = (ing.unit || '').toLowerCase().replace(/\.$/, '').trim();
  const itemLower = (ing.item || '').toLowerCase();
  const hasAmount = typeof ing.amount === 'number' && Number.isFinite(ing.amount) && ing.amount > 0;

  // Handle "Juice of 1/2 lemon" / "Juice of 1 lime"
  if (/juice of/i.test(itemLower) && /\b(?:lemon|lime)\b/i.test(itemLower)) {
    const amt = hasAmount ? (ing.amount as number) : 1;
    return amt * 30;
  }

  // Handle unmeasured pantry/seasoning items ("salt to taste") gently
  if (!hasAmount) {
    if (/\b(?:salt|pepper|spices?|seasoning|herbs?)\b/i.test(itemLower)) return 1;
    if (/\b(?:oil|butter)\b/i.test(itemLower)) return 7;
    return 0;
  }

  const amt = ing.amount as number;

  // Weight units (exact)
  if (unit === 'g' || unit === 'gram' || unit === 'grams') return amt;
  if (unit === 'kg' || unit === 'kilogram' || unit === 'kilograms') return amt * 1000;
  if (unit === 'mg') return amt / 1000;
  if (unit === 'oz' || unit === 'ounce' || unit === 'ounces') return amt * 28.35;
  if (unit === 'lb' || unit === 'lbs' || unit === 'pound' || unit === 'pounds') return amt * 453.6;

  // Volume units (ingredient-aware density via gPerCup)
  const gPerCup = entry.gPerCup ?? 240;
  if (unit === 'cup' || unit === 'cups' || unit === 'c') return amt * gPerCup;
  if (unit === 'tbsp' || unit === 'tbs' || unit === 'tablespoon' || unit === 'tablespoons') return amt * (gPerCup / 16);
  if (unit === 'tsp' || unit === 'teaspoon' || unit === 'teaspoons') return amt * (gPerCup / 48);
  if (unit === 'ml' || unit === 'milliliter' || unit === 'milliliters') return amt * (gPerCup / 240);
  if (unit === 'l' || unit === 'liter' || unit === 'liters') return amt * 1000 * (gPerCup / 240);
  if (unit === 'fl oz') return amt * 30 * (gPerCup / 240);

  // Small cooking approximations
  if (unit === 'pinch' || unit === 'pinches' || unit === 'dash' || unit === 'dashes') return amt * 0.5;
  if (unit === 'splash') return amt * 10;
  if (unit === 'clove' || unit === 'cloves') return amt * 4;
  if (unit === 'can' || unit === 'cans') return amt * 400;
  if (unit === 'jar' || unit === 'jars') return amt * 250;
  if (unit === 'stick' || unit === 'sticks') return amt * 113;
  if (unit === 'slice' || unit === 'slices') return amt * (entry.gPerEach && entry.gPerEach <= 40 ? entry.gPerEach : 28);
  if (unit === 'sprig' || unit === 'sprigs') return amt * 2;
  if (unit === 'stalk' || unit === 'stalks') return amt * 40;
  if (unit === 'bunch' || unit === 'bunches') return amt * 30;
  if (unit === 'handful' || unit === 'handfuls') return amt * 25;
  if (unit === 'heap' || unit === 'heaps') return amt * (entry.gPerEach ?? 70);
  if (unit === 'pack' || unit === 'packet' || unit === 'package') return amt * 250;

  // Size / count words
  const baseEach = entry.gPerEach ?? 80;
  if (unit === 'small') return amt * baseEach * 0.75;
  if (unit === 'large' || unit === 'jumbo') return amt * baseEach * 1.3;
  if (unit === 'medium' || unit === 'whole' || unit === 'each' || unit === 'piece' || unit === 'pieces' || unit === '') {
    return amt * baseEach;
  }

  return amt * baseEach;
}

export function estimateRecipeNutrition(
  ingredients: Ingredient[],
  baseServings = 4
): { nutrition: NutritionInfo; matchedCount: number; totalCount: number } {
  let calories = 0;
  let proteinG = 0;
  let carbsG = 0;
  let fatG = 0;
  let fiberG = 0;
  let matchedCount = 0;

  for (const ing of ingredients) {
    if (!ing.item || !ing.item.trim()) continue;
    const entry = lookupNutrition(ing.item);
    if (!entry) continue;
    const grams = estimateGrams(ing, entry);
    if (grams <= 0) {
      matchedCount += 1;
      continue;
    }
    const factor = grams / 100;
    calories += entry.macros[0] * factor;
    proteinG += entry.macros[1] * factor;
    carbsG += entry.macros[2] * factor;
    fatG += entry.macros[3] * factor;
    fiberG += entry.macros[4] * factor;
    matchedCount += 1;
  }

  const servings = Number.isFinite(baseServings) && baseServings > 0 ? baseServings : 4;
  return {
    nutrition: {
      calories: Math.round(calories / servings / 5) * 5,
      proteinG: Math.round(proteinG / servings),
      carbsG: Math.round(carbsG / servings),
      fatG: Math.round(fatG / servings),
      fiberG: Math.round(fiberG / servings),
    },
    matchedCount,
    totalCount: ingredients.filter((i) => i.item && i.item.trim()).length,
  };
}

// --- Local Deterministic Text Polish ---
const SMALL_TITLE_WORDS = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);

function smartTitleCase(raw: string): string {
  const cleaned = cleanRecipeTitle(raw) || raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const isAllCaps = cleaned === cleaned.toUpperCase() && /[A-Z]{4,}/.test(cleaned);
  const isAllLower = cleaned === cleaned.toLowerCase() && /[a-z]{4,}/.test(cleaned);
  if (!isAllCaps && !isAllLower) return cleaned;

  return cleaned
    .toLowerCase()
    .split(/\s+/)
    .map((word, idx) => {
      if (idx > 0 && SMALL_TITLE_WORDS.has(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

function normalizeUnitClean(rawUnit: string): string {
  const u = (rawUnit || '').toLowerCase().replace(/\.$/, '').trim();
  const map: Record<string, string> = {
    tablespoon: 'tbsp',
    tablespoons: 'tbsp',
    tbs: 'tbsp',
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
    c: 'cup',
  };
  return map[u] || rawUnit.trim().toLowerCase();
}

function tidyIngredient(ing: Ingredient): Ingredient {
  const item = (ing.item || '')
    .replace(/^[\s•·\-–—*◦▪✓✔□☐]+/, '')
    .replace(/[\s,;|!]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  const prepNote = (ing.prepNote || '')
    .replace(/^[\s,;]+|[\s,;]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const unit = normalizeUnitClean(ing.unit || '');
  const aisle: Aisle = classifyAisle(item) !== 'Other' ? classifyAisle(item) : ing.aisle || 'Other';
  return {
    id: ing.id || makeId('ing'),
    amount: typeof ing.amount === 'number' && Number.isFinite(ing.amount) && ing.amount > 0 ? ing.amount : null,
    unit,
    item,
    prepNote,
    aisle,
  };
}

function dedupeIngredients(items: Ingredient[]): Ingredient[] {
  const out: Ingredient[] = [];
  const exactSeen = new Set<string>();
  const measuredKeys = new Set(
    items
      .filter((i) => i.amount !== null)
      .map((i) => i.item.toLowerCase().trim())
  );

  for (const ing of items) {
    if (!ing.item) continue;
    const itemKey = ing.item.toLowerCase().trim();
    // Drop unmeasured duplicate if a measured version exists
    if (ing.amount === null && measuredKeys.has(itemKey)) continue;
    const exactKey = `${ing.amount ?? ''}|${ing.unit.toLowerCase()}|${itemKey}|${(ing.prepNote || '').toLowerCase()}`;
    if (exactSeen.has(exactKey)) continue;
    exactSeen.add(exactKey);
    out.push(ing);
  }
  return out;
}

function tidyStepText(raw: string): string {
  let s = (raw || '')
    .replace(/^(?:step\s*\d+[:.)\-]?\s*|\d+[.)]\s*|[•·\-–—*◦▪]+\s*)/i, '')
    .replace(/\s+#[a-zA-Z0-9_]+/g, '')
    .replace(/\s+(?:enjoy\s*[:;)]*!?\s*)$/i, '')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([,;:!?])([A-Za-z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  s = s.charAt(0).toUpperCase() + s.slice(1);
  if (!/[.!?]$/.test(s)) s += '.';
  return s;
}

function tidyDescription(raw: string): string {
  let s = (raw || '')
    .replace(/\s+#[a-zA-Z0-9_]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  s = s.charAt(0).toUpperCase() + s.slice(1);
  if (!/[.!?]$/.test(s)) s += '.';
  return s.slice(0, 500);
}

export interface LocalPolishResult {
  draft: Partial<RecipeDraft>;
  nutrition: NutritionInfo;
  matchedCount: number;
  totalCount: number;
}

export function polishRecipeLocally(input: {
  title?: string;
  description?: string;
  prepMinutes?: number;
  cookMinutes?: number;
  baseServings?: number;
  notes?: string;
  tags?: string[];
  ingredients: Ingredient[];
  steps: RecipeStep[];
}): LocalPolishResult {
  const baseServings =
    typeof input.baseServings === 'number' && input.baseServings > 0 ? input.baseServings : 4;

  const title = smartTitleCase(input.title || '') || 'Untitled Recipe';
  const description = tidyDescription(input.description || '');
  const ingredients = dedupeIngredients((input.ingredients || []).map(tidyIngredient));

  const seenSteps = new Set<string>();
  const steps: RecipeStep[] = [];
  for (const s of input.steps || []) {
    const text = tidyStepText(s.text || '');
    if (text.length < 4) continue;
    const key = text.toLowerCase();
    if (seenSteps.has(key)) continue;
    seenSteps.add(key);
    steps.push({
      order: steps.length + 1,
      text,
      durationSeconds:
        typeof s.durationSeconds === 'number' && s.durationSeconds > 0
          ? s.durationSeconds
          : detectStepDurationSeconds(text),
    });
  }

  // Estimate cookMinutes from detected step timers only if missing
  let cookMinutes = input.cookMinutes;
  if ((!cookMinutes || cookMinutes <= 0) && steps.length > 0) {
    const totalTimerSec = steps.reduce((sum, s) => sum + (s.durationSeconds || 0), 0);
    const estMins = Math.round(totalTimerSec / 60);
    if (estMins >= 2 && estMins <= 360) {
      cookMinutes = estMins;
    }
  }

  const { nutrition, matchedCount, totalCount } = estimateRecipeNutrition(ingredients, baseServings);

  // Merge inferred helpful tags without losing user tags
  const tagSet = new Set((input.tags || []).map((t) => t.trim()).filter(Boolean));
  const totalMins = (input.prepMinutes ?? 0) + (cookMinutes ?? 0);
  if (totalMins > 0 && totalMins <= 30) tagSet.add('Quick');
  if ((nutrition.proteinG ?? 0) >= 25) tagSet.add('High Protein');
  if ((nutrition.fiberG ?? 0) >= 7) tagSet.add('High Fiber');
  const tags = Array.from(tagSet).slice(0, 8);

  const notes = (input.notes || '').replace(/\s+/g, ' ').trim();

  return {
    draft: {
      title,
      description,
      prepMinutes: input.prepMinutes,
      cookMinutes,
      baseServings,
      ingredients,
      steps,
      nutrition,
      tags,
      notes,
      coverImageKey: suggestCoverKey(title, ingredients, tags, steps, description),
    },
    nutrition,
    matchedCount,
    totalCount,
  };
}
