---
'agendex-cli': patch
---

`agendex start` now recognizes its background supervisor and worker even when the CLI path does not contain `agendex`, avoiding a 30-second startup timeout.
