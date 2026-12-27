---
'agendex-cli': patch
---

After a connection drops, rerunning `agendex sync` skips unchanged plans the cloud already acknowledged before the interruption.
