export type Aisle =
  | 'Produce'
  | 'Dairy & Eggs'
  | 'Protein'
  | 'Pantry'
  | 'Spices & Herbs'
  | 'Bakery & Grains'
  | 'Other';

export const AISLES: Aisle[] = [
  'Produce',
  'Dairy & Eggs',
  'Protein',
  'Bakery & Grains',
  'Pantry',
  'Spices & Herbs',
  'Other',
];

export type ExtractionSource = 'caption' | 'blog' | 'ocr' | 'ai-polished' | 'manual';
export type MealSlot = 'breakfast' | 'lunch' | 'dinner';
export type UnitSystem = 'us' | 'metric';
export type AccentColor = 'terracotta' | 'salt' | 'ochre' | 'sage';

export interface Ingredient {
  id: string;
  amount: number | null;
  unit: string;
  item: string;
  prepNote?: string;
  aisle: Aisle;
}

export interface RecipeStep {
  order: number;
  text: string;
  durationSeconds?: number;
}

export interface NutritionInfo {
  calories?: number;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
  fiberG?: number;
}

export interface Recipe {
  id: string;
  ownerId: string;
  title: string;
  description?: string;
  sourceUrl?: string;
  creatorHandle?: string;
  extractionSource: ExtractionSource;
  coverImageKey?: string;
  prepMinutes?: number;
  cookMinutes?: number;
  baseServings: number;
  ingredients: Ingredient[];
  steps: RecipeStep[];
  nutrition?: NutritionInfo;
  tags: string[];
  collectionIds: string[];
  isFavorite: boolean;
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RecipeDraft {
  id?: string;
  title: string;
  description: string;
  sourceUrl: string;
  creatorHandle: string;
  extractionSource: ExtractionSource;
  coverImageKey: string;
  prepMinutes: number | undefined;
  cookMinutes: number | undefined;
  baseServings: number;
  ingredients: Ingredient[];
  steps: RecipeStep[];
  nutrition: NutritionInfo | undefined;
  tags: string[];
  collectionIds: string[];
  isFavorite: boolean;
  notes: string;
}

export interface Collection {
  id: string;
  ownerId: string;
  name: string;
  description?: string;
  accent: AccentColor;
  sortOrder: number;
  createdAt?: unknown;
}

export interface MealPlanEntry {
  id: string;
  ownerId: string;
  dateKey: string; // YYYY-MM-DD
  slot: MealSlot;
  recipeId: string;
  recipeTitle: string;
  servings: number;
  createdAt?: unknown;
}

export interface GroceryItem {
  id: string;
  ownerId: string;
  name: string;
  amount?: number;
  unit?: string;
  aisle: Aisle;
  checked: boolean;
  sourceRecipeIds: string[];
  sourceRecipeTitles: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ActiveTimer {
  id: string;
  label: string;
  totalSeconds: number;
  remainingSeconds: number;
  running: boolean;
  done: boolean;
}

export const ROOT_ADMIN_EMAIL = 'jaccossetty@gmail.com';

export interface AllowedUser {
  id: string;
  email: string;
  addedByUid: string;
  addedByEmail: string;
  note?: string;
  createdAt?: unknown;
}

export type ImportReportStatus = 'open' | 'resolved';
export type ImportReportMode = 'link' | 'ocr' | 'preview';

export interface ImportReport {
  id: string;
  reporterUid: string;
  reporterEmail: string;
  sourceUrl?: string;
  description: string;
  importMode: ImportReportMode;
  recipeTitle?: string;
  captionSnippet?: string;
  status: ImportReportStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}
