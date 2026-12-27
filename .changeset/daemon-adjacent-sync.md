---
'agendex-cli': patch
---

Avoid uploading the same plan edit twice when the daemon's file watcher or safety scan queues it again during an upload.
