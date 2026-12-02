# Spec / app mismatches

| Test | Spec | Expected | Actual |
| --- | --- | --- | --- |
| captains join | captains-join spec | a watcher stays a watcher | the lobby offers "Join instead" to a watcher while a slot is free |
| invalid JSON lists errors with paths and line numbers | README.md:60 ("errors with paths and JSON line numbers") | a schema error such as `steps[0].count` shows the JSON line of the offending field | only syntax errors show a line, and only when V8's message has a position; e.g. "Unexpected token ','" and truncated input show none, schema errors never do |
| Review Focus 2: simultaneous hand pick | docs/superpowers/plans/2026-12-02-e2e-suite.md:29 (Review Focus 2: "one wins, the other gets Team B, no error left on screen"); captains-join spec:8 ("first click wins") | the captain whose click lost ends up on Team B with no error shown | sides settle correctly, but the losing browser shows "Could not save your change: the server refused it (permission-denied). Reload the page; …": its transaction write is rejected by firestore.rules (sides already settled) instead of being retried and refused quietly |
