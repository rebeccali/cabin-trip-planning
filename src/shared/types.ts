import type { ThemeId } from './themes.js';

export type SettlementMode = 'min_tx' | 'hub';

export type TriStateBool = boolean | null;

export type FlightInput = import('zod').infer<typeof import('./schemas.js').flightSchema>;
export interface FlightSuggestion {
  origin?: string;
  destination?: string;
  departureDate?: string;
  departureTime?: string;
  arrivalDate?: string;
  arrivalTime?: string;
  airlines?: string;
  stops?: string;
  duration?: string;
  flightNumber?: string;
  fare?: string;
}

export interface Flight extends FlightInput {
  id: string;
  selected: boolean;
}

export interface FlightSettings {
  flightsEnabled: boolean;
  flightsFinalized: boolean;
}

export interface TripSummary extends FlightSettings {
  id: string;
  slug: string;
  title: string;
  originCity: string;
  startDate: string;
  endDate: string;
  address: string;
  password: string;
  createdAt: string;
  updatedAt: string;
  counts: {
    stays: number;
    people: number;
    activities: number;
    meals: number;
    expenses: number;
  };
}

export interface TripDetails extends FlightSettings {
  id: string;
  slug: string;
  title: string;
  originCity: string;
  chosenStayId: string | null;
  startDate: string;
  endDate: string;
  address: string;
  logisticsNotes: string;
  /** Plain-text lists, one item per line; "## Heading" lines start a subheading. */
  packingShared: string;
  packingIndividual: string;
  settlementMode: SettlementMode;
  settlementHubPersonId: string | null;
  theme: ThemeId;
  /** Optional Beds tab, off unless turned on for this trip. */
  bedsEnabled: boolean;
  beds: BedsTable;
  updatedAt: string;
}

/** A plain editable grid: header cells plus rows of text cells. */
export interface BedsTable {
  columns: string[];
  rows: string[][];
  /** Column widths in px; null means the default width. */
  widths?: (number | null)[];
}

/** One entry on a day of the trip schedule. Time is free text ("9am", "after lunch"). */
export interface ScheduleItem {
  id: string;
  tripId: string;
  day: string;
  time: string;
  text: string;
  createdAt: string;
}

export interface Stay {
  id: string;
  tripId: string;
  name: string;
  url: string;
  imageUrl: string;
  priceTotalCents: number | null;
  pricePerNightCents: number | null;
  datesText: string;
  location: string;
  distanceFromOrigin: string;
  distanceMinutes: number | null;
  beds: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  maxGuests: number | null;
  hasHotTub: TriStateBool;
  hasSauna: TriStateBool;
  notes: string;
  aiSummary: string;
  createdAt: string;
  updatedAt: string;
}

export interface Person {
  id: string;
  tripId: string;
  name: string;
  likelihood: number; // 0..100
  contact: string;
  venmo: string;
  dietary: string;
  createdAt: string;
  updatedAt: string;
}

export type CarDirection = 'there' | 'back';

/** One seat in a car: who sits there, plus free text such as a pickup or drop-off spot. */
export interface CarRider {
  name: string;
  note: string;
}

/**
 * A car on one leg of the trip. The first rider is the driver seat; the rest are
 * passenger seats. Empty names are open seats.
 */
export interface Carpool {
  id: string;
  tripId: string;
  direction: CarDirection;
  name: string;
  riders: CarRider[];
  notes: string;
  createdAt: string;
}

export interface Activity {
  id: string;
  tripId: string;
  text: string;
  url: string;
  addedBy: string;
  notes: string;
  done: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface DietaryRestriction {
  id: string;
  tripId: string;
  personName: string;
  restriction: string;
  createdAt: string;
}

export interface Meal {
  id: string;
  tripId: string;
  mealDate: string; // YYYY-MM-DD or ''
  mealType: string; // Dinner, Breakfast, Lunch, Brunch, etc.
  mealLabel: string;
  dish: string;
  leadChef: string;
  sousChef: string;
  cleaners: string;
  notes: string;
  sortOrder: number;
  createdAt: string;
}

export interface RecipeIngredient {
  id: string;
  recipeId: string;
  tripId: string;
  name: string;
  quantity: number | null; // Base quantity at scale = 1
  unit: string;
  checked: boolean;
  sortOrder: number;
}

export interface Recipe {
  id: string;
  tripId: string;
  mealId: string | null;
  name: string;
  scale: number;
  notes: string;
  ingredients: RecipeIngredient[];
  createdAt: string;
}

export type ExpenseKind = 'expense' | 'payment';

export interface ExpenseSplit {
  personId: string;
  /** Percentage of total (0..100, up to 2 decimal places; entries sum to 100). */
  percent: number;
  /**
   * Exact integer weight used instead of percent when present on every entry
   * (ratio shares, or cents for dollar splits), so rounding percentages never moves money.
   */
  weight?: number;
  /**
   * How the weight was entered: 'ratio' shares, a fixed dollar 'amount', or an even part of
   * the 'rest' after fixed amounts. Absent for percentage splits.
   */
  basis?: ExpenseSplitBasis;
}

export type ExpenseSplitBasis = 'ratio' | 'amount' | 'rest';

export interface Expense {
  id: string;
  tripId: string;
  kind?: ExpenseKind;
  payerPersonId: string;
  toPersonId?: string | null;
  description: string;
  amountCents: number;
  paidDate?: string;
  splitEveryone: boolean;
  participantIds: string[];
  splits?: ExpenseSplit[];
  createdAt: string;
}

export interface SettlementCheck {
  fromPersonId: string;
  toPersonId: string;
  amountCents: number;
  paidAt: string;
}

export interface TripState {
  trip: TripDetails;
  flights: Flight[];
  stays: Stay[];
  people: Person[];
  carpools: Carpool[];
  activities: Activity[];
  schedule: ScheduleItem[];
  dietaryRestrictions: DietaryRestriction[];
  meals: Meal[];
  recipes: Recipe[];
  expenses: Expense[];
  settlementChecks: SettlementCheck[];
  isAdmin: boolean;
  geminiConfigured: boolean;
}

export interface TripGateResponse {
  exists: boolean;
  slug: string;
  title?: string;
  authenticated: boolean;
  isAdmin: boolean;
}

export interface AuthMeResponse {
  authenticated: boolean;
  email: string | null;
  oauthConfigured: boolean;
  devBypass: boolean;
}

export interface PersonBalance {
  personId: string;
  name: string;
  venmo: string;
  paidCents: number;
  shareCents: number;
  paymentsSentCents?: number;
  paymentsReceivedCents?: number;
  netCents: number; // > 0 means owed money, < 0 means owes money
}

export interface SettlementTransfer {
  fromPersonId: string;
  fromName: string;
  fromVenmo: string;
  toPersonId: string;
  toName: string;
  toVenmo: string;
  amountCents: number;
}

export interface SettlementResult {
  mode: SettlementMode;
  hubPersonId: string | null;
  totalSpentCents: number;
  balances: PersonBalance[];
  transfers: SettlementTransfer[];
}

export interface StayExtractionResult {
  name?: string;
  url?: string;
  imageUrl?: string;
  priceTotalCents?: number | null;
  pricePerNightCents?: number | null;
  datesText?: string;
  location?: string;
  distanceFromOrigin?: string;
  distanceMinutes?: number | null;
  beds?: number | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  maxGuests?: number | null;
  hasHotTub?: TriStateBool;
  hasSauna?: TriStateBool;
  notes?: string;
  aiSummary?: string;
}
