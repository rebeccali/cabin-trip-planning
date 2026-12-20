import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Backpack,
  BedDouble,
  Calendar,
  Car,
  Check,
  Compass,
  Home,
  Lock,
  MapPin,
  Plane,
  Settings2,
  Receipt,
  Trees,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import { THEMES, type ThemeId } from '../../shared/themes.js';
import type { TripGateResponse, TripState } from '../../shared/types.js';
import { api, ApiError } from '../lib/api';
import { formatDateRange } from '../lib/format';
import { ActivitiesTab } from '../components/ActivitiesTab';
import { BedsTab } from '../components/BedsTab';
import { SiteUpdateButton } from '../components/SiteUpdateButton';
import { FlightsTab, FlightList } from '../components/FlightsTab';
import { CarpoolTab } from '../components/CarpoolTab';
import { DetailsTab } from '../components/DetailsTab';
import { ExpensesTab } from '../components/ExpensesTab';
import { MealsTab } from '../components/MealsTab';
import { PackingTab, packingItemCount } from '../components/PackingTab';
import { StaysTab } from '../components/StaysTab';
import { LinkifiedText } from '../components/LinkifiedText';

export type TripTab =
  | 'flights'
  | 'stays'
  | 'details'
  | 'carpool'
  | 'activities'
  | 'meals'
  | 'packing'
  | 'expenses'
  | 'beds';

interface TripPageProps {
  slug: string;
  activeTab: TripTab | null;
  navigate: (to: string) => void;
}

