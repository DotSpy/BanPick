# Spec / app mismatches

| Test | Spec | Expected | Actual |
| --- | --- | --- | --- |
| Review Focus 2: simultaneous hand pick | docs/superpowers/plans/2026-12-02-e2e-suite.md:29 (Review Focus 2: "one wins, the other gets Team B, no error left on screen"); captains-join spec:8 ("first click wins") | the captain whose click lost ends up on Team B with no error shown | sides settle correctly, but the losing browser shows "Could not save your change: the server refused it (permission-denied). Reload the page; …": its transaction write is rejected by firestore.rules (sides already settled) instead of being retried and refused quietly |
