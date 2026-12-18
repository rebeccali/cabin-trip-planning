import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  ChefHat,
  Pencil,
  Plus,
  ShoppingBasket,
  Sparkles,
  Trash2,
  UtensilsCrossed,
  Wand2,
  X,
} from 'lucide-react';
import {
  aggregateGroceries,
  formatQuantity,
  formatShortMealDate,
  getAllTripDates,
  getTripDinnerDates,
  parseIngredientLines,
  type ParsedIngredient,
} from '../../shared/recipes.js';
import type { Meal, Recipe, TripState } from '../../shared/types.js';
import { api, ApiError } from '../lib/api';
import { FieldLinks, LinkifiedText } from './LinkifiedText';

interface MealsTabProps {
  state: TripState;
  onRefresh: () => Promise<void>;
}

const MEAL_TYPES = ['Breakfast', 'Brunch', 'Lunch', 'Dinner', 'Snack'] as const;

export function MealsTab({ state, onRefresh }: MealsTabProps) {
  const { trip, dietaryRestrictions, meals, recipes, people } = state;

  const [dietPerson, setDietPerson] = useState('');
  const [dietText, setDietText] = useState('');
  const [addingDiet, setAddingDiet] = useState(false);

  const [showAddMeal, setShowAddMeal] = useState(false);
  const allTripDates = useMemo(
    () => getAllTripDates(trip.startDate, trip.endDate),
    [trip.startDate, trip.endDate],
  );
  const [newMealDate, setNewMealDate] = useState('');
  const [newMealType, setNewMealType] = useState<string>('Breakfast');
  const [customMealLabel, setCustomMealLabel] = useState('');
  const [newDish, setNewDish] = useState('');
  const [newLeadChef, setNewLeadChef] = useState('');
  const [newSousChef, setNewSousChef] = useState('');
  const [newCleaners, setNewCleaners] = useState('');
  const [addingMeal, setAddingMeal] = useState(false);

  // Grocery section
  const [groceryView, setGroceryView] = useState<'aggregated' | 'recipes'>('aggregated');
  const [showWizard, setShowWizard] = useState(false);
  const [miscInput, setMiscInput] = useState('');
  const [addingMisc, setAddingMisc] = useState(false);

  // Recipe / Personal List Wizard
  const [wizStep, setWizStep] = useState<1 | 2>(1);
  const [wizName, setWizName] = useState('');
  const [wizMealId, setWizMealId] = useState('');
  const [wizScale, setWizScale] = useState('1');
  const [wizRawText, setWizRawText] = useState('');
  const [wizItems, setWizItems] = useState<ParsedIngredient[]>([]);
  const [savingRecipe, setSavingRecipe] = useState(false);

  const [error, setError] = useState<string | null>(null);

  const [autoSyncedKey, setAutoSyncedKey] = useState('');
  useEffect(() => {
    const dinnerDates = getTripDinnerDates(trip.startDate, trip.endDate);
    if (dinnerDates.length === 0) return;
    const key = `${trip.startDate}:${trip.endDate}`;
    if (autoSyncedKey === key) return;
    const existingDates = new Set(
      meals.filter((m) => m.mealType === 'Dinner' && m.mealDate).map((m) => m.mealDate),
    );
    const missing = dinnerDates.filter((d) => !existingDates.has(d));
    if (missing.length === 0) {
      setAutoSyncedKey(key);
      return;
    }
    setAutoSyncedKey(key);
    void api
      .updateTripDetails(trip.slug, { startDate: trip.startDate, endDate: trip.endDate })
      .then(() => onRefresh());
  }, [trip.slug, trip.startDate, trip.endDate, meals, autoSyncedKey, onRefresh]);

  const crewDietary = useMemo(
    () => people.filter((p) => p.dietary.trim() !== ''),
    [people],
  );
  const totalDietaryCount = crewDietary.length + dietaryRestrictions.length;

  const aggregatedGroceries = useMemo(() => aggregateGroceries(recipes), [recipes]);
  const mealsById = useMemo(() => new Map(meals.map((m) => [m.id, m])), [meals]);

  const handleAddDietary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dietPerson.trim() || !dietText.trim()) return;
    setError(null);
    setAddingDiet(true);
    try {
      const matched = people.find(
        (p) => p.name.toLowerCase() === dietPerson.trim().toLowerCase(),
      );
      if (matched && !matched.dietary.trim()) {
        await api.updatePerson(trip.slug, matched.id, { dietary: dietText.trim() });
      } else {
        await api.createDietary(trip.slug, {
          personName: dietPerson.trim(),
          restriction: dietText.trim(),
        });
      }
      setDietPerson('');
      setDietText('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add dietary restriction');
    } finally {
      setAddingDiet(false);
    }
  };

  const handleClearCrewDietary = async (personId: string) => {
    await api.updatePerson(trip.slug, personId, { dietary: '' });
    await onRefresh();
  };

  const handleRemoveDietary = async (id: string) => {
    await api.deleteDietary(trip.slug, id);
    await onRefresh();
  };

  const openAddMeal = () => {
    setNewMealDate(allTripDates[0] ?? '');
    setNewMealType('Breakfast');
    setCustomMealLabel('');
    setNewDish('');
    setNewLeadChef('');
    setNewSousChef('');
    setNewCleaners('');
    setShowAddMeal(true);
  };

  const handleAddMeal = async (e: React.FormEvent) => {
    e.preventDefault();
    const computedLabel =
      customMealLabel.trim() ||
      (newMealDate ? `${formatShortMealDate(newMealDate)} · ${newMealType}` : newMealType);
    if (!computedLabel) return;
    setError(null);
    setAddingMeal(true);
    try {
      await api.createMeal(trip.slug, {
        mealDate: newMealDate,
        mealType: newMealType,
        mealLabel: computedLabel,
        dish: newDish.trim(),
        leadChef: newLeadChef.trim(),
        sousChef: newSousChef.trim(),
        cleaners: newCleaners.trim(),
      });
      setShowAddMeal(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add meal');
    } finally {
      setAddingMeal(false);
    }
  };

  const openWizard = () => {
    setWizStep(1);
    setWizName('');
    setWizMealId('');
    setWizScale('1');
    setWizRawText('');
    setWizItems([]);
    setError(null);
    setShowWizard(true);
  };

  const handleWizardParse = () => {
    const parsed = parseIngredientLines(wizRawText);
    if (parsed.length === 0) {
      setError('Enter at least one ingredient line.');
      return;
    }
    setError(null);
    setWizItems(parsed);
    setWizStep(2);
  };

  const handleWizardSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanItems = wizItems.filter((i) => i.name.trim() !== '');
    if (!wizName.trim() || cleanItems.length === 0) {
      setError('Name and at least one item are required.');
      return;
    }
    const scaleNum = Number.parseFloat(wizScale);
    const scale = Number.isFinite(scaleNum) && scaleNum > 0 ? scaleNum : 1;
    setSavingRecipe(true);
    setError(null);
    try {
      await api.createRecipe(trip.slug, {
        name: wizName.trim(),
        mealId: wizMealId || null,
        scale,
        ingredients: cleanItems.map((i) => ({
          name: i.name.trim(),
          quantity: i.quantity,
          unit: i.unit.trim(),
        })),
      });
      setShowWizard(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save list');
    } finally {
      setSavingRecipe(false);
    }
  };

  const handleAddMiscItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseIngredientLines(miscInput)[0];
    if (!parsed) return;
    setAddingMisc(true);
    setError(null);
    try {
      await api.addMiscGrocery(trip.slug, {
        name: parsed.name,
        quantity: parsed.quantity,
        unit: parsed.unit,
      });
      setMiscInput('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add misc item');
    } finally {
      setAddingMisc(false);
    }
  };

  const handleToggleAggregated = async (ingredientIds: string[], nextChecked: boolean) => {
    await api.toggleIngredientsBatch(trip.slug, ingredientIds, nextChecked);
    await onRefresh();
  };

  const peopleNames = useMemo(() => people.map((p) => p.name), [people]);

  const wizScaleNum = Math.max(0.1, Number.parseFloat(wizScale) || 1);

  return (
    <div className="space-y-9">
      <datalist id="meals-people-list">
        {people.map((p) => (
          <option key={p.id} value={p.name} />
        ))}
      </datalist>

      {/* Dietary Restrictions Band */}
      <section className="bg-[var(--c-warm)] rounded-xl p-4 sm:p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[#9C4828]" />
            <h2 className="text-xl font-semibold text-[var(--c-ink)]">Dietary Restrictions</h2>
          </div>
          <span className="text-xs font-medium text-[#8C4529] bg-white/80 px-2.5 py-0.5 rounded-full tabular-nums">
            {totalDietaryCount}
          </span>
        </div>

        {totalDietaryCount > 0 && (
          <div className="flex flex-wrap gap-2">
            {crewDietary.map((person) => (
              <span
                key={`crew-${person.id}`}
                className="inline-flex items-center gap-2 rounded-full bg-white pl-3 pr-1.5 py-1 text-xs text-[var(--c-ink)] max-w-full"
              >
                <span className="min-w-0 break-words">
                  <strong className="text-[#8C4529]">{person.name}:</strong>{' '}
                  <LinkifiedText inline text={person.dietary} />
                </span>
                <button
                  type="button"
                  onClick={() => handleClearCrewDietary(person.id)}
                  className="p-0.5 rounded-full hover:bg-[#F5E6D6] text-[#9C6C54] cursor-pointer shrink-0"
                  title="Clear"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
            {dietaryRestrictions.map((item) => (
              <span
                key={item.id}
                className="inline-flex items-center gap-2 rounded-full bg-white pl-3 pr-1.5 py-1 text-xs text-[var(--c-ink)] max-w-full"
              >
                <span className="min-w-0 break-words">
                  <strong className="text-[#8C4529]">{item.personName}:</strong>{' '}
                  <LinkifiedText inline text={item.restriction} />
                </span>
                <button
                  type="button"
                  onClick={() => handleRemoveDietary(item.id)}
                  className="p-0.5 rounded-full hover:bg-[#F5E6D6] text-[#9C6C54] cursor-pointer shrink-0"
                  title="Remove"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        <form onSubmit={handleAddDietary} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <input
            type="text"
            required
            list="meals-people-list"
            value={dietPerson}
            onChange={(e) => setDietPerson(e.target.value)}
            placeholder="Name"
            className="sm:col-span-3 rounded-xl border border-[#E5D3BE] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-highlight)]"
          />
          <input
            type="text"
            required
            value={dietText}
            onChange={(e) => setDietText(e.target.value)}
            placeholder="Restriction"
            className="sm:col-span-7 rounded-xl border border-[#E5D3BE] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-highlight)]"
          />
          <button
            type="submit"
            disabled={addingDiet}
            className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-xl bg-[var(--c-highlight)] hover:bg-[var(--c-highlight-hover)] disabled:opacity-50 text-white text-sm font-medium px-3 py-2 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Add
          </button>
        </form>
      </section>

      {error && (
        <div className="rounded-xl border border-[#DFB6A8] bg-[#FDF4F0] px-4 py-2.5 text-xs text-[#8F3A1E]">
          {error}
        </div>
      )}

      {/* Meal Plan Section */}
      <section className="border-t border-[var(--c-border)] pt-8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-2xl font-semibold text-[var(--c-ink)]">Meal Plan</h2>
          <button
            type="button"
            onClick={openAddMeal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] text-white text-sm font-medium px-3.5 py-2 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Add Meal
          </button>
        </div>

        {showAddMeal && (
          <form onSubmit={handleAddMeal} className="bg-[var(--c-surface)] rounded-xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#637068]">
                Add Meal
              </span>
              <button
                type="button"
                onClick={() => setShowAddMeal(false)}
                className="p-1 rounded-lg hover:bg-[#E5DEC9] text-[#57645C] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
              {allTripDates.length > 0 ? (
                <select
                  value={newMealDate}
                  onChange={(e) => setNewMealDate(e.target.value)}
                  className="rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                >
                  <option value="">No specific date</option>
                  {allTripDates.map((d) => (
                    <option key={d} value={d}>
                      {formatShortMealDate(d)}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="date"
                  value={newMealDate}
                  onChange={(e) => setNewMealDate(e.target.value)}
                  className="rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                />
              )}

              <select
                value={newMealType}
                onChange={(e) => setNewMealType(e.target.value)}
                className="rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
              >
                {MEAL_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>

              <input
                type="text"
                value={customMealLabel}
                onChange={(e) => setCustomMealLabel(e.target.value)}
                placeholder="Custom label (optional)"
                className="rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
              />

              <input
                type="text"
                value={newDish}
                onChange={(e) => setNewDish(e.target.value)}
                placeholder="Dish"
                className="lg:col-span-3 rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
              />

              <input
                type="text"
                list="meals-people-list"
                value={newLeadChef}
                onChange={(e) => setNewLeadChef(e.target.value)}
                placeholder="Lead chef"
                className="lg:col-span-2 rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
              />
              <NameChips
                label="Sous chef"
                names={peopleNames}
                value={newSousChef}
                onChange={setNewSousChef}
                className="lg:col-span-2 py-1"
              />
              <NameChips
                label="Cleaner"
                names={peopleNames}
                value={newCleaners}
                onChange={setNewCleaners}
                className="lg:col-span-2 py-1"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddMeal(false)}
                className="rounded-xl border border-[#DCD4C6] bg-white hover:bg-[var(--c-bg)] text-sm px-4 py-1.5 text-[#57645C] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={addingMeal}
                className="rounded-xl bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] disabled:opacity-50 text-white text-sm font-medium px-4 py-1.5 cursor-pointer"
              >
                Add Meal
              </button>
            </div>
          </form>
        )}

        {meals.length === 0 ? (
          <div className="py-10 text-center text-sm text-[#6B7770]">
            <UtensilsCrossed className="w-8 h-8 text-[#A3ACA6] mx-auto mb-2.5" />
            Set dates in Details & Crew to auto-fill dinners, or click Add Meal.
          </div>
        ) : (
          <>
            {/* Desktop Table (md+): wrapping Date & Meal cell so labels never clip */}
            <div className="hidden md:block">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#DCD4C6] text-[11px] uppercase tracking-wider text-[#637068]">
                    <th className="py-2.5 pr-4 font-semibold w-52">Date & Meal</th>
                    <th className="py-2.5 px-2 font-semibold">Dish</th>
                    <th className="py-2.5 px-2 font-semibold w-32">
                      <span className="inline-flex items-center gap-1">
                        <ChefHat className="w-3.5 h-3.5" /> Lead
                      </span>
                    </th>
                    <th className="py-2.5 px-2 font-semibold w-32">Sous</th>
                    <th className="py-2.5 px-2 font-semibold w-36">
                      <span className="inline-flex items-center gap-1">
                        <Sparkles className="w-3.5 h-3.5" /> Cleaner(s)
                      </span>
                    </th>
                    <th className="py-2.5 pl-2 w-8" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7E1D6] text-sm">
                  {meals.map((meal) => (
                    <MealRowDesktop
                      key={meal.id}
                      slug={trip.slug}
                      meal={meal}
                      names={peopleNames}
                      onRefresh={onRefresh}
                    />
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Stacked List (< md): zero horizontal clipping on Pixel 7a / iPhone */}
            <div className="md:hidden divide-y divide-[var(--c-border)] border-t border-[var(--c-border)]">
              {meals.map((meal) => (
                <MealRowMobile
                  key={meal.id}
                  slug={trip.slug}
                  meal={meal}
                  names={peopleNames}
                  onRefresh={onRefresh}
                />
              ))}
            </div>
          </>
        )}
      </section>

      {/* Grocery List & Recipe/Personal List Wizard */}
      <section className="border-t border-[var(--c-border)] pt-8 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-2xl font-semibold text-[var(--c-ink)]">Grocery List</h2>
            <div className="inline-flex rounded-xl bg-[#EFEAE0] p-1 text-xs">
              <button
                type="button"
                onClick={() => setGroceryView('aggregated')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg font-medium transition-colors cursor-pointer ${
                  groceryView === 'aggregated'
                    ? 'bg-white text-[var(--c-ink)] shadow-2xs'
                    : 'text-[#637068] hover:text-[var(--c-ink)]'
                }`}
              >
                <ShoppingBasket className="w-3.5 h-3.5" />
                Aggregated ({aggregatedGroceries.length})
              </button>
              <button
                type="button"
                onClick={() => setGroceryView('recipes')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg font-medium transition-colors cursor-pointer ${
                  groceryView === 'recipes'
                    ? 'bg-white text-[var(--c-ink)] shadow-2xs'
                    : 'text-[#637068] hover:text-[var(--c-ink)]'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                By Recipe ({recipes.length})
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={openWizard}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] text-white text-sm font-medium px-3.5 py-2 transition-colors cursor-pointer"
          >
            <Wand2 className="w-4 h-4" /> Add Recipe / Personal List
          </button>
        </div>

        {/* Recipe / Personal List Wizard */}
        {showWizard && (
          <div className="bg-[var(--c-surface)] rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--c-border)]">
              <div className="flex items-center gap-2">
                <Wand2 className="w-4 h-4 text-[var(--c-accent)]" />
                <h3 className="font-display text-lg font-semibold text-[var(--c-ink)]">
                  Add Recipe / Personal List
                </h3>
                <span className="text-xs text-[#6B7770]">Step {wizStep} of 2</span>
              </div>
              <button
                type="button"
                onClick={() => setShowWizard(false)}
                className="p-1 rounded-lg hover:bg-[#E5DEC9] text-[#57645C] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {wizStep === 1 ? (
              <div className="p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#57645C] mb-1">
                      Recipe or List Name *
                    </label>
                    <input
                      type="text"
                      value={wizName}
                      onChange={(e) => setWizName(e.target.value)}
                      placeholder="Mushroom Risotto / Alex's Snacks"
                      className="w-full rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#57645C] mb-1">
                      Meal (optional)
                    </label>
                    <select
                      value={wizMealId}
                      onChange={(e) => setWizMealId(e.target.value)}
                      className="w-full rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                    >
                      <option value="">Personal / General</option>
                      {meals.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.mealLabel}
                          {m.dish ? ` — ${m.dish}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#57645C] mb-1">
                      Scale recipe by
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[0.5, 1, 1.5, 2, 3].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setWizScale(String(preset))}
                          className={`px-2 py-1.5 rounded-lg text-xs font-medium tabular-nums border cursor-pointer ${
                            Number(wizScale) === preset
                              ? 'bg-[var(--c-accent)] text-white border-[var(--c-accent)]'
                              : 'bg-white text-[#4F5D55] border-[#DCD4C6] hover:bg-[var(--c-bg)]'
                          }`}
                        >
                          {preset}×
                        </button>
                      ))}
                      <input
                        type="number"
                        step="0.25"
                        min="0.25"
                        max="50"
                        value={wizScale}
                        onChange={(e) => setWizScale(e.target.value)}
                        className="w-16 rounded-lg border border-[#DCD4C6] bg-white px-2 py-1.5 text-xs tabular-nums focus:outline-none focus:border-[var(--c-accent)]"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#57645C] mb-1">
                    Ingredients (one per line — plurals auto-singularize)
                  </label>
                  <textarea
                    rows={6}
                    value={wizRawText}
                    onChange={(e) => setWizRawText(e.target.value)}
                    placeholder={`2 cups arborio rice\n4 yukon gold potatoes\n4 cloves garlic\n1/2 cup parmesan\nolive oil`}
                    className="w-full rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-sm font-mono focus:outline-none focus:border-[var(--c-accent)]"
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowWizard(false)}
                    className="rounded-xl border border-[#DCD4C6] bg-white hover:bg-[var(--c-bg)] text-sm px-4 py-2 text-[#57645C] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleWizardParse}
                    className="rounded-xl bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] text-white text-sm font-medium px-4 py-2 cursor-pointer"
                  >
                    Preview & Scale →
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleWizardSave} className="p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-xl px-4 py-2.5 text-xs">
                  <div>
                    <strong className="text-[var(--c-ink)]">{wizName || 'Untitled'}</strong>
                    <span className="text-[#6B7770] ml-2">({wizItems.length} items)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[#57645C] font-medium">Scale ×</span>
                    <input
                      type="number"
                      step="0.25"
                      min="0.25"
                      max="50"
                      value={wizScale}
                      onChange={(e) => setWizScale(e.target.value)}
                      className="w-16 rounded-lg border border-[#DCD4C6] bg-[var(--c-bg)] px-2 py-1 text-xs tabular-nums"
                    />
                  </div>
                </div>

                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {wizItems.map((item, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-1.5 items-center text-xs">
                      <input
                        type="number"
                        step="any"
                        min={0}
                        value={item.quantity ?? ''}
                        onChange={(e) => {
                          const val = e.target.value === '' ? null : Number(e.target.value);
                          setWizItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, quantity: val } : x)),
                          );
                        }}
                        placeholder="Qty"
                        className="col-span-2 rounded-lg border border-[#DCD4C6] bg-white px-2 py-1.5 tabular-nums"
                      />
                      <input
                        type="text"
                        value={item.unit}
                        onChange={(e) => {
                          const val = e.target.value;
                          setWizItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, unit: val } : x)),
                          );
                        }}
                        placeholder="Unit"
                        className="col-span-2 rounded-lg border border-[#DCD4C6] bg-white px-2 py-1.5"
                      />
                      <input
                        type="text"
                        required
                        value={item.name}
                        onChange={(e) => {
                          const val = e.target.value;
                          setWizItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, name: val } : x)),
                          );
                        }}
                        placeholder="Ingredient"
                        className="col-span-5 rounded-lg border border-[#DCD4C6] bg-white px-2.5 py-1.5"
                      />
                      <div className="col-span-2 text-right font-semibold text-[var(--c-accent)] tabular-nums truncate">
                        {item.quantity != null
                          ? `${formatQuantity(item.quantity * wizScaleNum)} ${item.unit}`.trim()
                          : '—'}
                      </div>
                      <button
                        type="button"
                        onClick={() => setWizItems((prev) => prev.filter((_, i) => i !== idx))}
                        className="col-span-1 p-1 rounded hover:bg-[#FDF4F0] text-[#9E4B32] flex justify-center cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    onClick={() =>
                      setWizItems((prev) => [...prev, { name: '', quantity: 1, unit: '' }])
                    }
                    className="text-xs font-medium text-[var(--c-accent)] hover:underline cursor-pointer"
                  >
                    + Add row
                  </button>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setWizStep(1)}
                      className="rounded-xl border border-[#DCD4C6] bg-white hover:bg-[var(--c-bg)] text-sm px-4 py-2 text-[#57645C] cursor-pointer"
                    >
                      ← Back
                    </button>
                    <button
                      type="submit"
                      disabled={savingRecipe}
                      className="rounded-xl bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] disabled:opacity-50 text-white text-sm font-medium px-5 py-2 cursor-pointer"
                    >
                      {savingRecipe ? 'Saving...' : 'Save List'}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        )}

        {/* Aggregated View with direct Misc quick-add */}
        {groceryView === 'aggregated' ? (
          <div className="space-y-4">
            <form onSubmit={handleAddMiscItem} className="flex gap-2">
              <input
                type="text"
                value={miscInput}
                onChange={(e) => setMiscInput(e.target.value)}
                placeholder="Quick-add to Misc (e.g. 2 bags ice, paper towels, 4 lemons)..."
                className="flex-1 min-w-0 rounded-xl border border-[#DCD4C6] bg-white px-3.5 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
              />
              <button
                type="submit"
                disabled={addingMisc || !miscInput.trim()}
                className="inline-flex items-center gap-1 rounded-xl bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] disabled:opacity-40 text-white text-sm font-medium px-3.5 py-2 cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" /> Misc
              </button>
            </form>

            {aggregatedGroceries.length === 0 ? (
              <div className="py-10 text-center text-sm text-[#6B7770]">
                <ShoppingBasket className="w-8 h-8 text-[#A3ACA6] mx-auto mb-2.5" />
                No groceries yet.
              </div>
            ) : (
              <ul className="divide-y divide-[#E7E1D6] border-t border-[#E7E1D6]">
                {aggregatedGroceries.map((item) => {
                  const qtyStr = item.quantities
                    .map((q) => {
                      if (q.amount === null) return '';
                      return `${formatQuantity(q.amount)}${q.unit ? ` ${q.unit}` : ''}`;
                    })
                    .filter(Boolean)
                    .join(' + ');

                  return (
                    <li
                      key={item.key}
                      className="py-3 flex flex-wrap items-center justify-between gap-2"
                    >
                      <label className="flex items-center gap-3 min-w-0 cursor-pointer select-none flex-1">
                        <input
                          type="checkbox"
                          checked={item.allChecked}
                          onChange={(e) =>
                            void handleToggleAggregated(item.ingredientIds, e.target.checked)
                          }
                          className="w-4 h-4 rounded accent-[var(--c-accent)] shrink-0"
                        />
                        <span
                          className={`text-sm font-medium break-words ${
                            item.allChecked ? 'line-through text-[#8D9791]' : 'text-[var(--c-ink)]'
                          }`}
                        >
                          {qtyStr && (
                            <span className="font-semibold text-[var(--c-accent)] tabular-nums mr-2">
                              {qtyStr}
                            </span>
                          )}
                          <LinkifiedText inline text={item.displayName} />
                        </span>
                      </label>

                      <div className="flex flex-wrap gap-1 justify-end shrink-0">
                        {item.sources.map((src) => (
                          <button
                            key={src.recipeId}
                            type="button"
                            onClick={() => setGroceryView('recipes')}
                            className="text-[11px] px-2 py-0.5 rounded-full bg-[#EFEAE0] hover:bg-[var(--c-border)] text-[#57645C] cursor-pointer"
                          >
                            {src.recipeName}
                          </button>
                        ))}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : recipes.length === 0 ? (
          <div className="py-10 text-center text-sm text-[#6B7770]">
            <BookOpen className="w-8 h-8 text-[#A3ACA6] mx-auto mb-2.5" />
            No recipes or lists yet.
          </div>
        ) : (
          <div className="divide-y divide-[var(--c-border)] border-t border-[var(--c-border)]">
            {recipes.map((recipe) => (
              <RecipeSection
                key={recipe.id}
                slug={trip.slug}
                recipe={recipe}
                linkedMeal={recipe.mealId ? mealsById.get(recipe.mealId) ?? null : null}
                onRefresh={onRefresh}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function RecipeSection({
  slug,
  recipe,
  linkedMeal,
  onRefresh,
}: {
  slug: string;
  recipe: Recipe;
  linkedMeal: Meal | null;
  onRefresh: () => Promise<void>;
}) {
  const [scaleInput, setScaleInput] = useState(String(recipe.scale));
  const [quickIng, setQuickIng] = useState('');

  useEffect(() => {
    setScaleInput(String(recipe.scale));
  }, [recipe.scale]);

  const handleScaleChange = async (nextVal: string) => {
    setScaleInput(nextVal);
    const num = Number.parseFloat(nextVal);
    if (!Number.isFinite(num) || num <= 0 || num === recipe.scale) return;
    await api.updateRecipe(slug, recipe.id, { scale: num });
    await onRefresh();
  };

  const handleAddQuickIng = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseIngredientLines(quickIng)[0];
    if (!parsed) return;
    await api.addRecipeIngredient(slug, recipe.id, {
      name: parsed.name,
      quantity: parsed.quantity,
      unit: parsed.unit,
    });
    setQuickIng('');
    await onRefresh();
  };

  const handleToggleIng = async (id: string, checked: boolean) => {
    await api.updateIngredient(slug, id, { checked });
    await onRefresh();
  };

  const handleDeleteIng = async (id: string) => {
    await api.deleteIngredient(slug, id);
    await onRefresh();
  };

  const handleDeleteRecipe = async () => {
    if (!window.confirm(`Delete "${recipe.name}" and all its items?`)) return;
    await api.deleteRecipe(slug, recipe.id);
    await onRefresh();
  };

  return (
    <div className="py-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <h3 className="font-semibold text-[var(--c-ink)] break-words">
            <LinkifiedText inline text={recipe.name} />
          </h3>
          {linkedMeal && (
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--c-accent-soft)] text-[var(--c-accent)] break-words">
              <LinkifiedText inline text={linkedMeal.mealLabel} />
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <label className="inline-flex items-center gap-1 text-xs bg-white border border-[#DCD4C6] rounded-lg px-2 py-1">
            <span className="text-[#6B7770]">×</span>
            <input
              type="number"
              step="0.25"
              min="0.25"
              max="50"
              value={scaleInput}
              onChange={(e) => void handleScaleChange(e.target.value)}
              aria-label={`Scale ${recipe.name}`}
              className="w-12 bg-transparent font-semibold tabular-nums text-[var(--c-ink)] focus:outline-none"
            />
          </label>
          <button
            type="button"
            onClick={handleDeleteRecipe}
            className="p-1.5 rounded-lg text-[#9E4B32] hover:bg-[#FDF4F0] cursor-pointer"
            title="Delete list"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <ul className="divide-y divide-[#EFEAE0] text-sm">
        {recipe.ingredients.map((ing) => {
          const scaledQty =
            ing.quantity !== null ? formatQuantity(ing.quantity * recipe.scale) : '';
          return (
            <li key={ing.id} className="py-1.5 flex items-center justify-between gap-2">
              <label className="flex items-center gap-2.5 cursor-pointer flex-1 min-w-0">
                <input
                  type="checkbox"
                  checked={ing.checked}
                  onChange={(e) => void handleToggleIng(ing.id, e.target.checked)}
                  className="accent-[var(--c-accent)] rounded shrink-0"
                />
                <span className={`break-words ${ing.checked ? 'line-through text-[#8D9791]' : 'text-[var(--c-ink)]'}`}>
                  {scaledQty && (
                    <strong className="text-[var(--c-accent)] tabular-nums mr-1.5">
                      {scaledQty} {ing.unit}
                    </strong>
                  )}
                  <LinkifiedText inline text={ing.name} />
                </span>
              </label>
              <button
                type="button"
                onClick={() => void handleDeleteIng(ing.id)}
                className="p-1 rounded hover:bg-[#FDF4F0] text-[#9E4B32] cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </li>
          );
        })}
      </ul>

      <form onSubmit={handleAddQuickIng} className="flex gap-1.5 max-w-md">
        <input
          type="text"
          value={quickIng}
          onChange={(e) => setQuickIng(e.target.value)}
          placeholder="Add item (e.g. 2 tbsp butter)..."
          className="flex-1 rounded-lg border border-[#DCD4C6] bg-white px-2.5 py-1.5 text-xs focus:outline-none focus:border-[var(--c-accent)]"
        />
        <button
          type="submit"
          className="rounded-lg bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] text-white text-xs font-medium px-2.5 py-1.5 cursor-pointer"
        >
          <Check className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
}

function useMealRowState(slug: string, meal: Meal, onRefresh: () => Promise<void>) {
  const [mealLabel, setMealLabel] = useState(meal.mealLabel);
  const [dish, setDish] = useState(meal.dish);
  const [leadChef, setLeadChef] = useState(meal.leadChef);

  useEffect(() => {
    setMealLabel(meal.mealLabel);
    setDish(meal.dish);
    setLeadChef(meal.leadChef);
  }, [meal.mealLabel, meal.dish, meal.leadChef]);

  const saveIfChanged = async () => {
    if (
      mealLabel.trim() === meal.mealLabel &&
      dish.trim() === meal.dish &&
      leadChef.trim() === meal.leadChef
    ) {
      return;
    }
    if (!mealLabel.trim()) {
      setMealLabel(meal.mealLabel);
      return;
    }
    await api.updateMeal(slug, meal.id, {
      mealLabel: mealLabel.trim(),
      dish: dish.trim(),
      leadChef: leadChef.trim(),
    });
    await onRefresh();
  };

  const saveNames = async (patch: { sousChef?: string; cleaners?: string }) => {
    await api.updateMeal(slug, meal.id, patch);
    await onRefresh();
  };

  const handleDelete = async () => {
    await api.deleteMeal(slug, meal.id);
    await onRefresh();
  };

  return {
    mealLabel,
    setMealLabel,
    dish,
    setDish,
    leadChef,
    setLeadChef,
    saveNames,
    saveIfChanged,
    handleDelete,
  };
}

function MealRowDesktop({
  slug,
  meal,
  names,
  onRefresh,
}: {
  slug: string;
  meal: Meal;
  names: string[];
  onRefresh: () => Promise<void>;
}) {
  const m = useMealRowState(slug, meal, onRefresh);
  const [editingLabel, setEditingLabel] = useState(false);

  return (
    <tr className="align-middle">
      <td className="py-3 pr-4">
        {editingLabel ? (
          <input
            type="text"
            autoFocus
            value={m.mealLabel}
            onChange={(e) => m.setMealLabel(e.target.value)}
            onBlur={() => {
              setEditingLabel(false);
              void m.saveIfChanged();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
            className="w-full font-semibold text-[var(--c-ink)] bg-white rounded-md px-2 py-1 ring-1 ring-[var(--c-accent)] focus:outline-none"
          />
        ) : (
          <div className="group flex items-start gap-1">
            <div
              onClick={(e) => {
                if ((e.target as HTMLElement).closest('a')) return;
                setEditingLabel(true);
              }}
              className="min-w-0 flex-1 text-left font-semibold text-[var(--c-ink)] whitespace-normal break-words leading-snug hover:text-[var(--c-accent)] cursor-text"
            >
              <LinkifiedText inline text={m.mealLabel} />
            </div>
            <button
              type="button"
              onClick={() => setEditingLabel(true)}
              aria-label={`Edit ${m.mealLabel}`}
              title="Edit meal label"
              className="p-1 rounded text-[#85918A] [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus:opacity-100 focus:opacity-100 hover:text-[var(--c-accent)] cursor-pointer shrink-0"
            >
              <Pencil className="w-3 h-3" />
            </button>
          </div>
        )}
      </td>
      <td className="py-2.5 px-2">
        <input
          type="text"
          value={m.dish}
          onChange={(e) => m.setDish(e.target.value)}
          onBlur={m.saveIfChanged}
          placeholder="Dish..."
          className="w-full text-[var(--c-ink)] bg-transparent rounded-md px-2 py-1 hover:bg-[var(--c-surface)] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[var(--c-accent)]"
        />
        <FieldLinks text={m.dish} className="px-2 pt-0.5" />
      </td>
      <td className="py-2.5 px-2">
        <input
          type="text"
          list="meals-people-list"
          value={m.leadChef}
          onChange={(e) => m.setLeadChef(e.target.value)}
          onBlur={m.saveIfChanged}
          placeholder="Lead..."
          className="w-full text-[#4F5D55] bg-transparent rounded-md px-2 py-1 hover:bg-[var(--c-surface)] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[var(--c-accent)]"
        />
      </td>
      <td className="py-2.5 px-2">
        <NameChips
          label="Sous chef"
          names={names}
          value={meal.sousChef}
          onChange={(sousChef) => void m.saveNames({ sousChef })}
        />
      </td>
      <td className="py-2.5 px-2">
        <NameChips
          label="Cleaner"
          names={names}
          value={meal.cleaners}
          onChange={(cleaners) => void m.saveNames({ cleaners })}
        />
      </td>
      <td className="py-2.5 pl-2 text-right">
        <button
          type="button"
          onClick={m.handleDelete}
          className="p-1.5 rounded-lg text-[#9E4B32] hover:bg-[#FDF4F0] cursor-pointer"
          title="Delete meal"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </td>
    </tr>
  );
}

function MealRowMobile({
  slug,
  meal,
  names,
  onRefresh,
}: {
  slug: string;
  meal: Meal;
  names: string[];
  onRefresh: () => Promise<void>;
}) {
  const m = useMealRowState(slug, meal, onRefresh);

  return (
    <div className="py-4 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <span className="font-semibold text-[var(--c-ink)] leading-snug break-words min-w-0">
          <LinkifiedText inline text={m.mealLabel} />
        </span>
        <button
          type="button"
          onClick={m.handleDelete}
          className="p-1 rounded-lg text-[#9E4B32] hover:bg-[#FDF4F0] cursor-pointer shrink-0"
          title="Delete meal"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      <div>
        <input
          type="text"
          value={m.dish}
          onChange={(e) => m.setDish(e.target.value)}
          onBlur={m.saveIfChanged}
          placeholder="Dish..."
          className="w-full rounded-lg border border-[#E5DEC9] bg-white px-3 py-1.5 text-sm text-[var(--c-ink)] focus:outline-none focus:border-[var(--c-accent)]"
        />
        <FieldLinks text={m.dish} className="mt-1 px-1" />
      </div>

      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-2 gap-y-1.5 text-xs">
        <span className="text-[11px] uppercase tracking-wider font-semibold text-[#637068]">Lead</span>
        <input
          type="text"
          list="meals-people-list"
          value={m.leadChef}
          onChange={(e) => m.setLeadChef(e.target.value)}
          onBlur={m.saveIfChanged}
          placeholder="Lead chef"
          className="w-full rounded-lg border border-[#E5DEC9] bg-white px-2.5 py-1 text-xs focus:outline-none focus:border-[var(--c-accent)]"
        />
        <span className="text-[11px] uppercase tracking-wider font-semibold text-[#637068]">Sous</span>
        <NameChips
          label="Sous chef"
          names={names}
          value={meal.sousChef}
          onChange={(sousChef) => void m.saveNames({ sousChef })}
        />
        <span className="text-[11px] uppercase tracking-wider font-semibold text-[#637068]">
          Cleaners
        </span>
        <NameChips
          label="Cleaner"
          names={names}
          value={meal.cleaners}
          onChange={(cleaners) => void m.saveNames({ cleaners })}
        />
      </div>
    </div>
  );
}

/**
 * Any number of names as removable chips (styled like the dietary labels), stored as a
 * comma-separated string. "+" opens an input that suggests crew names; Enter adds one.
 */
function NameChips({
  label,
  names,
  value,
  onChange,
  className = '',
}: {
  label: string;
  names: string[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const listId = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const picked = value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const save = (next: string[]) => onChange(next.join(', '));

  const add = () => {
    const name = (draft ?? '').replace(/,/g, ' ').trim();
    setDraft(null);
    if (name && !picked.some((p) => p.toLowerCase() === name.toLowerCase())) {
      save([...picked, name]);
    }
  };

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {picked.map((name) => (
        <span
          key={name}
          className="inline-flex items-center gap-1 rounded-full bg-white border border-[#E5DEC9] pl-2.5 pr-1 py-0.5 text-xs text-[var(--c-ink)]"
        >
          {name}
          <button
            type="button"
            onClick={() => save(picked.filter((p) => p !== name))}
            className="p-0.5 rounded-full hover:bg-[#F5E6D6] text-[#9C6C54] cursor-pointer"
            title={`Remove ${name}`}
          >
            <X className="w-3 h-3" />
          </button>
        </span>
      ))}
      {draft === null ? (
        <button
          type="button"
          onClick={() => setDraft('')}
          className="inline-flex items-center gap-1 rounded-full border border-dashed border-[#CFC6B6] px-2 py-0.5 text-xs text-[#6B7770] hover:bg-white cursor-pointer"
          title={`Add ${label.toLowerCase()}`}
        >
          <Plus className="w-3 h-3" />
          {picked.length === 0 && label}
        </button>
      ) : (
        <>
          <input
            autoFocus
            type="text"
            list={listId}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={add}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.currentTarget.blur();
              }
              if (e.key === 'Escape') setDraft(null);
            }}
            placeholder={label}
            aria-label={`Add ${label.toLowerCase()}`}
            className="w-28 rounded-full border border-[#E5DEC9] bg-white px-2.5 py-0.5 text-xs focus:outline-none focus:border-[var(--c-accent)]"
          />
          <datalist id={listId}>
            {names
              .filter((n) => !picked.includes(n))
              .map((n) => (
                <option key={n} value={n} />
              ))}
          </datalist>
        </>
      )}
    </div>
  );
}
