import { z } from 'zod';
import { THEME_IDS } from './themes.js';

export const RESERVED_SLUGS = new Set([
  'api',
  'auth',
  'admin',
  'login',
  'logout',
  'assets',
  'health',
  'favicon.ico',
  'robots.txt',
]);

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/, 'Slug must be 3-50 lowercase letters, numbers, or hyphens')
  .refine((s) => !RESERVED_SLUGS.has(s), 'This URL slug is reserved');

export const safeUrlSchema = z
  .string()
  .trim()
  .max(2000)
  .refine(
    (val) => {
      if (val === '') return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    },
    'Must be a valid http(s) URL',
  );

export const venmoHandleSchema = z
  .string()
  .trim()
  .max(60)
  .transform((v) => v.replace(/^@+/, ''))
  .refine((v) => v === '' || /^[a-zA-Z0-9._-]{1,50}$/.test(v), 'Invalid Venmo handle');

/** Empty string = open trip (no password); otherwise 10+ characters. */
const tripPasswordSchema = z
  .string()
  .max(128)
  .refine((v) => v === '' || v.length >= 10, 'Password must be at least 10 characters, or empty for no password');

const localDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/)
  .refine((value) => z.string().date().safeParse(value.slice(0, 10)).success, 'Invalid date');

// Preserve the existing local timestamp format and allow either part alone.
const flightTime = z.union([
  localDateTime, z.string().date(), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), z.literal(''),
]).default('');

export const flightDirection = z.enum(['there', 'back']);
export const flightSchema = z.object({
  direction: flightDirection.default('there'),
  origin: z.string().trim().max(100).default(''),
  destination: z.string().trim().max(100).default(''),
  airlines: z.string().trim().max(200).default(''),
  stops: z.string().trim().max(120).default(''),
  duration: z.string().trim().max(40).default(''),
  flightNumber: z.string().trim().max(80).default(''),
  departure: flightTime,
  arrival: flightTime,
  fare: z.string().trim().max(50).default(''),
  url: safeUrlSchema.default(''),
  notes: z.string().trim().max(2000).default(''),
  passengerIds: z.array(z.string().uuid()).max(500).default([]),
}).refine(({direction, passengerIds, ...details}) =>
  passengerIds.length > 0 || Object.values(details).some(Boolean),
  'Add a link or at least one flight detail.');

export const flightSelectionSchema = z.object({ selected: z.boolean() });

export const createTripSchema = z.object({
  flightsEnabled: z.boolean().default(false),
  slug: slugSchema,
  title: z.string().trim().min(1, 'Title is required').max(120),
  password: tripPasswordSchema.optional().default(''),
  originCity: z.string().trim().max(120).optional().default(''),
});

export const updateTripAdminSchema = z.object({
  flightsEnabled: z.boolean().optional(),
  flightsFinalized: z.boolean().optional(),
  title: z.string().trim().min(1).max(120).optional(),
  password: tripPasswordSchema.optional(),
  originCity: z.string().trim().max(120).optional(),
});

export const unlockTripSchema = z.object({
  password: z.string().min(1).max(256),
});

export const updateTripDetailsSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  originCity: z.string().trim().max(120).optional(),
  chosenStayId: z.string().uuid().nullable().optional(),
  startDate: z.string().trim().max(40).optional(),
  endDate: z.string().trim().max(40).optional(),
  address: z.string().trim().max(400).optional(),
  logisticsNotes: z.string().trim().max(4000).optional(),
  packingShared: z.string().trim().max(20000).optional(),
  packingIndividual: z.string().trim().max(20000).optional(),
  settlementMode: z.enum(['min_tx', 'hub']).optional(),
  theme: z.enum(THEME_IDS).optional(),
  bedsEnabled: z.boolean().optional(),
  beds: z
    .object({
      columns: z.array(z.string().max(80)).min(1).max(12),
      rows: z.array(z.array(z.string().max(500)).max(12)).max(60),
      widths: z.array(z.number().int().min(48).max(800).nullable()).max(12).optional(),
    })
    .optional(),
});

export const scheduleCreateSchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a day'),
  time: z.string().trim().max(40).optional().default(''),
  text: z.string().trim().min(1, 'Add what is happening').max(500),
});

export const schedulePatchSchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  time: z.string().trim().max(40).optional(),
  text: z.string().trim().min(1).max(500).optional(),
});

const nullableInt = (max: number) => z.number().int().min(0).max(max).nullable().optional();

