import React, { useMemo, useState } from 'react';
import { Check, Plus, ShoppingBasket, Trash2 } from 'lucide-react';
import type { Aisle, GroceryItem } from '../types';
import { AISLES } from '../types';
import { classifyAisle, formatQuantity, getIngredientEmoji } from '../utils/recipeEngine';
import { WavyDivider } from './Doodles';

interface GroceriesViewProps {
  items: GroceryItem[];
  onToggleItem: (item: GroceryItem) => Promise<void>;
  onAddCustomItem: (name: string, aisle: Aisle) => Promise<void>;
  onDeleteItem: (item: GroceryItem) => Promise<void>;
  onClearChecked: () => Promise<void>;
  onClearAll: () => Promise<void>;
}

const AISLE_ACCENT: Record<Aisle, string> = {
  Produce: 'text-sage',
  'Dairy & Eggs': 'text-salt',
  Protein: 'text-terracotta',
  'Bakery & Grains': 'text-ochre',
  Pantry: 'text-walnut',
  'Spices & Herbs': 'text-sage',
  Other: 'text-walnut',
};

export const GroceriesView: React.FC<GroceriesViewProps> = ({
  items,
  onToggleItem,
  onAddCustomItem,
  onDeleteItem,
  onClearChecked,
  onClearAll,
}) => {
  const [newItemName, setNewItemName] = useState('');
  const [adding, setAdding] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  const checkedCount = items.filter((i) => i.checked).length;

  const handleConfirmClearAll = async () => {
    setClearingAll(true);
    try {
      await onClearAll();
      setConfirmClearAll(false);
    } finally {
      setClearingAll(false);
    }
  };

  const grouped = useMemo(() => {
    const map = new Map<Aisle, GroceryItem[]>();
    for (const aisle of AISLES) map.set(aisle, []);
    for (const item of items) {
      const list = map.get(item.aisle) || map.get('Other')!;
      list.push(item);
    }
    return AISLES.map((aisle) => ({
      aisle,
      items: (map.get(aisle) || []).sort((a, b) => Number(a.checked) - Number(b.checked) || a.name.localeCompare(b.name)),
    })).filter((g) => g.items.length > 0);
  }, [items]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newItemName.trim();
    if (!trimmed) return;
    setAdding(true);
    try {
      await onAddCustomItem(trimmed, classifyAisle(trimmed));
      setNewItemName('');
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 md:px-8 pt-4 pb-28 md:pb-16">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
        <div>
          <h1 className="text-3xl sm:text-4xl font-semibold text-ink">Groceries</h1>
          <p className="text-sm text-walnut mt-1 tabular-nums">
            {items.length === 0
              ? 'Ingredients from your recipes and meal plan merge automatically by aisle.'
              : `${checkedCount} of ${items.length} checked off`}
          </p>
        </div>

        {items.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {checkedCount > 0 && !confirmClearAll && (
              <button
                onClick={onClearChecked}
                className="sketch-btn-secondary px-4 py-2 rounded-xl text-xs font-semibold min-h-[42px] inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5 text-terracotta" />
                Clear checked ({checkedCount})
              </button>
            )}
            {confirmClearAll ? (
              <>
                <button
                  onClick={handleConfirmClearAll}
                  disabled={clearingAll}
                  className="sketch-btn-primary px-4 py-2 rounded-xl text-xs font-semibold min-h-[42px] inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {clearingAll ? 'Removing…' : `Confirm remove all (${items.length})`}
                </button>
                <button
                  onClick={() => setConfirmClearAll(false)}
                  disabled={clearingAll}
                  className="sketch-btn-secondary px-3 py-2 rounded-xl text-xs font-semibold min-h-[42px]"
                >
                  Cancel
                </button>
              </>
            ) : (
              <button
                onClick={() => setConfirmClearAll(true)}
                className="sketch-btn-secondary px-4 py-2 rounded-xl text-xs font-semibold min-h-[42px] inline-flex items-center gap-1.5 text-terracotta"
              >
                <Trash2 className="w-3.5 h-3.5 text-terracotta" />
                Remove all
              </button>
            )}
          </div>
        )}
      </div>

      {/* Quick add bar */}
      <form onSubmit={handleAdd} className="flex gap-2 mb-6">
        <input
          value={newItemName}
          onChange={(e) => setNewItemName(e.target.value)}
          placeholder="Add a staple (e.g., sea salt, lemons, oat milk)…"
          className="flex-1 rounded-2xl bg-white border-[1.5px] border-ink/20 px-4 py-3 text-sm text-ink placeholder:text-walnut/55 min-h-[48px]"
        />
        <button
          type="submit"
          disabled={adding || !newItemName.trim()}
          className="sketch-btn-primary px-5 rounded-2xl text-sm font-semibold inline-flex items-center gap-1.5 min-h-[48px] disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          Add
        </button>
      </form>

      <WavyDivider className="mb-6" />

      {items.length === 0 ? (
        <div className="sketch-card-warm rounded-3xl p-10 text-center">
          <ShoppingBasket className="w-10 h-10 mx-auto text-terracotta mb-3" />
          <h2 className="text-xl font-semibold text-ink mb-1">Your basket is empty</h2>
          <p className="text-sm text-walnut max-w-sm mx-auto leading-relaxed">
            Open any recipe and tap <strong className="text-ink">Add to groceries</strong>, or schedule your week in <strong className="text-ink">Plan</strong> to fill this automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-7">
          {grouped.map((group) => (
            <section key={group.aisle}>
              <h2 className={`text-lg font-semibold mb-2 ${AISLE_ACCENT[group.aisle]}`}>
                {group.aisle}
                <span className="text-xs font-sans font-normal text-walnut ml-2 tabular-nums">
                  {group.items.length}
                </span>
              </h2>
              <ul className="divide-y divide-parchment/70 sketch-card rounded-2xl overflow-hidden px-4">
                {group.items.map((item) => {
                  const qty = item.amount ? formatQuantity(item.amount) : '';
                  return (
                    <li key={item.id} className="flex items-center gap-2 py-1">
                      <button
                        onClick={() => onToggleItem(item)}
                        className="flex-1 flex items-center gap-3 text-left py-2.5 min-h-[48px]"
                      >
                        <span
                          className={`w-5 h-5 rounded-md border-[1.5px] flex items-center justify-center shrink-0 transition-colors ${
                            item.checked
                              ? 'bg-sage border-sage text-cream'
                              : 'border-ink/30 bg-white'
                          }`}
                        >
                          {item.checked && <Check className="w-3.5 h-3.5" />}
                        </span>
                        <div className="min-w-0">
                          <p
                            className={`text-[15px] leading-snug ${
                              item.checked ? 'line-through text-walnut/55' : 'text-ink'
                            }`}
                          >
                            <span aria-hidden="true" className="mr-2 select-none">
                              {getIngredientEmoji(item.name, item.aisle)}
                            </span>
                            {qty && <strong className="font-semibold tabular-nums">{qty} </strong>}
                            {item.unit && <span>{item.unit} </span>}
                            <span>{item.name}</span>
                          </p>
                          {item.sourceRecipeTitles.length > 0 && (
                            <p className="text-[11px] text-walnut truncate mt-0.5">
                              {item.sourceRecipeTitles.join(' · ')}
                            </p>
                          )}
                        </div>
                      </button>
                      <button
                        aria-label={`Remove ${item.name}`}
                        onClick={() => onDeleteItem(item)}
                        className="min-w-[40px] min-h-[40px] flex items-center justify-center text-walnut/60 hover:text-terracotta"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};
