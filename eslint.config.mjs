import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Subject modules share contracts and infrastructure, never another subject's implementation.
  ...["mechanics", "electricity", "chemistry"].map((subject) => ({
    files: [`modules/${subject}/**/*.{ts,tsx}`],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{
          group: [
            "@/app/**", "@/features/**", "@/modules/registry",
            ...["mechanics", "electricity", "chemistry"]
              .filter((other) => other !== subject)
              .flatMap((other) => [`@/modules/${other}`, `@/modules/${other}/**`, `**/${other}`, `**/${other}/**`]),
          ],
          message: "学科模块仅依赖自身、公共契约及共享基础设施；跨学科组合请放在 features 层。",
        }],
      }],
    },
  })),
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Third-party KaTeX build copied for the local test sheets.
    "test-data/vendor/**",
    "exports/**",
    "**/.venv/**",
  ]),
]);

export default eslintConfig;
