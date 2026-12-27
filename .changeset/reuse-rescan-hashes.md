---
'agendex-cli': patch
---

Reduce daemon CPU use during periodic rescans by skipping repeated content hashing for unchanged plans already synced to the current account.