export const stayInputSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(200),
  url: safeUrlSchema.optional().default(''),
  imageUrl: safeUrlSchema.optional().default(''),
  priceTotalCents: nullableInt(100_000_000),
  pricePerNightCents: nullableInt(10_000_000),
  datesText: z.string().trim().max(120).optional().default(''),
  location: z.string().trim().max(200).optional().default(''),
  distanceFromOrigin: z.string().trim().max(120).optional().default(''),
  distanceMinutes: nullableInt(100_000),
  beds: nullableInt(200),
  bedrooms: nullableInt(100),
  bathrooms: z.number().min(0).max(100).nullable().optional(),
  maxGuests: nullableInt(200),
  hasHotTub: z.boolean().nullable().optional(),
  hasSauna: z.boolean().nullable().optional(),
  notes: z.string().trim().max(4000).optional().default(''),
  aiSummary: z.string().trim().max(2000).optional().default(''),
});

export const stayPatchSchema = stayInputSchema.partial();

export const stayExtractRequestSchema = z.object({
  rawInput: z.string().trim().min(3, 'Paste a link or listing notes').max(12000),
  originCity: z.string().trim().max(120).optional(),
  stayId: z.string().uuid().optional(),
});

export const personCreateSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80),
  likelihood: z.number().int().min(0).max(100).optional().default(100),
  contact: z.string().trim().max(160).optional().default(''),
  venmo: venmoHandleSchema.optional().default(''),
  dietary: z.string().trim().max(240).optional().default(''),
});

export const personPatchSchema = personCreateSchema.partial();

export const MAX_CAR_SEATS = 16;

const carRiderSchema = z.object({
  name: z.string().trim().max(80).optional().default(''),
  note: z.string().trim().max(500).optional().default(''),
});

const carDirectionSchema = z.enum(['there', 'back']);

export const carpoolCreateSchema = z.object({
  direction: carDirectionSchema.optional().default('there'),
  name: z.string().trim().max(80).optional().default(''),
  /** First rider is the driver seat. Omit to start with `seats` empty seats. */
  riders: z.array(carRiderSchema).min(1).max(MAX_CAR_SEATS).optional(),
  /** Total seats including the driver, used only when `riders` is omitted. */
  seats: z.number().int().min(1).max(MAX_CAR_SEATS).optional().default(4),
  notes: z.string().trim().max(4000).optional().default(''),
});

export const carpoolPatchSchema = z.object({
  direction: carDirectionSchema.optional(),
  name: z.string().trim().max(80).optional(),
  riders: z.array(carRiderSchema).min(1).max(MAX_CAR_SEATS).optional(),
  notes: z.string().trim().max(4000).optional(),
});

export const activityCreateSchema = z.object({
  text: z.string().trim().min(1, 'Activity text is required').max(400),
  url: safeUrlSchema.optional().default(''),
  addedBy: z.string().trim().max(80).optional().default(''),
  notes: z.string().trim().max(10000).optional().default(''),
});

export const activityPatchSchema = z.object({
  text: z.string().trim().min(1).max(400).optional(),
  url: safeUrlSchema.optional(),
  addedBy: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(10000).optional(),
  done: z.boolean().optional(),
});

export const dietaryCreateSchema = z.object({
  personName: z.string().trim().min(1, 'Name is required').max(80),
  restriction: z.string().trim().min(1, 'Restriction is required').max(240),
});

export const mealCreateSchema = z.object({
  mealDate: z.string().trim().max(20).optional().default(''),
  mealType: z.string().trim().max(40).optional().default('Dinner'),
  mealLabel: z.string().trim().min(1, 'Meal slot is required').max(80),
  dish: z.string().trim().max(200).optional().default(''),
  leadChef: z.string().trim().max(80).optional().default(''),
  sousChef: z.string().trim().max(600).optional().default(''),
  cleaners: z.string().trim().max(600).optional().default(''),
  notes: z.string().trim().max(600).optional().default(''),
});

export const mealPatchSchema = mealCreateSchema.partial();

export const recipeIngredientInputSchema = z.object({
  name: z.string().trim().min(1, 'Ingredient name is required').max(160),
  quantity: z.number().min(0).max(100_000).nullable().optional().default(null),
  unit: z.string().trim().max(40).optional().default(''),
});

export const recipeCreateSchema = z.object({
  name: z.string().trim().min(1, 'Recipe name is required').max(160),
  mealId: z.string().uuid().nullable().optional().default(null),
  scale: z.number().positive().max(100).optional().default(1),
  notes: z.string().trim().max(600).optional().default(''),
  ingredients: z.array(recipeIngredientInputSchema).min(1, 'Add at least one ingredient').max(150),
});

