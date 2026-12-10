# Contributing

Contributions are welcome. Open an issue first for large changes.

## Setup

You need Docker and `make`. Node tooling runs in Docker via the `Makefile`.
Run `make install`, then `make dev`.

## Before you submit

- Run `make lint`. It runs all linters:
  - ESLint. Config: `eslint.config.mjs`.
  - The `NOTICE.md` check. Run `make notice` after a dependency change.
- Read these configs. They hold the rules. Fix all findings.
- Run `make test`. All tests must pass.
- Test your change on a real trainer, or with the simulators of `make dev`.

## Tests

Add tests for each new feature and each fix.

## Commits

Use a short, one-line commit message. PRs with multiple commits are squashed.

## Releases

CI publishes each push to `main` to GitHub Pages.

## License

Your contributions are licensed under AGPL-3.0-or-later, the same as the
project.