export function TripPage({ slug, activeTab, navigate }: TripPageProps) {
  const [gate, setGate] = useState<TripGateResponse | null>(null);
  const [state, setState] = useState<TripState | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [password, setPassword] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const paletteRef = useRef<HTMLDivElement | null>(null);

  const refreshState = useCallback(async () => {
    try {
      const next = await api.getTripState(slug);
      setState(next);
      document.title = `${next.trip.title} — Cabin Trip Planner`;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setState(null);
        setGate((prev) => (prev ? { ...prev, authenticated: false } : null));
      }
    }
  }, [slug]);

  // Apply per-trip color palette to document root
  const currentTheme: ThemeId = state?.trip.theme ?? 'pine';
  useEffect(() => {
    document.documentElement.dataset.theme = currentTheme;
    return () => {
      document.documentElement.dataset.theme = 'pine';
    };
  }, [currentTheme]);

  // Close palette popover on outside click / Escape
  useEffect(() => {
    if (!paletteOpen) return;
    const onDown = (e: MouseEvent) => {
      if (paletteRef.current && !paletteRef.current.contains(e.target as Node)) {
        setPaletteOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPaletteOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [paletteOpen]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setNotFound(false);
    setState(null);

    api
      .getTripGate(slug)
      .then(async (g) => {
        if (!active) return;
        setGate(g);
        if (g.title) document.title = `${g.title} — Cabin Trip Planner`;
        if (g.authenticated) {
          const s = await api.getTripState(slug);
          if (active) setState(s);
        }
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 404) {
          setNotFound(true);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug]);

  useEffect(() => {
    if (!state) return;
    const es = new EventSource(`/api/trips/${encodeURIComponent(slug)}/events`);
    es.addEventListener('trip_update', () => {
      void refreshState();
    });

    return () => {
      es.close();
    };
  }, [slug, Boolean(state), refreshState]);

  const handleToggleBeds = async (enabled: boolean) => {
    setState((prev) => (prev ? { ...prev, trip: { ...prev.trip, bedsEnabled: enabled } } : prev));
    await api.updateTripDetails(slug, { bedsEnabled: enabled });
    await refreshState();
  };

  const handleSelectTheme = async (theme: ThemeId) => {
    setPaletteOpen(false);
    document.documentElement.dataset.theme = theme;
    setState((prev) => (prev ? { ...prev, trip: { ...prev.trip, theme } } : prev));
    await api.updateTripDetails(slug, { theme });
    await refreshState();
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockError(null);
    setUnlocking(true);
    try {
      await api.unlockTrip(slug, password);
      setPassword('');
      const s = await api.getTripState(slug);
      setState(s);
      setGate((prev) => (prev ? { ...prev, authenticated: true } : null));
    } catch (err) {
      setUnlockError(err instanceof ApiError ? err.message : 'Incorrect password');
    } finally {
      setUnlocking(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-[#57645C]">
        Loading trip...
      </div>
    );
  }

  if (notFound || !gate?.exists) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-4 text-center">
        <Trees className="w-10 h-10 text-[#85918A] mb-3" />
        <h1 className="text-2xl font-semibold text-[var(--c-ink)]">Trip not found</h1>
        <p className="text-sm text-[#6B7770] mt-1">
          No trip exists at <span className="font-mono">/{slug}</span>.
        </p>
        <button
          type="button"
          onClick={() => navigate('/admin')}
          className="mt-5 text-sm text-[var(--c-accent)] hover:underline cursor-pointer"
        >
          Go to organizer home
        </button>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4 py-12">
        <form
          onSubmit={handleUnlock}
          className="w-full max-w-sm bg-white border border-[var(--c-border)] rounded-2xl shadow-sm p-8 space-y-5"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--c-accent)] text-white flex items-center justify-center">
              <Lock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-wider text-[#85918A]">Private Trip</p>
              <h1 className="text-xl font-semibold text-[var(--c-ink)] truncate">
                {gate.title || slug}
              </h1>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#57645C] mb-1.5">
              Trip password
            </label>
            <input
              type="password"
              required
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Shared passphrase"
              className="w-full rounded-xl border border-[#DCD4C6] bg-[var(--c-bg)] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--c-accent)]/25 focus:border-[var(--c-accent)]"
            />
          </div>

          {unlockError && (
            <div className="rounded-xl border border-[#DFB6A8] bg-[#FDF4F0] px-3.5 py-2.5 text-xs text-[#8F3A1E]">
              {unlockError}
            </div>
          )}

          <button
            type="submit"
            disabled={unlocking}
            className="w-full rounded-xl bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] disabled:opacity-50 text-white text-sm font-medium py-2.5 transition-colors cursor-pointer"
          >
            {unlocking ? 'Checking...' : 'Enter Trip'}
          </button>
        </form>
      </div>
    );
  }

  const chosenStay = state.stays.find((s) => s.id === state.trip.chosenStayId) ?? null;

  const planning = state.trip.flightsEnabled && !state.trip.flightsFinalized;
  const selected = state.flights.filter(f => f.selected);
  const requestedTab = activeTab === 'flights' && !planning
    ? 'carpool'
    : activeTab === 'beds' && !state.trip.bedsEnabled ? null : activeTab;
  const resolvedTab: TripTab =
    chosenStay && (requestedTab === null || requestedTab === 'stays')
      ? 'details'
      : requestedTab ?? 'stays';

  const tabs: Array<{
    id: TripTab;
    label: string;
    shortLabel?: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    ...(!chosenStay
      ? [{ id: 'stays' as const, label: 'Stays', icon: Home, badge: state.stays.length }]
      : []),
    ...(planning
      ? [{ id: 'flights' as const, label: 'Flights', icon: Plane, badge: state.flights.length }]
      : []),
    {
      id: 'details',
      label: 'Details & Crew',
      shortLabel: 'Crew',
      icon: Users,
      badge: state.people.length,
    },
    {
      id: 'carpool',
      label: selected.length ? 'Transport' : 'Carpooling',
      shortLabel: selected.length ? 'Transport' : 'Carpool',
      icon: Car,
      badge: Math.max(
        state.carpools.filter((c) => c.direction === 'there').length,
        state.carpools.filter((c) => c.direction === 'back').length,
      ),
    },
    { id: 'activities', label: 'Activities', icon: Compass, badge: state.activities.length },
    { id: 'meals', label: 'Meals', icon: UtensilsCrossed, badge: state.meals.length },
    {
      id: 'packing',
      label: 'Stuff to bring',
      shortLabel: 'Bring',
      icon: Backpack,
      badge: packingItemCount(state.trip),
    },
    { id: 'expenses', label: 'Expenses', icon: Receipt, badge: state.expenses.length },
    ...(state.trip.bedsEnabled ? [{ id: 'beds' as const, label: 'Beds', icon: BedDouble }] : []),
  ];

  const activeThemeDef = THEMES.find((t) => t.id === currentTheme) ?? THEMES[0]!;

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-20 bg-[var(--c-bg)]/95 backdrop-blur border-b border-[var(--c-border)]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-3.5 pb-0">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
            <div className="flex items-center gap-3 min-w-0">
              {state.isAdmin && (
                <button
                  type="button"
                  onClick={() => navigate('/admin')}
                  className="p-1.5 rounded-lg border border-[var(--c-border)] bg-white hover:bg-[var(--c-surface)] text-[#57645C] cursor-pointer"
                  title="Back to all trips"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              <div className="w-9 h-9 rounded-xl bg-[var(--c-accent)] text-white flex items-center justify-center shrink-0">
                <Trees className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h1 className="text-xl sm:text-2xl font-semibold text-[var(--c-ink)] truncate leading-tight">
                  <LinkifiedText inline text={state.trip.title} />
                </h1>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#6B7770] mt-0.5">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3 h-3" />
                    <LinkifiedText
                      inline
                      text={formatDateRange(state.trip.startDate, state.trip.endDate)}
                    />
                  </span>
                  {(state.trip.address || chosenStay?.location) && (
                    <span className="inline-flex items-center gap-1 truncate max-w-[260px]">
                      <MapPin className="w-3 h-3 text-[var(--c-highlight)]" />
                      <LinkifiedText inline text={state.trip.address || chosenStay?.location || ''} />
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs text-[#6B7770]">
              {/* Per-trip Color Palette Tooltip Picker */}
              <div className="relative" ref={paletteRef}>
                <button
                  type="button"
                  onClick={() => setPaletteOpen((v) => !v)}
                  title="Trip settings: colors and optional tabs"
                  aria-label="Trip settings"
                  aria-expanded={paletteOpen}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[var(--c-border)] bg-white hover:bg-[var(--c-surface)] text-[var(--c-ink)] transition-colors cursor-pointer"
                >
                  <Settings2 className="w-3.5 h-3.5 text-[var(--c-accent)]" />
                  <span className="flex items-center -space-x-1">
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-white"
                      style={{ backgroundColor: activeThemeDef.swatches[1] }}
                    />
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-white"
                      style={{ backgroundColor: activeThemeDef.swatches[2] }}
                    />
                  </span>
                </button>

                {paletteOpen && (
                  <div className="absolute right-0 mt-2 w-56 rounded-2xl border border-[var(--c-border)] bg-white shadow-lg p-2 z-30">
                    <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#6B7770]">
                      Colors
                    </div>
                    <div className="space-y-0.5">
                      {THEMES.map((theme) => {
                        const selected = theme.id === currentTheme;
                        return (
                          <button
                            key={theme.id}
                            type="button"
                            onClick={() => void handleSelectTheme(theme.id)}
                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-xs transition-colors cursor-pointer ${
                              selected
                                ? 'bg-[var(--c-surface)] text-[var(--c-ink)] font-semibold'
                                : 'text-[#4F5D55] hover:bg-[#F7F5F0]'
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              <span className="flex items-center gap-0.5">
                                {theme.swatches.map((hex, i) => (
                                  <span
                                    key={i}
                                    className="w-3.5 h-3.5 rounded-full border border-black/10"
                                    style={{ backgroundColor: hex }}
                                  />
                                ))}
                              </span>
                              <span>{theme.name}</span>
                            </span>
                            {selected && <Check className="w-3.5 h-3.5 text-[var(--c-accent)]" />}
                          </button>
                        );
                      })}
                    </div>
                    <div className="mt-1.5 border-t border-[var(--c-border)] pt-1.5">
                      <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#6B7770]">
                        Optional tabs
                      </div>
                      <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-xs text-[#4F5D55] hover:bg-[#F7F5F0] cursor-pointer">
                        <span className="inline-flex items-center gap-2">
                          <BedDouble className="w-3.5 h-3.5 text-[var(--c-accent)]" /> Beds
                        </span>
                        <input
                          type="checkbox"
                          checked={state.trip.bedsEnabled}
                          onChange={(e) => void handleToggleBeds(e.target.checked)}
                          className="accent-[var(--c-accent)] w-4 h-4 cursor-pointer"
                        />
                      </label>
                    </div>
                  </div>
                )}
              </div>

              {state.isAdmin && <SiteUpdateButton />}
            </div>
          </div>

          {/* Phones and tablets: one row of icon-over-label tabs so every tab is visible. */}
          <nav
            className="grid lg:flex items-center lg:gap-1 lg:flex-wrap -mb-px"
            style={{
              // Up to 7 tabs fit one row on a 375px phone; more wrap into even rows.
              gridTemplateColumns: `repeat(${tabs.length > 7 ? Math.ceil(tabs.length / 2) : tabs.length}, minmax(0, 1fr))`,
            }}
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = resolvedTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => navigate(`/${slug}/${tab.id}`)}
                  className={`flex flex-col lg:flex-row items-center gap-1 lg:gap-2 px-1 lg:px-2 py-2 lg:py-2.5 text-[11px] lg:text-sm font-medium border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                    isActive
                      ? 'border-[var(--c-accent)] text-[var(--c-ink)]'
                      : 'border-transparent text-[#6B7770] hover:text-[var(--c-ink)] hover:border-[var(--c-border)]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span className="lg:hidden tracking-tight">{tab.shortLabel ?? tab.label}</span>
                  <span className="hidden lg:inline">{tab.label}</span>
                  {typeof tab.badge === 'number' && tab.badge > 0 && (
                    <span
                      className={`hidden lg:inline text-[11px] tabular-nums px-1.5 py-0.2 rounded-full ${
                        isActive
                          ? 'bg-[var(--c-accent-soft)] text-[var(--c-accent)]'
                          : 'bg-[var(--c-surface)] text-[#6B7770]'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-7">
        {resolvedTab === 'stays' && (
          <StaysTab state={state} onRefresh={refreshState} navigate={navigate} />
        )}
        {resolvedTab === 'details' && (
          <DetailsTab state={state} onRefresh={refreshState} navigate={navigate} />
        )}
        {resolvedTab === 'flights' && <FlightsTab state={state} onRefresh={refreshState} />}
        {resolvedTab === 'carpool' && (
          <>
            {selected.length > 0 && (
              <section className="mb-8 space-y-4">
                <h2 className="text-2xl font-semibold text-[var(--c-ink)]">Selected flights</h2>
                <FlightList flights={selected} people={state.people} />
              </section>
            )}
            <CarpoolTab state={state} onRefresh={refreshState} />
          </>
        )}
        {resolvedTab === 'activities' && <ActivitiesTab state={state} onRefresh={refreshState} />}
        {resolvedTab === 'meals' && <MealsTab state={state} onRefresh={refreshState} />}
        {resolvedTab === 'packing' && <PackingTab state={state} onRefresh={refreshState} />}
        {resolvedTab === 'expenses' && <ExpensesTab state={state} onRefresh={refreshState} />}
        {resolvedTab === 'beds' && <BedsTab state={state} onRefresh={refreshState} />}
      </main>
    </div>
  );
}
