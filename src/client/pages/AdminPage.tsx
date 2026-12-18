import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  ExternalLink,
  KeyRound,
  LogOut,
  MapPin,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  Trees,
} from 'lucide-react';
import type { AuthMeResponse, TripSummary } from '../../shared/types.js';
import { api, ApiError } from '../lib/api';
import { formatDateRange, slugifyTitle } from '../lib/format';
import { LinkifiedText } from '../components/LinkifiedText';

interface AdminPageProps {
  navigate: (to: string) => void;
}

const AUTH_ERRORS: Record<string, string> = {
  not_configured: 'Google OAuth is not configured on the server yet. Check .env settings.',
  oauth_denied: 'Google sign-in was cancelled.',
  invalid_state: 'Sign-in session expired. Please try again.',
  token_exchange_failed: 'Could not verify sign-in with Google. Check OAuth credentials.',
  missing_token: 'Google sign-in did not return an access token.',
  userinfo_failed: 'Could not read Google account profile.',
  unauthorized_account: 'This Google account is not authorized to access the organizer dashboard.',
};

const PASSPHRASE_WORDS = [
  'pine', 'cedar', 'birch', 'maple', 'summit', 'timber', 'hearth', 'brook',
  'spruce', 'ridge', 'aspen', 'cabin', 'ember', 'trail', 'creek', 'alpine',
];

function generatePassphrase(): string {
  const arr = new Uint32Array(3);
  crypto.getRandomValues(arr);
  const w1 = PASSPHRASE_WORDS[arr[0]! % PASSPHRASE_WORDS.length]!;
  const w2 = PASSPHRASE_WORDS[arr[1]! % PASSPHRASE_WORDS.length]!;
  const num = 10 + (arr[2]! % 90);
  return `${w1}-${w2}-${num}`;
}

/** 12 random base-36 characters (~62 bits): the link itself is the key for open trips. */
function randomSlugSuffix(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => (b % 36).toString(36)).join('');
}

function buildSlug(title: string, suffix: string): string {
  const prefix = slugifyTitle(title).slice(0, 50 - suffix.length - 1).replace(/-+$/, '');
  return prefix ? `${prefix}-${suffix}` : suffix;
}

