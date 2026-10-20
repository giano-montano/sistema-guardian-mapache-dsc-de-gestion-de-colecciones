// ESLint (D-29): reglas recomendadas de JS y TypeScript, más algunas reglas con información de tipos que importan
// en serverless. Prettier se encarga del formato; ESLint, de los errores.
import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/",
      ".build/",
      "docs/",
      "internals/",
      "internal-handoffs/",
      "worker/",
      "data/",
      "**/components/ui/",
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      // Una promesa sin await sigue corriendo después de responder, y en Lambda y en Vercel la instancia se congela
      // al responder: ese trabajo se pierde sin error (tabla 6.4 del informe). Si es a propósito, se marca con `void`.
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": ["error", { checksVoidReturn: { attributes: false } }],
      "@typescript-eslint/await-thenable": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    files: ["**/*.{js,mjs}"],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["web/src/**/*.{ts,tsx}"],
    extends: [reactHooks.configs.flat["recommended-latest"] ?? reactHooks.configs.flat.recommended],
    languageOptions: { globals: globals.browser },
  },
);
