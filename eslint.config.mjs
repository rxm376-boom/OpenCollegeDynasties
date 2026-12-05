import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    'dist/**',
    '.vinext/**',
    '.wrangler/**',
    '.sites-runtime/**',
    'outputs/**',
    'work/**',
  ]),
  {
    rules: {
      // The game runs on Vite, not Next's server: there is no next/image optimizer to use, and
      // page changes that leave the app (window.location) are deliberate full loads.
      '@next/next/no-img-element': 'off',
      '@next/next/no-location-assign-relative-destination': 'off',
      // `cond && count++` and `a ? x++ : y++` are the engine's counting idiom.
      '@typescript-eslint/no-unused-expressions': [
        'warn',
        { allowShortCircuit: true, allowTernary: true },
      ],
      // A leading underscore marks a value left out on purpose (a destructured remainder).
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
    },
  },
  {
    files: ['components/ui/**/*.{ts,tsx}', 'hooks/use-mobile.ts'],
    rules: {
      // These files are vendored verbatim from shadcn@4.17.0. Keep the
      // registry source intact while applying the stricter rules to Site code.
      '@typescript-eslint/no-unused-vars': 'off',
      'react-hooks/purity': 'off',
      'react-hooks/set-state-in-effect': 'off',
    },
  },
  {
    // The basketball engine and the shared body code play the same on every device: no
    // transcendental Math, whose last bits differ between browsers (lib/dynasty/det-math.ts).
    files: [
      'lib/dynasty/live/hoops.ts',
      'lib/dynasty/live/hoops-{engine,ai,ball,move,odds,controls,plays,shots,trips}.ts',
      'lib/dynasty/live/body.ts',
      'lib/dynasty/live/run.ts',
    ],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'sin',
          message: 'Use det-math: the engine plays the same on every device.',
        },
        {
          object: 'Math',
          property: 'cos',
          message: 'Use det-math: the engine plays the same on every device.',
        },
        {
          object: 'Math',
          property: 'tan',
          message: 'Use det-math: the engine plays the same on every device.',
        },
        {
          object: 'Math',
          property: 'asin',
          message: 'Use det-math: the engine plays the same on every device.',
        },
        {
          object: 'Math',
          property: 'acos',
          message: 'Use det-math: the engine plays the same on every device.',
        },
        {
          object: 'Math',
          property: 'atan',
          message: 'Use det-math: the engine plays the same on every device.',
        },
        {
          object: 'Math',
          property: 'atan2',
          message: 'Use det-math: the engine plays the same on every device.',
        },
        {
          object: 'Math',
          property: 'exp',
          message: 'Use det-math: the engine plays the same on every device.',
        },
        {
          object: 'Math',
          property: 'expm1',
          message: 'Use det-math: the engine plays the same on every device.',
        },
        {
          object: 'Math',
          property: 'log',
          message: 'Use det-math: the engine plays the same on every device.',
        },
        {
          object: 'Math',
          property: 'log1p',
          message: 'Use det-math: the engine plays the same on every device.',
        },
        {
          object: 'Math',
          property: 'log2',
          message: 'Use det-math: the engine plays the same on every device.',
        },
        {
          object: 'Math',
          property: 'log10',
          message: 'Use det-math: the engine plays the same on every device.',
        },
        {
          object: 'Math',
          property: 'pow',
          message: 'Use det-math: the engine plays the same on every device.',
        },
        {
          object: 'Math',
          property: 'hypot',
          message: 'Use det-math: the engine plays the same on every device.',
        },
        {
          object: 'Math',
          property: 'cbrt',
          message: 'Use det-math: the engine plays the same on every device.',
        },
        {
          object: 'Math',
          property: 'sinh',
          message: 'Use det-math: the engine plays the same on every device.',
        },
        {
          object: 'Math',
          property: 'cosh',
          message: 'Use det-math: the engine plays the same on every device.',
        },
        {
          object: 'Math',
          property: 'tanh',
          message: 'Use det-math: the engine plays the same on every device.',
        },
      ],
    },
  },
  {
    // Node test and tool scripts are CommonJS.
    files: ['tests/**/*.cjs', 'scripts/**/*.cjs', 'scripts/**/*.js'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
]);

export default eslintConfig;
