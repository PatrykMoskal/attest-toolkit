// @ts-check
import js from "@eslint/js";
import globals from "globals";
import prettier from "eslint-config-prettier";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    // Generated output, vendor code and native dirs. bank-host and bank-app are React Native
    // apps with their own toolchain (bank-host keeps its own @react-native ESLint config).
    ignores: [
      "**/dist/**",
      "packages/attest-native/lib/**",
      "**/coverage/**",
      "**/node_modules/**",
      "**/.turbo/**",
      "**/ios/**",
      "**/android/**",
      ".superpowers/**",
      ".worktrees/**",
      "examples/bank-host/**",
      "examples/bank-app/**",
    ],
  },
  {
    linterOptions: { reportUnusedDisableDirectives: "error" },
  },

  // Type-aware rules for package and example server sources.
  {
    files: ["packages/*/src/**/*.{ts,tsx}", "examples/bank-server/src/**/*.ts"],
    extends: [js.configs.recommended, ...tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["packages/*/src/**/*.{ts,tsx}", "examples/bank-server/src/**/*.ts"],
    rules: {
      // Store, rate limiter and verifier ports are Promise-returning contracts, and in-memory or
      // stub implementations legitimately satisfy them with synchronous bodies.
      "@typescript-eslint/require-await": "off",
      // A leading underscore marks an intentionally unused binding (for example rest-omit).
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
    },
  },
  {
    // Tests read untyped JSON bodies (response.json(), parsed payloads) and poke at internals;
    // the unsafe-any family is noise there. Production sources keep these rules on.
    files: ["**/*.test.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-argument": "off",
      // Tests reject with non-Error values on purpose to cover defensive handling.
      "@typescript-eslint/prefer-promise-reject-errors": "off",
    },
  },
  {
    files: ["packages/*/src/**/*.{ts,tsx}", "examples/bank-server/src/**/*.ts"],
    ignores: ["packages/attest-native/**"],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["packages/attest-native/src/**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.es2022, __DEV__: "readonly" } },
  },

  // Shared test helpers and tooling: not part of any tsconfig, so no type information.
  {
    files: ["test-support/**/*.ts"],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["scripts/**/*.mjs", "eslint.config.js"],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node },
  },

  // Must stay last: turns off rules that conflict with Prettier.
  prettier,
);
