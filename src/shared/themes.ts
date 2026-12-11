export const THEME_IDS = [
  'pine',
  'coastal',
  'autumn',
  'sage',
  'indigo',
  'desert',
  'plum',
  'espresso',
] as const;

export type ThemeId = (typeof THEME_IDS)[number];

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  swatches: [string, string, string]; // [bg, accent, highlight]
}

export const THEMES: readonly ThemeDefinition[] = [
  { id: 'pine', name: 'Alpine Pine', swatches: ['#FAF8F4', '#234F3E', '#B85D3B'] },
  { id: 'coastal', name: 'Coastal Slate', swatches: ['#F7F9FA', '#244B63', '#B06B47'] },
  { id: 'autumn', name: 'Autumn Maple', swatches: ['#FBF8F3', '#8C3F2B', '#4D613C'] },
  { id: 'sage', name: 'Meadow Sage', swatches: ['#F8FAF7', '#3A5A40', '#B56548'] },
  { id: 'indigo', name: 'Twilight Indigo', swatches: ['#F8F8FB', '#364170', '#B5723D'] },
  { id: 'desert', name: 'Desert Sand', swatches: ['#FBF7F2', '#9E5238', '#3C635A'] },
  { id: 'plum', name: 'Evening Fig', swatches: ['#FAF7F9', '#5B3758', '#B0743A'] },
  { id: 'espresso', name: 'Cedar Lodge', swatches: ['#FAF7F3', '#5C4033', '#356052'] },
];

export function isThemeId(value: string | null | undefined): value is ThemeId {
  return Boolean(value && (THEME_IDS as readonly string[]).includes(value));
}
