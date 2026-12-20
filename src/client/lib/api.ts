import type { SiteUpdateStatus } from '../../server/self-update.js';
import type {
  AuthMeResponse,
  ExpenseSplit,
  FlightInput,
  FlightSuggestion,
  FlightSettings,
  CarDirection,
  CarRider,
  StayExtractionResult,
  TripGateResponse,
  TripState,
  TripSummary,
} from '../../shared/types.js';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (init?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: { ...headers, ...(init?.headers as Record<string, string> | undefined) },
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody.error) message = errBody.error;
    } catch {
      // ignore non-json body
    }
    throw new ApiError(message, res.status);
  }

  return (await res.json()) as T;
}

export interface ExpenseInput {
  payerPersonId: string;
  description: string;
  amountCents: number;
  splitEveryone: boolean;
  participantIds: string[];
  splits?: ExpenseSplit[];
}

export interface PaymentInput {
  fromPersonId: string;
  toPersonId: string;
  amountCents: number;
  note?: string;
  date: string;
}

export const api = {
  // Auth
  getMe: () => request<AuthMeResponse>('/auth/me'),

  // Admin
  listTrips: () => request<{ trips: TripSummary[] }>('/api/admin/trips'),
  createTrip: (payload: { slug: string; title: string; password: string; originCity: string; flightsEnabled: boolean }) =>
    request<{ id: string; slug: string }>('/api/admin/trips', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateTripAdmin: (
    id: string,
    payload: Partial<FlightSettings> & { title?: string; password?: string; originCity?: string },
  ) =>
    request<{ ok: true }>(`/api/admin/trips/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteTrip: (id: string) =>
    request<{ ok: true }>(`/api/admin/trips/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Trip Gate & State
  getTripGate: (slug: string) =>
    request<TripGateResponse>(`/api/trips/${encodeURIComponent(slug)}/gate`),
  unlockTrip: (slug: string, password: string) =>
    request<{ ok: true }>(`/api/trips/${encodeURIComponent(slug)}/unlock`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  getSiteUpdate: () => request<SiteUpdateStatus>('/api/admin/site-update'),
  startSiteUpdate: () =>
    request<{ upToDate: boolean; status: SiteUpdateStatus }>('/api/admin/site-update', {
      method: 'POST',
    }),
  getTripState: (slug: string) =>
    request<TripState>(`/api/trips/${encodeURIComponent(slug)}/state`),
  updateTripDetails: (slug: string, payload: Record<string, unknown>) =>
    request<{ ok: true }>(`/api/trips/${encodeURIComponent(slug)}/details`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  extractFlight: (slug: string, url: string, direction: FlightInput['direction'], details: string) =>
    request<{ extracted: FlightSuggestion }>(`/api/trips/${slug}/flights/extract`, {
      method: 'POST', body: JSON.stringify({ url, direction, details }),
    }),
  saveFlight: (slug: string, flight: FlightInput, id?: string) =>
    request<{ id: string }>(`/api/trips/${slug}/flights${id ? '/' + id : ''}`, {
      method: id ? 'PUT' : 'POST', body: JSON.stringify(flight),
    }),
  selectFlight: (slug: string, id: string, selected: boolean) =>
    request(`/api/trips/${slug}/flights/${id}`, {
      method: 'PATCH', body: JSON.stringify({ selected }),
    }),
  deleteFlight: (slug: string, id: string) =>
    request(`/api/trips/${slug}/flights/${id}`, { method: 'DELETE' }),

  // Stays
  createStay: (slug: string, payload: Record<string, unknown>) =>
    request<{ id: string }>(`/api/trips/${encodeURIComponent(slug)}/stays`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateStay: (slug: string, stayId: string, payload: Record<string, unknown>) =>
    request<{ ok: true }>(
      `/api/trips/${encodeURIComponent(slug)}/stays/${encodeURIComponent(stayId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    ),
  deleteStay: (slug: string, stayId: string) =>
    request<{ ok: true }>(
      `/api/trips/${encodeURIComponent(slug)}/stays/${encodeURIComponent(stayId)}`,
      { method: 'DELETE' },
    ),
  extractStay: (slug: string, rawInput: string, originCity?: string) =>
    request<{ extracted: StayExtractionResult }>(
      `/api/trips/${encodeURIComponent(slug)}/stays/extract`,
      { method: 'POST', body: JSON.stringify({ rawInput, originCity }) },
    ),

  // People
  createPerson: (
    slug: string,
    payload: { name: string; likelihood?: number; contact?: string; venmo?: string; dietary?: string },
  ) =>
    request<{ id: string }>(`/api/trips/${encodeURIComponent(slug)}/people`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updatePerson: (
    slug: string,
    personId: string,
    payload: { name?: string; likelihood?: number; contact?: string; venmo?: string; dietary?: string },
  ) =>
    request<{ ok: true }>(
      `/api/trips/${encodeURIComponent(slug)}/people/${encodeURIComponent(personId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    ),
  deletePerson: (slug: string, personId: string) =>
    request<{ ok: true }>(
      `/api/trips/${encodeURIComponent(slug)}/people/${encodeURIComponent(personId)}`,
      { method: 'DELETE' },
    ),

  // Carpools
  createCarpool: (
    slug: string,
    payload: {
      direction: CarDirection;
      name?: string;
      riders?: CarRider[];
      seats?: number;
      notes?: string;
    },
  ) =>
    request<{ id: string }>(`/api/trips/${encodeURIComponent(slug)}/carpools`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateCarpool: (
    slug: string,
    carpoolId: string,
    payload: {
      direction?: CarDirection;
      name?: string;
      riders?: CarRider[];
      notes?: string;
    },
  ) =>
    request<{ ok: true }>(
      `/api/trips/${encodeURIComponent(slug)}/carpools/${encodeURIComponent(carpoolId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    ),
  deleteCarpool: (slug: string, carpoolId: string) =>
    request<{ ok: true }>(
      `/api/trips/${encodeURIComponent(slug)}/carpools/${encodeURIComponent(carpoolId)}`,
      { method: 'DELETE' },
    ),

  // Day-by-day schedule
  createScheduleItem: (slug: string, payload: { day: string; time?: string; text: string }) =>
    request<{ id: string }>(`/api/trips/${encodeURIComponent(slug)}/schedule`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateScheduleItem: (
    slug: string,
    itemId: string,
    payload: { day?: string; time?: string; text?: string },
  ) =>
    request<{ ok: true }>(
      `/api/trips/${encodeURIComponent(slug)}/schedule/${encodeURIComponent(itemId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    ),
  deleteScheduleItem: (slug: string, itemId: string) =>
    request<{ ok: true }>(
      `/api/trips/${encodeURIComponent(slug)}/schedule/${encodeURIComponent(itemId)}`,
      { method: 'DELETE' },
    ),

  // Activities
  createActivity: (slug: string, payload: { text: string; url?: string; addedBy?: string }) =>
    request<{ id: string }>(`/api/trips/${encodeURIComponent(slug)}/activities`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateActivity: (
    slug: string,
    activityId: string,
    payload: { text?: string; url?: string; addedBy?: string; notes?: string; done?: boolean },
  ) =>
    request<{ ok: true }>(
      `/api/trips/${encodeURIComponent(slug)}/activities/${encodeURIComponent(activityId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    ),
  deleteActivity: (slug: string, activityId: string) =>
    request<{ ok: true }>(
      `/api/trips/${encodeURIComponent(slug)}/activities/${encodeURIComponent(activityId)}`,
      { method: 'DELETE' },
    ),

  // Dietary & Meals
  createDietary: (slug: string, payload: { personName: string; restriction: string }) =>
    request<{ id: string }>(`/api/trips/${encodeURIComponent(slug)}/dietary`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteDietary: (slug: string, dietaryId: string) =>
    request<{ ok: true }>(
      `/api/trips/${encodeURIComponent(slug)}/dietary/${encodeURIComponent(dietaryId)}`,
      { method: 'DELETE' },
    ),
  createMeal: (
    slug: string,
    payload: {
      mealDate?: string;
      mealType?: string;
      mealLabel: string;
      dish?: string;
      leadChef?: string;
      sousChef?: string;
      cleaners?: string;
      notes?: string;
    },
  ) =>
    request<{ id: string }>(`/api/trips/${encodeURIComponent(slug)}/meals`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateMeal: (
    slug: string,
    mealId: string,
    payload: {
      mealDate?: string;
      mealType?: string;
      mealLabel?: string;
      dish?: string;
      leadChef?: string;
      sousChef?: string;
      cleaners?: string;
      notes?: string;
    },
  ) =>
    request<{ ok: true }>(
      `/api/trips/${encodeURIComponent(slug)}/meals/${encodeURIComponent(mealId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    ),
  deleteMeal: (slug: string, mealId: string) =>
    request<{ ok: true }>(
      `/api/trips/${encodeURIComponent(slug)}/meals/${encodeURIComponent(mealId)}`,
      { method: 'DELETE' },
    ),

  // Recipes & Groceries
  createRecipe: (
    slug: string,
    payload: {
      name: string;
      mealId?: string | null;
      scale?: number;
      notes?: string;
      ingredients: Array<{ name: string; quantity?: number | null; unit?: string }>;
    },
  ) =>
    request<{ id: string }>(`/api/trips/${encodeURIComponent(slug)}/recipes`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateRecipe: (
    slug: string,
    recipeId: string,
    payload: { name?: string; mealId?: string | null; scale?: number; notes?: string },
  ) =>
    request<{ ok: true }>(
      `/api/trips/${encodeURIComponent(slug)}/recipes/${encodeURIComponent(recipeId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    ),
  deleteRecipe: (slug: string, recipeId: string) =>
    request<{ ok: true }>(
      `/api/trips/${encodeURIComponent(slug)}/recipes/${encodeURIComponent(recipeId)}`,
      { method: 'DELETE' },
    ),
  addRecipeIngredient: (
    slug: string,
    recipeId: string,
    payload: { name: string; quantity?: number | null; unit?: string },
  ) =>
    request<{ id: string }>(
      `/api/trips/${encodeURIComponent(slug)}/recipes/${encodeURIComponent(recipeId)}/ingredients`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  updateIngredient: (
    slug: string,
    ingredientId: string,
    payload: { name?: string; quantity?: number | null; unit?: string; checked?: boolean },
  ) =>
    request<{ ok: true }>(
      `/api/trips/${encodeURIComponent(slug)}/ingredients/${encodeURIComponent(ingredientId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    ),
  toggleIngredientsBatch: (slug: string, ingredientIds: string[], checked: boolean) =>
    request<{ ok: true }>(
      `/api/trips/${encodeURIComponent(slug)}/ingredients/toggle-batch`,
      { method: 'POST', body: JSON.stringify({ ingredientIds, checked }) },
    ),
  addMiscGrocery: (
    slug: string,
    payload: { name: string; quantity?: number | null; unit?: string },
  ) =>
    request<{ id: string }>(`/api/trips/${encodeURIComponent(slug)}/groceries/misc`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteIngredient: (slug: string, ingredientId: string) =>
    request<{ ok: true }>(
      `/api/trips/${encodeURIComponent(slug)}/ingredients/${encodeURIComponent(ingredientId)}`,
      { method: 'DELETE' },
    ),

  // Expenses & Settlement Checklist
  createExpense: (slug: string, payload: ExpenseInput) =>
    request<{ id: string }>(
      `/api/trips/${encodeURIComponent(slug)}/expenses`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  deleteExpense: (slug: string, expenseId: string) =>
    request<{ ok: true }>(
      `/api/trips/${encodeURIComponent(slug)}/expenses/${encodeURIComponent(expenseId)}`,
      { method: 'DELETE' },
    ),
  updateExpense: (slug: string, expenseId: string, payload: ExpenseInput) =>
    request<{ id: string }>(
      `/api/trips/${encodeURIComponent(slug)}/expenses/${encodeURIComponent(expenseId)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
    ),
  createPayment: (slug: string, payload: PaymentInput) =>
    request<{ id: string }>(
      `/api/trips/${encodeURIComponent(slug)}/payments`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  updatePayment: (slug: string, paymentId: string, payload: PaymentInput) =>
    request<{ id: string }>(
      `/api/trips/${encodeURIComponent(slug)}/payments/${encodeURIComponent(paymentId)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
    ),
  deletePayment: (slug: string, paymentId: string) =>
    request<{ ok: true }>(
      `/api/trips/${encodeURIComponent(slug)}/payments/${encodeURIComponent(paymentId)}`,
      { method: 'DELETE' },
    ),
  setSettlementHub: (slug: string, personId: string) =>
    request<{ ok: true }>(`/api/trips/${encodeURIComponent(slug)}/settlements/hub`, {
      method: 'PUT',
      body: JSON.stringify({ personId }),
    }),
  setSettlementCheck: (
    slug: string,
    payload: { fromPersonId: string; toPersonId: string; amountCents: number; paid: boolean },
  ) =>
    request<{ ok: true }>(`/api/trips/${encodeURIComponent(slug)}/settlements/check`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
};
