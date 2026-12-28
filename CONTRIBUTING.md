# Contributing to space-sandbox

Thank you for contributing to **space-sandbox**!

## Development setup

Requires Node.js 22 or newer (22.18+ for running TypeScript directly).

```sh
git clone https://github.com/torinvdb/space-sandbox.git
cd space-sandbox
npm install
npm run typecheck
npm test
```

Run the CLI directly from source with:

```sh
npm run sandbox -- doctor
npm run sandbox -- demo
```

## Engineering principles

1. **Clean room:** Never copy code, shaders, constants, or assets from closed-source projects. Cite published papers or permissively licensed references in `REFERENCES.md`. Never use GPL or copyleft sources.
2. **Offline & zero runtime lock-in:** No network calls, API keys, or hosted services at run time. Bundled assets must be CC0 with provenance recorded.
3. **Deterministic core:** Code under `src/core/` must use only `+ - * /`, `Math.sqrt`, `floor`, `abs`, `min`, `max`, `round`, and integer maths so identical recipes produce identical SHA-256 map hashes across platforms.
4. **CLI first:** Every generation, export, or simulation capability is exposed through `src/cli.ts` reading and writing plain files with JSON on stdout.
5. **Verify before opening a PR:** Run `npm run typecheck`, `npm test`, and `npm run build`. For visual changes, include matched before/after renders captured with `space-sandbox shot`.

## Licence

All contributions are licensed under the MIT License (`LICENSE`).
