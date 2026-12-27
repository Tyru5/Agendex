---
'agendex-cli': patch
---

`agendex sync` now stops and asks you to log in if the cloud rejects your session after a refresh attempt. Run it again after login to resume without resending unchanged plans the cloud already accepted.
