---
'agendex-cli': patch
---

Stop uploading the rest of a sync batch when hosted cloud access requires a subscription. The daemon retries pending plans automatically. Ended Plannotator sessions get one extra retry after a minute, only for the original account.
