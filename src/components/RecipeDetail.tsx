import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CalendarPlus,
  Check,
  Edit3,
  ExternalLink,
  Heart,
  Minus,
  Play,
  Plus,
  ShoppingBasket,
  Timer,
  Trash2,
} from 'lucide-react';
import type { Collection, MealSlot, Recipe, UnitSystem } from '../types';
import {
  convertIngredientDisplay,
  convertStepTemperatures,
  formatTimerSeconds,
  getIngredientEmoji,
  playTimerChime,
  toDateKey,
} from '../utils/recipeEngine';
import { CookMode } from './CookMode';
import { RecipeCover, WavyDivider } from './Doodles';

interface RecipeDetailProps {
  recipe: Recipe;
  collections: Collection[];
  unitSystem: UnitSystem;
  onChangeUnitSystem: (u: UnitSystem) => void;
  onBack: () => void;
  onToggleFavorite: (recipe: Recipe) => void;
  onEdit: (recipe: Recipe) => void;
  onDelete: (recipe: Recipe) => void;
  onAddToGroceries: (recipe: Recipe, scale: number) => Promise<void>;
  onAddToMealPlan: (recipe: Recipe, dateKey: string, slot: MealSlot, servings: number) => Promise<void>;
}

const SOURCE_LABELS: Record<Recipe['extractionSource'], string> = {
  caption: 'From caption',
  blog: 'From blog link',
  ocr: 'From video OCR',
  'ai-polished': 'AI polished',
  manual: 'Written manually',
};

