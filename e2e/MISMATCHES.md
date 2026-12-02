# Spec / app mismatches

| Test | Spec | Expected | Actual |
| --- | --- | --- | --- |
| captains join | captains-join spec | a watcher stays a watcher | the lobby offers "Join instead" to a watcher while a slot is free |
| invalid JSON lists errors with paths and line numbers | README.md:60 ("errors with paths and JSON line numbers") | a schema error such as `steps[0].count` shows the JSON line of the offending field | only syntax errors show a line, and only when V8's message has a position; e.g. "Unexpected token ','" and truncated input show none, schema errors never do |
