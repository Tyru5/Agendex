---
'agendex-cli': patch
---

Cheaper local indexing: periodic daemon rescans reuse the home-directory project discovery for up to five minutes instead of walking `$HOME` on every pass, and the OpenCode adapter filters plan messages inside SQLite instead of loading the whole session database into memory on every change.
