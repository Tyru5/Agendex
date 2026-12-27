---
'agendex-cli': patch
---

The CLI checks the standard sync limits before uploading, so oversized plans no longer consume bandwidth or delay the next sync. If your fork raises these limits, build the CLI and server from the same checkout.
