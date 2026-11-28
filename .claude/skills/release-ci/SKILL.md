---
name: release-ci
description: After the author asks for a push to main (which releases), wait for the CI run and read its result. Use only when pushing or checking a release's CI.
---

# Release and CI

1. Push only when the author asked: `git fetch && git rebase origin/main`,
   then `git push`. CI runs every test, in the real app too, and publishes
   the next patch.
2. `node tools/ci.mjs --wait` waits quietly for the run and prints each
   failing test with its error, and the release. Don't poll Actions or
   read logs.
3. A test in Obsidian is tried twice; one named flaky passed only the
   second time, and wants fixing.
4. Only when the summary isn't enough:
   `git show origin/ci-results:obsidian-tests.txt`.
