import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, ShoppingBasket, Trash2, X } from 'lucide-react';
import type { MealPlanEntry, MealSlot, Recipe } from '../types';
import { getCurrentWeekDates, toDateKey } from '../utils/recipeEngine';
import { WavyDivider } from './Doodles';

interface MealPlanViewProps {
  entries: MealPlanEntry[];
  recipes: Recipe[];
  onAddEntry: (recipe: Recipe, dateKey: string, slot: MealSlot, servings: number) => Promise<void>;
  onRemoveEntry: (entry: MealPlanEntry) => Promise<void>;
  onOpenRecipe: (recipeId: string) => void;
  onPushWeekToGroceries: (entries: MealPlanEntry[]) => Promise<void>;
}

const SLOTS: Array<{ key: MealSlot; label: string }> = [
  { key: 'breakfast', label: 'Breakfast' },
  { key: 'lunch', label: 'Lunch' },
  { key: 'dinner', label: 'Dinner' },
];

export const MealPlanView: React.FC<MealPlanViewProps> = ({
  entries,
  recipes,
  onAddEntry,
  onRemoveEntry,
  onOpenRecipe,
  onPushWeekToGroceries,
}) => {
  const [weekOffset, setWeekOffset] = useState(0);
  const [pickingSlot, setPickingSlot] = useState<{ dateKey: string; slot: MealSlot } | null>(null);
  const [pushing, setPushing] = useState(false);

  const weekDates = useMemo(() => getCurrentWeekDates(weekOffset), [weekOffset]);
  const weekKeys = useMemo(() => new Set(weekDates.map(toDateKey)), [weekDates]);
  const weekEntries = useMemo(
    () => entries.filter((e) => weekKeys.has(e.dateKey)),
    [entries, weekKeys]
  );

  const todayKey = toDateKey(new Date());
  const rangeLabel = `${weekDates[0].toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${weekDates[6].toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-8 pt-4 pb-28 md:pb-16">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="text-3xl sm:text-4xl font-semibold text-ink">Meal Plan</h1>
          <p className="text-sm text-walnut mt-1">
            Plan the week ahead and send every ingredient straight to your grocery list.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-1 rounded-xl bg-linen border border-parchment p-1">
            <button
              aria-label="Previous week"
              onClick={() => setWeekOffset((w) => w - 1)}
              className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg hover:bg-cream text-ink"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-3 text-xs font-semibold text-ink tabular-nums whitespace-nowrap">
              {rangeLabel}
            </span>
            <button
              aria-label="Next week"
              onClick={() => setWeekOffset((w) => w + 1)}
              className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg hover:bg-cream text-ink"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            disabled={weekEntries.length === 0 || pushing}
            onClick={async () => {
              setPushing(true);
              try {
                await onPushWeekToGroceries(weekEntries);
              } finally {
                setPushing(false);
              }
            }}
            className="sketch-btn-primary px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 min-h-[44px] disabled:opacity-50 whitespace-nowrap"
          >
            <ShoppingBasket className="w-4 h-4" />
            {pushing ? 'Adding…' : `Add week to groceries (${weekEntries.length})`}
          </button>
        </div>
      </div>

      <WavyDivider className="mb-6" />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-7 gap-3">
        {weekDates.map((date) => {
          const dk = toDateKey(date);
          const isToday = dk === todayKey;
          const dayEntries = weekEntries.filter((e) => e.dateKey === dk);

          return (
            <div
              key={dk}
              className={`rounded-2xl p-3.5 border-[1.5px] flex flex-col gap-3 ${
                isToday ? 'bg-white border-terracotta' : 'bg-white/75 border-parchment'
              }`}
            >
              <div className="flex items-baseline justify-between border-b border-parchment/70 pb-2">
                <span className={`text-sm font-semibold ${isToday ? 'text-terracotta' : 'text-ink'}`}>
                  {date.toLocaleDateString(undefined, { weekday: 'short' })}
                </span>
                <span className="text-xs text-walnut tabular-nums">
                  {date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                </span>
              </div>

              <div className="space-y-2.5 flex-1">
                {SLOTS.map(({ key, label }) => {
                  const slotItems = dayEntries.filter((e) => e.slot === key);
                  return (
                    <div key={key} className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-walnut">{label}</span>
                        <button
                          aria-label={`Add ${label} on ${dk}`}
                          onClick={() => setPickingSlot({ dateKey: dk, slot: key })}
                          className="w-6 h-6 rounded-md flex items-center justify-center text-salt hover:bg-salt-light"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {slotItems.map((entry) => (
                        <div
                          key={entry.id}
                          className="rounded-xl bg-linen p-2 flex items-start justify-between gap-1.5"
                        >
                          <button
                            onClick={() => onOpenRecipe(entry.recipeId)}
                            className="text-left text-xs font-semibold text-ink leading-snug hover:text-terracotta flex-1"
                          >
                            {entry.recipeTitle}
                            <span className="block text-[10px] font-normal text-walnut tabular-nums mt-0.5">
                              {entry.servings} srv
                            </span>
                          </button>
                          <button
                            aria-label="Remove meal"
                            onClick={() => onRemoveEntry(entry)}
                            className="text-walnut hover:text-terracotta p-0.5"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Recipe picker modal */}
      {pickingSlot && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-ink/45 p-0 md:p-4"
          onClick={() => setPickingSlot(null)}
        >
          <div
            className="w-full max-w-md rounded-t-3xl md:rounded-3xl bg-cream border-2 border-ink p-6 max-h-[80vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-xl font-semibold text-ink capitalize">{pickingSlot.slot}</h3>
                <p className="text-xs text-walnut tabular-nums">{pickingSlot.dateKey}</p>
              </div>
              <button
                onClick={() => setPickingSlot(null)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-linen"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {recipes.length === 0 ? (
              <p className="text-sm text-walnut py-6 text-center">
                Save a recipe in your cookbook first to add it here.
              </p>
            ) : (
              <div className="space-y-2">
                {recipes.map((r) => (
                  <button
                    key={r.id}
                    onClick={async () => {
                      await onAddEntry(r, pickingSlot.dateKey, pickingSlot.slot, r.baseServings || 4);
                      setPickingSlot(null);
                    }}
                    className="w-full text-left sketch-card rounded-xl p-3 hover:border-terracotta transition-colors min-h-[48px]"
                  >
                    <p className="text-sm font-semibold text-ink">{r.title}</p>
                    <p className="text-xs text-walnut tabular-nums">
                      {r.baseServings} servings
                      {r.cookMinutes ? ` · ${r.cookMinutes} min cook` : ''}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
