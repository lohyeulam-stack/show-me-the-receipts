# Contributing

Contributions welcome! High-impact areas:

1. **New Benchmark Cases** — add adversarial cheating or tricky false-positive edge cases to `src/core/benchmark-corpus.ts`.
2. **Detector Improvements** — refine `src/core/detectors.ts` and `src/core/lexer.ts` with zero runtime dependencies.
3. **Language Lexer Support** — improve string/comment stripping and suppression checks for additional languages.
4. **Writing Discipline & Translations** — keep `skills/show-me-the-receipts/SKILL.md` and `.cursor/skills/show-me-the-receipts/SKILL.md` byte-identical.

## Verification Checklist (Run Before Every PR)

```bash
npm run typecheck
npm run build
npm test
npm run bench
node dist/cli.js audit --cwd .
node hooks/always-on.mjs
git diff --check
```
