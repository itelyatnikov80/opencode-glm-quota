import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

// ESLint 10 reads flat configs only. The rule set is the one the project had
// in .eslintrc.json: eslint:recommended, @typescript-eslint/recommended, and
// four project rules. `tseslint.configs.recommended` also turns off the core
// rules that TypeScript already checks (such as no-undef).
export default defineConfig([
  globalIgnores(['dist/', 'coverage/']),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['**/*.ts'],
    rules: {
      '@typescript-eslint/no-unused-vars': 'error',
      '@typescript-eslint/explicit-function-return-type': 'warn',
      '@typescript-eslint/no-explicit-any': 'warn',
      'no-console': 'off'
    }
  }
]);
