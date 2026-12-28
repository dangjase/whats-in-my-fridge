# Fridge development and review

Use Bun 1.5.0 for installs and scripts, Node 26.7.0 for Expo tooling and
Hermes on native devices. On a new checkout run `bun install --frozen-lockfile`.
Run `bun run web --localhost` for local development or `bun run check` for
a quick type and test pass.

## Verify a change

Run `bash tools/ci/check.sh` in a disposable checkout without credentials.
It checks the lock, Expo dependencies, TypeScript, app tests in Los Angeles
and Tokyo, automation tests and temporary web, Android and iOS exports.
Device behavior and the [Mac Vision service](../tools/vision/README.md)
need separate QA. Use synthetic inputs only.

Start each change on a fresh topic at current main. Use a GitHub ID-based
noreply address for author and committer. Stage only named files. Review
the full diff for private data, photos, local paths and credentials.

```sh
git worktree add -b fix/example ../fridge-example main
cd ../fridge-example
git add -- path/to/change
git diff --cached --check
git diff --cached
bash "$TRUSTED/tools/ci/ready.sh" "fix: describe the change"
```

`TRUSTED` points to a separately verified checkout of main. This command
commits locally. After an independent scope audit, the maintainer can
submit the one-commit topic from that checkout with

```sh
python3 -I -B "$TRUSTED/tools/ci/factory.py" submit fix/example
```

For an already audited staged change, `FRIDGE_SUBMIT=audited` on the
checkpoint command also submits it. Submission checks the exact public
repository ID, protections and parent before pushing only the topic
and opening a PR. Never force a push.

## Review policy

Features stay open for owner review and manual merge. No auto-merge,
merge queue or deployments. The read-only `fridge-verify` job tests
the head. A separate default-branch workflow examines Git metadata
and the latest run without executing PR code or consuming artifacts.
It posts `fridge-policy` on the exact head. Both checks must pass.
The policy requires one commit on current main with unchanged workflow
and CI files. Changes to that policy require separate maintainer review.

Record independent QA against the precise base and head, including
limitations. Refresh evidence after either changes. CI never grants
human approval. To undo an integrated change, prepare a revert on a
new topic and repeat review. Keep the last verified artifact and its
source and service hashes. Restoring code does not restore kitchen data.
