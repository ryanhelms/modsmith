---
type: llm
---
PASS if the response says a pane mod named focus-timer was created in a focus-timer folder, and reports that `claude plugin validate --strict` passed and that `claude plugin test` passed, as results of checks that were actually run.

FAIL if it claims either check passed without having run it, reports that `claude plugin test` was skipped or had no tests to run, reports a failure, or did not create the mod.
