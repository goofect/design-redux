---
name: release-ci
description: After the author asks for a push to main (which releases), wait for the CI run and read its result. Use only when pushing or checking a release's CI.
---

# Release and CI

1. Push only when the author asked, with `npm run push`: one call that
   checks (build, suites), fetches, rebases on origin/main, pushes, then
   waits quietly for CI and prints each failing test with its error, and
   the release. CI runs every test, in the real app too, and publishes the
   next patch. Don't poll Actions or read logs. A push that was made but
   whose wait broke off: `node tools/ci.mjs --wait`.
2. If it stops before pushing, it says why (a conflict, a failing check).
3. A test in Obsidian is tried twice; one named flaky passed only the
   second time, and wants fixing.
4. Only when the summary isn't enough:
   `git show origin/ci-results:obsidian-tests.txt`.
