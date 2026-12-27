---
'agendex-cli': patch
---

Stop uploading the rest of a sync batch when hosted cloud access requires a subscription. The daemon retries pending plans automatically and keeps ended Plannotator sessions available for sync when access returns.