export const recipePatchSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  mealId: z.string().uuid().nullable().optional(),
  scale: z.number().positive().max(100).optional(),
  notes: z.string().trim().max(600).optional(),
});

export const ingredientPatchSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  quantity: z.number().min(0).max(100_000).nullable().optional(),
  unit: z.string().trim().max(40).optional(),
  checked: z.boolean().optional(),
});

export const PERCENT_BPS_TOTAL = 10_000;

export function percentToBps(percent: number): number {
  return Math.round(percent * 100);
}

export const expenseSplitEntrySchema = z.object({
  personId: z.string().uuid(),
  percent: z
    .number()
    .min(0, 'Percentage cannot be negative')
    .max(100, 'Percentage cannot exceed 100%')
    .refine(
      (v) => Number.isFinite(v) && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6,
      'Percentage can have at most 2 decimal places',
    ),
  weight: z.number().int().min(0).max(100_000_000).optional(),
  basis: z.enum(['ratio', 'amount', 'rest']).optional(),
});

export const unevenSplitsSchema = z
  .array(expenseSplitEntrySchema)
  .min(1, 'Include at least one person in uneven split')
  .max(200)
  .superRefine((entries, ctx) => {
    const seen = new Set<string>();
    let sumBps = 0;
    for (const entry of entries) {
      if (seen.has(entry.personId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Duplicate person in uneven split',
        });
        return;
      }
      seen.add(entry.personId);
      sumBps += percentToBps(entry.percent);
    }
    if (sumBps !== PERCENT_BPS_TOTAL) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Uneven split percentages must total 100%',
      });
    }
    const weighted = entries.filter((e) => e.weight !== undefined);
    if (weighted.length > 0 && weighted.length !== entries.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Uneven split must give every person a weight, or none',
      });
    }
    if (weighted.length > 0 && weighted.every((e) => e.weight === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'At least one person must owe something',
      });
    }
    const kinds = new Set(entries.map((e) => (e.basis === 'rest' ? 'amount' : e.basis)));
    if (kinds.size > 1 || (!kinds.has(undefined) && weighted.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Uneven split must use one split type for everyone',
      });
    }
  });

export const expenseCreateSchema = z
  .object({
    payerPersonId: z.string().uuid('Select who paid'),
    description: z.string().trim().min(1, 'Description is required').max(240),
    amountCents: z.number().int().min(1, 'Amount must be positive').max(100_000_000),
    splitEveryone: z.boolean(),
    participantIds: z.array(z.string().uuid()).max(200).optional().default([]),
    splits: z.union([z.tuple([]), unevenSplitsSchema]).optional().default([]),
  })
  .superRefine((data, ctx) => {
    if (
      data.splits.some((s) => s.basis === 'amount' || s.basis === 'rest') &&
      data.splits.reduce((sum, s) => sum + (s.weight ?? 0), 0) !== data.amountCents
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Dollar split must add up to the expense amount',
        path: ['splits'],
      });
    }
    if (!data.splitEveryone && data.participantIds.length === 0 && data.splits.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Select Everyone or at least one individual',
        path: ['participantIds'],
      });
    }
    if (!data.splitEveryone && data.splits.length > 0 && data.participantIds.length > 0) {
      const allowed = new Set(data.participantIds);
      for (const s of data.splits) {
        if (!allowed.has(s.personId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Uneven split person must be one of the selected participants',
            path: ['splits'],
          });
          break;
        }
      }
    }
  });

export const paymentDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD')
  .refine((v) => z.string().date().safeParse(v).success, 'Invalid calendar date');

export const paymentCreateSchema = z
  .object({
    fromPersonId: z.string().uuid('Select who sent the payment'),
    toPersonId: z.string().uuid('Select who received the payment'),
    amountCents: z.number().int().min(1, 'Amount must be positive').max(100_000_000),
    note: z.string().trim().max(240).optional().default(''),
    date: paymentDateSchema,
  })
  .refine((data) => data.fromPersonId !== data.toPersonId, {
    message: 'Sender and recipient must be different people',
    path: ['toPersonId'],
  });

export const settlementHubSchema = z.object({
  personId: z.string().uuid(),
});

export const settlementCheckSchema = z.object({
  fromPersonId: z.string().uuid(),
  toPersonId: z.string().uuid(),
  amountCents: z.number().int().min(0).max(100_000_000),
  paid: z.boolean(),
});