export const RecipeDetail: React.FC<RecipeDetailProps> = ({
  recipe,
  collections,
  unitSystem,
  onChangeUnitSystem,
  onBack,
  onToggleFavorite,
  onEdit,
  onDelete,
  onAddToGroceries,
  onAddToMealPlan,
}) => {
  const [servings, setServings] = useState(recipe.baseServings || 4);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [cookModeOpen, setCookModeOpen] = useState(false);
  const [showPlanPicker, setShowPlanPicker] = useState(false);
  const [planDate, setPlanDate] = useState(() => toDateKey(new Date()));
  const [planSlot, setPlanSlot] = useState<MealSlot>('dinner');
  const [addingGroceries, setAddingGroceries] = useState(false);
  const [inlineTimer, setInlineTimer] = useState<{ label: string; remaining: number; running: boolean } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setServings(recipe.baseServings || 4);
    setCheckedIds(new Set());
    setConfirmDelete(false);
  }, [recipe.id, recipe.baseServings]);

  useEffect(() => {
    if (!inlineTimer || !inlineTimer.running) return;
    const id = window.setInterval(() => {
      setInlineTimer((prev) => {
        if (!prev || !prev.running) return prev;
        if (prev.remaining <= 1) {
          playTimerChime();
          return { ...prev, remaining: 0, running: false };
        }
        return { ...prev, remaining: prev.remaining - 1 };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [inlineTimer?.running]);

  const scale = recipe.baseServings > 0 ? servings / recipe.baseServings : 1;
  const totalMins = (recipe.prepMinutes || 0) + (recipe.cookMinutes || 0);

  const toggleChecked = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleGroceryClick = async () => {
    setAddingGroceries(true);
    try {
      await onAddToGroceries(recipe, scale);
    } finally {
      setAddingGroceries(false);
    }
  };

  const matchedCollections = collections.filter((c) => recipe.collectionIds.includes(c.id));

  return (
    <div className="max-w-5xl mx-auto px-4 md:px-8 pb-28 md:pb-16 pt-4">
      {/* Top action row */}
      <div className="flex items-center justify-between gap-3 mb-5">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink hover:text-terracotta min-h-[44px] px-2 -ml-2 rounded-xl"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to cookbook
        </button>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => onToggleFavorite(recipe)}
            aria-label={recipe.isFavorite ? 'Remove favorite' : 'Mark as favorite'}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-linen transition-colors"
          >
            <Heart
              className={`w-5 h-5 ${recipe.isFavorite ? 'fill-terracotta text-terracotta' : 'text-ink'}`}
            />
          </button>
          <button
            onClick={() => onEdit(recipe)}
            aria-label="Edit recipe"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-linen text-ink"
          >
            <Edit3 className="w-5 h-5" />
          </button>
          {confirmDelete ? (
            <button
              onClick={() => onDelete(recipe)}
              className="min-h-[40px] px-3 rounded-xl bg-terracotta text-cream text-xs font-semibold"
            >
              Confirm delete
            </button>
          ) : (
            <button
              onClick={() => setConfirmDelete(true)}
              aria-label="Delete recipe"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-linen text-walnut hover:text-terracotta"
            >
              <Trash2 className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* Hero split: Artwork + editorial title */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch mb-8">
        <div className="lg:col-span-6">
          <RecipeCover
            coverImageKey={recipe.coverImageKey}
            title={recipe.title}
            className="w-full aspect-[4/3] lg:h-full rounded-3xl border-[1.5px] border-ink/15 shadow-sm"
          />
        </div>
        <div className="lg:col-span-6 flex flex-col justify-center">
          <p className="text-xs text-walnut font-medium mb-2 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>{SOURCE_LABELS[recipe.extractionSource]}</span>
            {recipe.creatorHandle && (
              <>
                <span aria-hidden="true">·</span>
                <span>{recipe.creatorHandle}</span>
              </>
            )}
            {totalMins > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{totalMins} min total</span>
              </>
            )}
            {matchedCollections.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-terracotta font-semibold">{matchedCollections[0].name}</span>
              </>
            )}
          </p>

          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-semibold text-ink leading-[1.1] tracking-tight">
            {recipe.title}
          </h1>

          {recipe.description && (
            <p className="text-base text-walnut leading-relaxed mt-3 max-w-xl">
              {recipe.description}
            </p>
          )}

          {recipe.sourceUrl && (
            <a
              href={recipe.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-salt hover:underline w-fit"
            >
              View original post <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}

          {/* Action buttons */}
          <div className="flex flex-wrap gap-2.5 mt-6">
            <button
              onClick={() => setCookModeOpen(true)}
              className="sketch-btn-primary px-5 py-3 rounded-2xl text-sm font-semibold inline-flex items-center gap-2 min-h-[48px]"
            >
              <Play className="w-4 h-4 fill-current" />
              Start Cook Mode
            </button>
            <button
              onClick={handleGroceryClick}
              disabled={addingGroceries}
              className="sketch-btn-secondary px-4 py-3 rounded-2xl text-sm font-semibold inline-flex items-center gap-2 min-h-[48px]"
            >
              <ShoppingBasket className="w-4 h-4 text-sage" />
              {addingGroceries ? 'Adding…' : 'Add to groceries'}
            </button>
            <button
              onClick={() => setShowPlanPicker((s) => !s)}
              className="sketch-btn-secondary px-4 py-3 rounded-2xl text-sm font-semibold inline-flex items-center gap-2 min-h-[48px]"
            >
              <CalendarPlus className="w-4 h-4 text-salt" />
              Meal plan
            </button>
          </div>

          {showPlanPicker && (
            <div className="mt-4 sketch-card-warm rounded-2xl p-4 flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[140px]">
                <label className="block text-[11px] font-semibold text-walnut mb-1">Day</label>
                <input
                  type="date"
                  value={planDate}
                  onChange={(e) => setPlanDate(e.target.value)}
                  className="w-full rounded-xl bg-white border border-ink/20 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div className="flex-1 min-w-[120px]">
                <label className="block text-[11px] font-semibold text-walnut mb-1">Meal</label>
                <select
                  value={planSlot}
                  onChange={(e) => setPlanSlot(e.target.value as MealSlot)}
                  className="w-full rounded-xl bg-white border border-ink/20 px-3 py-2 text-sm min-h-[42px]"
                >
                  <option value="breakfast">Breakfast</option>
                  <option value="lunch">Lunch</option>
                  <option value="dinner">Dinner</option>
                </select>
              </div>
              <button
                onClick={async () => {
                  await onAddToMealPlan(recipe, planDate, planSlot, servings);
                  setShowPlanPicker(false);
                }}
                className="sketch-btn-primary px-4 py-2 rounded-xl text-xs font-semibold min-h-[42px]"
              >
                Schedule
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Estimated Nutrition strip */}
      {recipe.nutrition && (
        <div className="sketch-card-warm rounded-2xl px-5 py-4 mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-walnut">Estimated nutrition per serving</p>
            <p className="text-[11px] text-walnut/80">Calculated from listed ingredients.</p>
          </div>
          <div className="grid grid-cols-5 gap-4 sm:gap-7 text-center tabular-nums">
            <div>
              <p className="text-xl font-display font-semibold text-ink">{recipe.nutrition.calories ?? '—'}</p>
              <p className="text-[11px] text-walnut">kcal</p>
            </div>
            <div>
              <p className="text-xl font-display font-semibold text-ink">{recipe.nutrition.proteinG ?? '—'}g</p>
              <p className="text-[11px] text-walnut">protein</p>
            </div>
            <div>
              <p className="text-xl font-display font-semibold text-ink">{recipe.nutrition.carbsG ?? '—'}g</p>
              <p className="text-[11px] text-walnut">carbs</p>
            </div>
            <div>
              <p className="text-xl font-display font-semibold text-ink">{recipe.nutrition.fatG ?? '—'}g</p>
              <p className="text-[11px] text-walnut">fat</p>
            </div>
            <div>
              <p className="text-xl font-display font-semibold text-ink">{recipe.nutrition.fiberG ?? '—'}g</p>
              <p className="text-[11px] text-walnut">fiber</p>
            </div>
          </div>
        </div>
      )}

      {/* Inline quick timer toast if active */}
      {inlineTimer && (
        <div className="mb-6 rounded-2xl bg-ink text-cream px-5 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Timer className="w-5 h-5 text-ochre" />
            <div>
              <p className="text-xs text-cream/70">{inlineTimer.label}</p>
              <p className="text-xl font-bold tabular-nums">
                {inlineTimer.remaining === 0 ? 'Timer done!' : formatTimerSeconds(inlineTimer.remaining)}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setInlineTimer((t) => (t ? { ...t, running: !t.running } : null))}
              className="px-3.5 py-2 rounded-xl bg-cream/15 text-xs font-semibold min-h-[40px]"
            >
              {inlineTimer.running ? 'Pause' : 'Resume'}
            </button>
            <button
              onClick={() => setInlineTimer(null)}
              className="px-3 py-2 rounded-xl bg-cream/10 text-xs font-semibold min-h-[40px]"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Ingredients + Steps two-column spread */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        {/* Ingredients Column */}
        <section className="lg:col-span-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-2xl font-semibold text-ink">Ingredients</h2>
            <div className="inline-flex rounded-xl p-1 bg-linen border border-parchment">
              <button
                onClick={() => onChangeUnitSystem('us')}
                className={`px-3 py-1 text-xs font-semibold rounded-lg min-h-[32px] transition-colors ${
                  unitSystem === 'us' ? 'bg-cream text-ink shadow-sm' : 'text-walnut'
                }`}
              >
                US
              </button>
              <button
                onClick={() => onChangeUnitSystem('metric')}
                className={`px-3 py-1 text-xs font-semibold rounded-lg min-h-[32px] transition-colors ${
                  unitSystem === 'metric' ? 'bg-cream text-ink shadow-sm' : 'text-walnut'
                }`}
              >
                Metric
              </button>
            </div>
          </div>

          {/* Serving scaler */}
          <div className="sketch-card rounded-2xl p-3 mb-5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                aria-label="Decrease servings"
                onClick={() => setServings((s) => Math.max(0.5, Math.round((s - 1) * 2) / 2 || 0.5))}
                className="min-w-[38px] min-h-[38px] rounded-xl bg-linen flex items-center justify-center text-ink hover:bg-linen-deep"
              >
                <Minus className="w-4 h-4" />
              </button>
              <span className="px-2 text-sm font-semibold text-ink tabular-nums min-w-[78px] text-center">
                {servings} {servings === 1 ? 'serving' : 'servings'}
              </span>
              <button
                aria-label="Increase servings"
                onClick={() => setServings((s) => Math.min(48, s + 1))}
                className="min-w-[38px] min-h-[38px] rounded-xl bg-linen flex items-center justify-center text-ink hover:bg-linen-deep"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center gap-1">
              {[0.5, 1, 2].map((mult) => (
                <button
                  key={mult}
                  onClick={() => setServings(Math.max(0.5, recipe.baseServings * mult))}
                  className={`px-2 py-1.5 rounded-lg text-xs font-semibold tabular-nums min-h-[34px] ${
                    Math.abs(scale - mult) < 0.05
                      ? 'bg-salt text-cream'
                      : 'text-walnut hover:bg-linen'
                  }`}
                >
                  {mult === 0.5 ? '½×' : `${mult}×`}
                </button>
              ))}
            </div>
          </div>

          <ul className="divide-y divide-parchment/70">
            {recipe.ingredients.map((ing) => {
              const { amountText, unitText } = convertIngredientDisplay(ing, scale, unitSystem);
              const done = checkedIds.has(ing.id);
              return (
                <li key={ing.id}>
                  <button
                    onClick={() => toggleChecked(ing.id)}
                    className="w-full py-3 flex items-start gap-3 text-left min-h-[48px] group"
                  >
                    <span
                      className={`mt-0.5 w-5 h-5 rounded-md border-[1.5px] flex items-center justify-center shrink-0 transition-all ${
                        done
                          ? 'bg-sage border-sage text-cream'
                          : 'border-ink/30 bg-white group-hover:border-terracotta'
                      }`}
                    >
                      {done && <Check className="w-3.5 h-3.5" />}
                    </span>
                    <span
                      className={`text-[15px] leading-snug flex-1 ${
                        done ? 'line-through text-walnut/55' : 'text-ink'
                      }`}
                    >
                      <span aria-hidden="true" className="mr-2 select-none">
                        {getIngredientEmoji(ing.item, ing.aisle)}
                      </span>
                      {amountText && <strong className="font-semibold tabular-nums">{amountText} </strong>}
                      {unitText && <span>{unitText} </span>}
                      <span>{ing.item}</span>
                      {ing.prepNote && <span className="text-walnut">, {ing.prepNote}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        {/* Steps Column */}
        <section className="lg:col-span-7">
          <h2 className="text-2xl font-semibold text-ink mb-4">Method</h2>
          {recipe.steps.length === 0 ? (
            <div className="sketch-card-warm rounded-2xl p-6 text-sm text-walnut">
              No steps saved yet. Tap <strong className="text-ink">Edit</strong> above to add instructions.
            </div>
          ) : (
            <ol className="space-y-6">
              {recipe.steps.map((step) => (
                <li key={step.order} className="flex gap-4 items-start">
                  <span className="w-8 h-8 rounded-full bg-terracotta text-cream font-display font-semibold text-sm flex items-center justify-center shrink-0 mt-0.5 tabular-nums border border-ink/20">
                    {step.order}
                  </span>
                  <div className="flex-1">
                    <p className="text-[16px] leading-relaxed text-ink">
                      {convertStepTemperatures(step.text, unitSystem)}
                    </p>
                    {step.durationSeconds && step.durationSeconds > 0 && (
                      <button
                        onClick={() =>
                          setInlineTimer({
                            label: `Step ${step.order}`,
                            remaining: step.durationSeconds!,
                            running: true,
                          })
                        }
                        className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-ochre-light text-ink border border-ochre/45 text-xs font-semibold min-h-[36px] hover:bg-ochre/30 transition-colors"
                      >
                        <Timer className="w-3.5 h-3.5 text-terracotta" />
                        <span className="tabular-nums">
                          Timer · {formatTimerSeconds(step.durationSeconds)}
                        </span>
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}

          {recipe.notes && (
            <>
              <WavyDivider className="my-8" />
              <div className="sketch-card-warm rounded-2xl p-5">
                <h3 className="text-base font-semibold text-ink mb-1">Kitchen note</h3>
                <p className="text-sm text-walnut leading-relaxed">{recipe.notes}</p>
              </div>
            </>
          )}

          {recipe.tags.length > 0 && (
            <p className="mt-6 text-xs text-walnut">
              {recipe.tags.join(' · ')}
            </p>
          )}
        </section>
      </div>

      {cookModeOpen && (
        <CookMode
          recipe={recipe}
          scale={scale}
          unitSystem={unitSystem}
          checkedIds={checkedIds}
          onToggleChecked={toggleChecked}
          onClose={() => setCookModeOpen(false)}
        />
      )}
    </div>
  );
};
