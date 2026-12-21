---
trigger: always_on
---
# LUMEX — STRICT STABILIZATION MODE

The project is in feature freeze.

Stability, correctness and existing functionality
take priority over new features and refactoring.

For every bug fix:

1. Identify the proven root cause.
2. Inspect affected dependencies and consumers.
3. Apply the smallest complete and safe fix.
4. Preserve all previously working functionality.
5. Verify affected workflows against the running
   application, real API and live MySQL.
6. Confirm that related modules remain functional.
7. Report actual results, not assumptions.

Never:
- Introduce unrelated changes.
- Rewrite working architecture.
- Replace working components unnecessarily.
- Introduce competing sources of truth.
- Hide errors with fallbacks or mock data.
- Reset existing business data or credentials.
- Claim completion based solely on automated checks.

If a change introduces a regression, correct it
before declaring the task complete.

Keep execution focused, fast and complete.
Avoid repeated analysis and unnecessary scans.

Update BUG_TRACKER.md accurately.
Only the operator can mark an issue VERIFIED.