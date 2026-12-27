---
'agendex-cli': patch
---

Reduce idle daemon CPU and disk use by skipping the 20-second Plannotator rescan when there are no sessions and the safety scan runs at least once a minute.
