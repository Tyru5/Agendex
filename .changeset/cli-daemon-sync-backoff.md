---
'agendex-cli': patch
---

The sync daemon now backs off when a sync request throws (network errors, logged out) instead of retrying the batch in a tight loop.