export function AdminPage({ navigate }: AdminPageProps) {
  const [auth, setAuth] = useState<AuthMeResponse | null>(null);
  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(() => {
    const code = new URLSearchParams(window.location.search).get('auth_error');
    return code ? AUTH_ERRORS[code] ?? 'Authentication failed.' : null;
  });

  // New trip form
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [slugSuffix, setSlugSuffix] = useState(() => randomSlugSuffix());
  const [slug, setSlug] = useState(() => buildSlug('', slugSuffix));
  const [slugTouched, setSlugTouched] = useState(false);
  const [flightsEnabled, setFlightsEnabled] = useState(false);
  const [savingFlights, setSavingFlights] = useState<string | null>(null);

  async function toggleFlights(trip: TripSummary, key: 'flightsEnabled' | 'flightsFinalized') {
    setSavingFlights(trip.id);
    setError(null);
    const change = { [key]: !trip[key] };
    try {
      await api.updateTripAdmin(trip.id, change);
      setTrips(current => current.map(t => t.id === trip.id ? { ...t, ...change } : t));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update flight settings');
    } finally {
      setSavingFlights(null);
    }
  }

  const [originCity, setOriginCity] = useState('');
  const [requirePassword, setRequirePassword] = useState(true);
  const [password, setPassword] = useState(() => generatePassphrase());
  const [creating, setCreating] = useState(false);

  // Per-card UI state
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingPwId, setEditingPwId] = useState<string | null>(null);
  const [newPwValue, setNewPwValue] = useState('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const me = await api.getMe();
      setAuth(me);
      if (me.authenticated) {
        const res = await api.listTrips();
        setTrips(res.trips);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleTitleChange = (val: string) => {
    setTitle(val);
    if (!slugTouched) {
      setSlug(buildSlug(val, slugSuffix));
    }
  };

  const handleCreateTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreating(true);
    try {
      const created = await api.createTrip({
        title: title.trim(),
        slug: slug.trim().toLowerCase(),
        password: requirePassword ? password : '',
        flightsEnabled,
        originCity: originCity.trim(),
      });
      const nextSuffix = randomSlugSuffix();
      setTitle('');
      setSlugSuffix(nextSuffix);
      setSlug(buildSlug('', nextSuffix));
      setSlugTouched(false);
      setRequirePassword(true);
      setFlightsEnabled(false);
      setOriginCity('');
      setPassword(generatePassphrase());
      setShowCreate(false);
      await loadDashboard();
      navigate(`/${created.slug}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create trip');
    } finally {
      setCreating(false);
    }
  };

  const handleCopyInvite = async (trip: TripSummary) => {
    const url = `${window.location.origin}/${trip.slug}`;
    const text = trip.password
      ? `${trip.title}\nLink: ${url}\nPassword: ${trip.password}`
      : `${trip.title}\nLink: ${url}`;
    await navigator.clipboard.writeText(text);
    setCopiedId(trip.id);
    setTimeout(() => setCopiedId((cur) => (cur === trip.id ? null : cur)), 2000);
  };

  // An empty value removes the password and makes the trip open to anyone with the link.
  const handleUpdatePassword = async (tripId: string, value: string) => {
    if (value !== '' && value.length < 10) {
      setError('Trip passwords need at least 10 characters.');
      return;
    }
    setError(null);
    try {
      await api.updateTripAdmin(tripId, { password: value });
      setEditingPwId(null);
      setNewPwValue('');
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update password');
    }
  };

  const handleDeleteTrip = async (trip: TripSummary) => {
    const confirmed = window.confirm(
      `Delete "${trip.title}" (/${trip.slug}) and all of its flights, stays, meals, activities, and expenses? This cannot be undone.`,
    );
    if (!confirmed) return;
    try {
      await api.deleteTrip(trip.id);
      setTrips((prev) => prev.filter((t) => t.id !== trip.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete trip');
    }
  };

  const handleLogout = () => {
    window.location.href = '/cdn-cgi/access/logout';
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-[#57645C] text-sm">
        Loading your trips...
      </div>
    );
  }

  // Unauthenticated Cloudflare Access Gate
  if (!auth?.authenticated) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-4 py-12">
        <div className="w-full max-w-md bg-white border border-[#E7E1D6] rounded-2xl shadow-sm p-8">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-10 h-10 rounded-xl bg-[#234F3E] text-[#FAF8F4] flex items-center justify-center">
              <Trees className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold text-[#1B2A22] leading-tight">Cabin Trip Planner</h1>
              <p className="text-xs text-[#6B7770] tracking-wide uppercase">
                {window.location.host || 'Group Trip Planner'}
              </p>
            </div>
          </div>

          <p className="text-sm text-[#4F5D55] leading-relaxed mb-6">
            This organizer dashboard is protected by Cloudflare Access. Guests with a trip link (and
            its password, if it has one) can go straight to their trip URL.
          </p>

          {error && (
            <div className="mb-5 rounded-xl border border-[#DFB6A8] bg-[#FDF4F0] px-4 py-3 text-sm text-[#8F3A1E]">
              {error}
            </div>
          )}

          {auth?.oauthConfigured ? (
            <a
              href="/admin"
              className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl bg-[#234F3E] hover:bg-[#1A3D30] text-[#FAF8F4] font-medium text-sm px-4 py-3 transition-colors"
            >
              <Shield className="w-4 h-4" />
              Sign in via Cloudflare Access
            </a>
          ) : (
            <div className="rounded-xl border border-[#E7E1D6] bg-[#F8F5EE] p-4 text-xs text-[#57645C] space-y-1.5">
              <p className="font-semibold text-[#1B2A22]">Cloudflare Access not configured</p>
              <p>
                Set <code className="bg-white px-1 py-0.5 rounded">CF_ACCESS_TEAM</code>,{' '}
                <code className="bg-white px-1 py-0.5 rounded">CF_ACCESS_AUD</code>, and{' '}
                <code className="bg-white px-1 py-0.5 rounded">ADMIN_EMAIL</code> in{' '}
                <code className="bg-white px-1 py-0.5 rounded">.env</code>.
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 bg-[#FAF8F4]/90 backdrop-blur border-b border-[#E7E1D6]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 shrink-0 rounded-xl bg-[#234F3E] text-[#FAF8F4] flex items-center justify-center">
              <Trees className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-semibold leading-none text-[#1B2A22] whitespace-nowrap">Cabin Trip Planner</h1>
              <p className="text-xs text-[#6B7770] mt-0.5 truncate">{auth.email}</p>
            </div>
            {auth.devBypass && (
              <span className="hidden sm:inline text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
                Local Dev Bypass
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowCreate((v) => !v)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#234F3E] hover:bg-[#1A3D30] text-[#FAF8F4] text-sm font-medium px-3 sm:px-3.5 py-2 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span className="sm:hidden">New</span>
              <span className="hidden sm:inline">New Trip</span>
            </button>
            {!auth.devBypass && (
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0D9CC] bg-white hover:bg-[#F3EFE7] text-[#4F5D55] text-sm px-3 py-2 transition-colors cursor-pointer"
                title="Sign out"
              >
                <LogOut className="w-4 h-4" />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {error && (
          <div className="rounded-xl border border-[#DFB6A8] bg-[#FDF4F0] px-4 py-3 text-sm text-[#8F3A1E] flex items-center justify-between">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-xs underline ml-4 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {showCreate && (
          <form
            onSubmit={handleCreateTrip}
            className="bg-white border border-[#DFD7C8] rounded-2xl p-6 shadow-sm space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-semibold text-[#1B2A22]">Create a New Trip</h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="text-xs text-[#6B7770] hover:text-[#1B2A22] cursor-pointer"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#57645C] mb-1">
                  Trip Name
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  placeholder="Tahoe Winter Cabin 2027"
                  className="w-full rounded-xl border border-[#DCD4C6] bg-[#FAF8F4] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#234F3E]/25 focus:border-[#234F3E]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#57645C] mb-1">
                  URL Subpage
                </label>
                <div className="flex items-center rounded-xl border border-[#DCD4C6] bg-[#FAF8F4] px-3 py-2 text-sm focus-within:ring-2 focus-within:ring-[#234F3E]/25 focus-within:border-[#234F3E]">
                  <span className="text-[#85918A] select-none shrink-0">/</span>
                  <input
                    type="text"
                    required
                    value={slug}
                    onChange={(e) => {
                      setSlugTouched(true);
                      setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''));
                    }}
                    placeholder="tahoe-2027-k3x9q2m7p1zd"
                    className="w-full bg-transparent pl-0.5 focus:outline-none font-mono text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#57645C] mb-1">
                  Origin City (for drive distances on Stays table)
                </label>
                <input
                  type="text"
                  value={originCity}
                  onChange={(e) => setOriginCity(e.target.value)}
                  placeholder="San Francisco, CA or New York, NY"
                  className="w-full rounded-xl border border-[#DCD4C6] bg-[#FAF8F4] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#234F3E]/25 focus:border-[#234F3E]"
                />
              </div>

              <label className="flex items-center gap-2 text-sm text-[#234F3E]">
                <input type="checkbox" checked={flightsEnabled} className="accent-[#234F3E]"
                  onChange={e => setFlightsEnabled(e.target.checked)} />
                Enable flight planning
              </label>

              <div>
                <label className="flex items-center gap-2 text-xs font-medium text-[#57645C] mb-1">
                  <input
                    type="checkbox"
                    checked={requirePassword}
                    onChange={(e) => setRequirePassword(e.target.checked)}
                    className="accent-[#234F3E]"
                  />
                  Require a shared trip password
                </label>
                {!requirePassword && (
                  <p className="text-xs text-[#6B7770] py-2">
                    Anyone with the link can open this trip, so keep the random part of the URL.
                  </p>
                )}
                <div className={requirePassword ? 'flex gap-2' : 'hidden'}>
                  <input
                    type="text"
                    required={requirePassword}
                    minLength={10}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-xl border border-[#DCD4C6] bg-[#FAF8F4] px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#234F3E]/25 focus:border-[#234F3E]"
                  />
                  <button
                    type="button"
                    onClick={() => setPassword(generatePassphrase())}
                    className="shrink-0 rounded-xl border border-[#DCD4C6] bg-white hover:bg-[#F3EFE7] px-2.5 text-[#57645C] cursor-pointer"
                    title="Generate random passphrase"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={creating}
                className="rounded-xl bg-[#234F3E] hover:bg-[#1A3D30] disabled:opacity-50 text-[#FAF8F4] text-sm font-medium px-5 py-2.5 transition-colors cursor-pointer"
              >
                {creating ? 'Creating...' : 'Create Trip & Open'}
              </button>
            </div>
          </form>
        )}

        {trips.length === 0 ? (
          <div className="bg-white border border-dashed border-[#D8D0C1] rounded-2xl p-12 text-center">
            <Trees className="w-9 h-9 text-[#85918A] mx-auto mb-3" />
            <h2 className="text-xl font-semibold text-[#1B2A22] mb-1">No trips planned yet</h2>
            <p className="text-sm text-[#6B7770] mb-5">
              Create your first cabin trip to get a private subpage to share with friends.
            </p>
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#234F3E] hover:bg-[#1A3D30] text-[#FAF8F4] text-sm font-medium px-4 py-2.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Create Your First Trip
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {trips.map((trip) => {
              const revealed = Boolean(revealedIds[trip.id]);
              return (
                <div
                  key={trip.id}
                  className="bg-white border border-[#E7E1D6] rounded-2xl p-5 shadow-xs hover:border-[#CFC5B4] transition-colors flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <button
                          type="button"
                          onClick={() => navigate(`/${trip.slug}`)}
                          className="text-left text-xl font-display font-semibold text-[#1B2A22] hover:text-[#234F3E] transition-colors cursor-pointer"
                        >
                          {trip.title}
                        </button>
                        <div className="flex items-center gap-2 mt-1">
                          <span className="text-xs font-mono text-[#6B7770] bg-[#F3EFE7] px-2 py-0.5 rounded-md">
                            /{trip.slug}
                          </span>
                          <span className="text-xs text-[#6B7770]">
                            {formatDateRange(trip.startDate, trip.endDate)}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => navigate(`/${trip.slug}`)}
                        className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-[#234F3E] hover:bg-[#1A3D30] text-[#FAF8F4] text-xs font-medium px-3 py-1.5 cursor-pointer"
                      >
                        Open
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {trip.address && (
                      <p className="mt-2.5 text-xs text-[#57645C] flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-[#B85D3B] shrink-0" />
                        <span className="truncate">
                          <LinkifiedText inline text={trip.address} />
                        </span>
                      </p>
                    )}

                    <div className="mt-4 flex flex-wrap gap-1.5 text-[11px] text-[#57645C]">
                      <span className="px-2 py-0.5 rounded-full bg-[#F6F3EC] border border-[#EBE5D8]">
                        {trip.counts.stays} stays
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#F6F3EC] border border-[#EBE5D8]">
                        {trip.counts.people} people
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#F6F3EC] border border-[#EBE5D8]">
                        {trip.counts.activities} activities
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#F6F3EC] border border-[#EBE5D8]">
                        {trip.counts.meals} meals
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#F6F3EC] border border-[#EBE5D8]">
                        {trip.counts.expenses} expenses
                      </span>
                    </div>
                  </div>

                  <fieldset disabled={savingFlights !== null} className="space-y-2 text-xs text-[#234F3E]">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" className="accent-[#234F3E]" checked={trip.flightsEnabled}
                        onChange={() => toggleFlights(trip, 'flightsEnabled')} />
                      Enable flight planning
                    </label>
                    {trip.flightsEnabled && (
                      <label className="flex items-start gap-2 cursor-pointer">
                        <input type="checkbox" className="mt-0.5 accent-[#234F3E]" checked={trip.flightsFinalized}
                          onChange={() => toggleFlights(trip, 'flightsFinalized')} />
                        <span>Flights selected
                          <span className="block text-[#57645C]">Hide the Flights tab and keep selected flights in Transport. Uncheck to edit.</span>
                        </span>
                      </label>
                    )}
                  </fieldset>

                  <div className="pt-3 border-t border-[#EFEAE0] space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 text-[#57645C] min-w-0">
                        <KeyRound className="w-3.5 h-3.5 shrink-0 text-[#85918A]" />
                        <span className="font-mono truncate">
                          {!trip.password ? 'No password' : revealed ? trip.password : '••••••••••'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {trip.password && (
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedIds((p) => ({ ...p, [trip.id]: !p[trip.id] }))
                            }
                            className="p-1.5 rounded-lg hover:bg-[#F3EFE7] text-[#57645C] cursor-pointer"
                            title={revealed ? 'Hide password' : 'Show password'}
                          >
                            {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCopyInvite(trip)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-[#F3EFE7] text-[#234F3E] font-medium cursor-pointer"
                          title={trip.password ? 'Copy trip URL & password' : 'Copy trip URL'}
                        >
                          {copiedId === trip.id ? (
                            <>
                              <Check className="w-3.5 h-3.5" /> Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" /> Copy Invite
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPwId(editingPwId === trip.id ? null : trip.id);
                            setNewPwValue(trip.password || generatePassphrase());
                          }}
                          className="px-2 py-1 rounded-lg hover:bg-[#F3EFE7] text-[#57645C] cursor-pointer"
                        >
                          {trip.password ? 'Change' : 'Add password'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteTrip(trip)}
                          className="p-1.5 rounded-lg hover:bg-[#FDF4F0] text-[#9E4B32] cursor-pointer"
                          title="Delete trip"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {editingPwId === trip.id && (
                      <div className="flex items-center gap-2 pt-1">
                        <input
                          type="text"
                          value={newPwValue}
                          onChange={(e) => setNewPwValue(e.target.value)}
                          placeholder="New trip password"
                          className="flex-1 rounded-lg border border-[#DCD4C6] bg-[#FAF8F4] px-2.5 py-1 text-xs font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => handleUpdatePassword(trip.id, newPwValue)}
                          className="rounded-lg bg-[#234F3E] text-white text-xs px-2.5 py-1 cursor-pointer"
                        >
                          Save
                        </button>
                        {trip.password && (
                          <button
                            type="button"
                            onClick={() => handleUpdatePassword(trip.id, '')}
                            className="rounded-lg border border-[#DCD4C6] text-[#9E4B32] text-xs px-2.5 py-1 cursor-pointer"
                            title="Remove the password: anyone with the link can open the trip"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
