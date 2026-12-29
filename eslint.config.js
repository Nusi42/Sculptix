import { rules } from "./kit/config/eslint.js";

export default rules(
  ["engine/**/*.ts", "app/**/*.ts", "tests/**/*.ts", "kit/**/*.ts", "*.config.ts"],
  import.meta.dirname,
);
