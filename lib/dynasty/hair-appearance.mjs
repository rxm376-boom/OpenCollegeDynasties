// The first six court looks and first twelve field looks retain their original saved IDs.
// Model numbers come from the two shipped rigs. Texture numbers select a matching hair
// plate from the basketball catalog; football models carry their own scalp material.
const basketball = [
  ['Classic crop', 728],
  ['Close crop', 748],
  ['Textured quiff', 768],
  ['Long bob', 788],
  ['Low ponytail', 748],
  ['Rounded afro', 828],
  ['Short taper', 848],
  ['High fade', 868],
  ['Brushed back', 881],
  ['Soft crop', 616],
  ['Crew cut', 636],
  ['Short braids', 657],
  ['Side part', 677],
  ['Forward crop', 698],
  ['Long braids', 708],
  ['High part', 728],
  ['Medium twists', 828],
  ['Long twists', 828],
  ['Rounded fringe', 848],
  ['Braided tail', 708],
  ['Full fringe', 768],
  ['Cropped curls', 728],
  ['Short brush', 636],
  ['Tapered curls', 677],
  ['Low taper', 748],
  ['Flat top', 848],
  ['Swept fringe', 788],
  ['Squared crop', 768],
  ['Side-swept quiff', 677],
  ['Textured high top', 698],
].map(([label, texture], i) => ({
  sport: 'basketball',
  model: i + 1,
  label: String(label),
  texture: Number(texture),
}));

const football = [
  'Short layers',
  'Brushed crop',
  'Full afro',
  'Box cut',
  'Tight crop',
  'Low brush',
  'Short waves',
  'Rounded brush',
  'Close waves',
  'Shoulder-length curls',
  'Long locks',
  'Mullet',
].map((label, i) => ({ sport: 'football', model: i + 1, label, texture: 0 }));

const legacy = [1, 5, 6, 15, 17, 22];
const courtOrder = [
  ...legacy.map((i) => basketball[i - 1]),
  ...basketball.filter((s) => !legacy.includes(s.model)),
];
const bald = { sport: 'football', model: 0, label: 'Bald', texture: 0 };
const courtStyles = [...courtOrder, ...football, bald];
const fieldStyles = [...football, ...courtOrder, bald];

export function hairstyles(sport) {
  return sport === 'football' ? fieldStyles : courtStyles;
}

export const hairColors = [
  { label: 'Original', swatch: '#8b7967' },
  { label: 'Black', swatch: '#292321' },
  { label: 'Dark brown', swatch: '#443026' },
  { label: 'Brown', swatch: '#604332' },
  { label: 'Blond', swatch: '#ba9865' },
  { label: 'Auburn', swatch: '#8e4c37' },
  { label: 'Gray', swatch: '#868482' },
  { label: 'Platinum', swatch: '#d4c8b2' },
];

export const eyeColors = [
  { label: 'Original', swatch: '#837666' },
  { label: 'Brown', swatch: '#674633' },
  { label: 'Hazel', swatch: '#928458' },
  { label: 'Green', swatch: '#758a69' },
  { label: 'Blue', swatch: '#788fa6' },
  { label: 'Gray', swatch: '#959c9b' },
];
