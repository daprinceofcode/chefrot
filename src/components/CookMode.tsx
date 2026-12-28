import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  List,
  Pause,
  Play,
  RotateCcw,
  Sun,
  Timer,
  X,
} from 'lucide-react';
import type { ActiveTimer, Recipe, UnitSystem } from '../types';
import {
  convertIngredientDisplay,
  convertStepTemperatures,
  formatTimerSeconds,
  getIngredientEmoji,
  playTimerChime,
} from '../utils/recipeEngine';

interface CookModeProps {
  recipe: Recipe;
  scale: number;
  unitSystem: UnitSystem;
  checkedIds: Set<string>;
  onToggleChecked: (id: string) => void;
  onClose: () => void;
}

export const CookMode: React.FC<CookModeProps> = ({
  recipe,
  scale,
  unitSystem,
  checkedIds,
  onToggleChecked,
  onClose,
}) => {
  const [stepIdx, setStepIdx] = useState(0);
  const [showIngredients, setShowIngredients] = useState(false);
  const [wakeActive, setWakeActive] = useState(false);
  const [timers, setTimers] = useState<ActiveTimer[]>([]);

  const steps = recipe.steps.length
    ? recipe.steps
    : [{ order: 1, text: 'No written steps yet — open your ingredients drawer or edit the recipe.' }];
  const currentStep = steps[Math.min(stepIdx, steps.length - 1)];

  // Keep iPhone screen awake while Cook Mode is open
  useEffect(() => {
    let sentinel: { release: () => Promise<void> } | null = null;
    const req = async () => {
      try {
        const nav = navigator as unknown as {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        };
        if (nav.wakeLock) {
          sentinel = await nav.wakeLock.request('screen');
          setWakeActive(true);
        }
      } catch {
        setWakeActive(false);
      }
    };
    req();
    const onVis = () => {
      if (document.visibilityState === 'visible') req();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      sentinel?.release().catch(() => undefined);
    };
  }, []);

  // Tick running timers
  useEffect(() => {
    const anyRunning = timers.some((t) => t.running && t.remainingSeconds > 0);
    if (!anyRunning) return;
    const id = window.setInterval(() => {
      setTimers((prev) =>
        prev.map((t) => {
          if (!t.running || t.done) return t;
          const next = t.remainingSeconds - 1;
          if (next <= 0) {
            playTimerChime();
            return { ...t, remainingSeconds: 0, running: false, done: true };
          }
          return { ...t, remainingSeconds: next };
        })
      );
    }, 1000);
    return () => window.clearInterval(id);
  }, [timers]);

  const startStepTimer = (seconds: number, label: string) => {
    const id = `timer_${label}`;
    setTimers((prev) => {
      const existing = prev.find((t) => t.id === id);
      if (existing) {
        return prev.map((t) =>
          t.id === id
            ? { ...t, running: true, done: false, remainingSeconds: t.remainingSeconds > 0 ? t.remainingSeconds : seconds }
            : t
        );
      }
      return [
        ...prev,
        { id, label, totalSeconds: seconds, remainingSeconds: seconds, running: true, done: false },
      ];
    });
  };

  const toggleTimer = (id: string) => {
    setTimers((prev) =>
      prev.map((t) => (t.id === id ? { ...t, running: !t.running, done: false } : t))
    );
  };

  const resetTimer = (id: string) => {
    setTimers((prev) =>
      prev.map((t) =>
        t.id === id ? { ...t, remainingSeconds: t.totalSeconds, running: false, done: false } : t
      )
    );
  };

  const removeTimer = (id: string) => {
    setTimers((prev) => prev.filter((t) => t.id !== id));
  };

  const progress = ((stepIdx + 1) / steps.length) * 100;

  return (
    <div className="fixed inset-0 z-50 bg-ink text-cream flex flex-col">
      {/* Compact top bar */}
      <header className="pt-safe px-4 py-3 flex items-center justify-between gap-3 border-b border-cream/15">
        <button
          onClick={onClose}
          className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl hover:bg-cream/10 text-cream"
          aria-label="Exit Cook Mode"
        >
          <X className="w-5 h-5" />
        </button>
        <div className="min-w-0 text-center">
          <p className="text-sm font-semibold truncate">{recipe.title}</p>
          <p className="text-xs text-cream/65 tabular-nums flex items-center justify-center gap-1.5">
            <span>Step {stepIdx + 1} of {steps.length}</span>
            {wakeActive && (
              <>
                <span aria-hidden="true">·</span>
                <Sun className="w-3 h-3 text-ochre" />
                <span>Screen awake</span>
              </>
            )}
          </p>
        </div>
        <button
          onClick={() => setShowIngredients((s) => !s)}
          className={`min-h-[44px] px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            showIngredients ? 'bg-cream text-ink' : 'bg-cream/12 text-cream hover:bg-cream/20'
          }`}
        >
          <List className="w-4 h-4" />
          <span>List</span>
        </button>
      </header>

      {/* Progress bar */}
      <div className="h-1 bg-cream/15 w-full">
        <div
          className="h-full bg-terracotta transition-all duration-200"
          style={{ width: `${progress}%` }}
        />
      </div>

      {/* Active timers strip */}
      {timers.length > 0 && (
        <div className="px-4 py-2.5 bg-cream/8 border-b border-cream/10 flex gap-2.5 overflow-x-auto no-scrollbar">
          {timers.map((t) => (
            <div
              key={t.id}
              className={`shrink-0 flex items-center gap-2 rounded-2xl px-3.5 py-2 border ${
                t.done
                  ? 'bg-terracotta border-cream text-cream animate-pulse'
                  : 'bg-cream/10 border-cream/20 text-cream'
              }`}
            >
              <Timer className="w-4 h-4 text-ochre shrink-0" />
              <div className="leading-tight">
                <p className="text-[11px] text-cream/75 whitespace-nowrap">{t.label}</p>
                <p className="text-base font-bold tabular-nums">
                  {t.done ? 'Done!' : formatTimerSeconds(t.remainingSeconds)}
                </p>
              </div>
              <button
                onClick={() => toggleTimer(t.id)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg hover:bg-cream/15"
                aria-label={t.running ? 'Pause timer' : 'Resume timer'}
              >
                {t.running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              </button>
              <button
                onClick={() => resetTimer(t.id)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg hover:bg-cream/15"
                aria-label="Reset timer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => removeTimer(t.id)}
                className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg hover:bg-cream/15"
                aria-label="Remove timer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Main step area */}
      <main className="flex-1 overflow-y-auto flex items-center justify-center px-6 py-8 md:px-14">
        <div className="max-w-2xl w-full">
          <p className="text-ochre font-semibold text-sm mb-3 tabular-nums">
            Step {currentStep.order}
          </p>
          <p className="font-display text-2xl sm:text-3xl md:text-4xl leading-snug text-cream">
            {convertStepTemperatures(currentStep.text, unitSystem)}
          </p>

          {currentStep.durationSeconds && currentStep.durationSeconds > 0 && (
            <div className="mt-8">
              <button
                onClick={() =>
                  startStepTimer(currentStep.durationSeconds!, `Step ${currentStep.order}`)
                }
                className="inline-flex items-center gap-2.5 px-5 py-3.5 rounded-2xl bg-terracotta hover:bg-terracotta-dark text-cream font-semibold text-base min-h-[48px] transition-colors"
              >
                <Timer className="w-5 h-5" />
                <span className="tabular-nums">
                  Start {formatTimerSeconds(currentStep.durationSeconds)} timer
                </span>
              </button>
            </div>
          )}
        </div>
      </main>

      {/* Slide-up Ingredients drawer */}
      {showIngredients && (
        <div className="border-t border-cream/20 bg-[#2E2722] max-h-[45vh] overflow-y-auto p-5">
          <div className="flex items-center justify-between mb-3 max-w-2xl mx-auto">
            <h3 className="text-base font-semibold text-cream">Ingredients</h3>
            <button
              onClick={() => setShowIngredients(false)}
              className="text-xs text-cream/70 hover:text-cream min-h-[36px] px-2"
            >
              Hide
            </button>
          </div>
          <ul className="space-y-2 max-w-2xl mx-auto">
            {recipe.ingredients.map((ing) => {
              const { amountText, unitText } = convertIngredientDisplay(ing, scale, unitSystem);
              const done = checkedIds.has(ing.id);
              return (
                <li key={ing.id}>
                  <button
                    onClick={() => onToggleChecked(ing.id)}
                    className="w-full flex items-center gap-3 text-left py-2 rounded-xl hover:bg-cream/5 px-2 min-h-[44px]"
                  >
                    <span
                      className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                        done ? 'bg-sage border-sage text-cream' : 'border-cream/40'
                      }`}
                    >
                      {done && <Check className="w-3.5 h-3.5" />}
                    </span>
                    <span className={`text-sm ${done ? 'line-through text-cream/45' : 'text-cream'}`}>
                      <span aria-hidden="true" className="mr-2 select-none">
                        {getIngredientEmoji(ing.item, ing.aisle)}
                      </span>
                      {amountText && <strong className="tabular-nums">{amountText} </strong>}
                      {unitText && <span>{unitText} </span>}
                      <span>{ing.item}</span>
                      {ing.prepNote && <span className="text-cream/60">, {ing.prepNote}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Thumb navigation footer */}
      <footer className="pb-safe px-4 pt-3 pb-4 border-t border-cream/15 bg-ink flex items-center gap-3 max-w-3xl w-full mx-auto">
        <button
          disabled={stepIdx === 0}
          onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
          className="flex-1 min-h-[52px] rounded-2xl border border-cream/25 text-cream font-semibold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-35 hover:bg-cream/10 transition-colors"
        >
          <ChevronLeft className="w-5 h-5" />
          Previous
        </button>
        {stepIdx < steps.length - 1 ? (
          <button
            onClick={() => setStepIdx((i) => Math.min(steps.length - 1, i + 1))}
            className="flex-[1.6] min-h-[52px] rounded-2xl bg-cream text-ink font-semibold text-sm inline-flex items-center justify-center gap-2 hover:bg-linen transition-colors"
          >
            Next step
            <ChevronRight className="w-5 h-5" />
          </button>
        ) : (
          <button
            onClick={onClose}
            className="flex-[1.6] min-h-[52px] rounded-2xl bg-sage text-cream font-semibold text-sm inline-flex items-center justify-center gap-2 hover:opacity-95 transition-opacity"
          >
            <Check className="w-5 h-5" />
            Finish cooking
          </button>
        )}
      </footer>
    </div>
  );
};
