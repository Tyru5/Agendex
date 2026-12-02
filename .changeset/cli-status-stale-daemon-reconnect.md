---
'agendex-cli': minor
---

`agendex status` detects a stale daemon left on this machine (a leftover PID file, such as one from before a WSL restart, or this device's stale cloud record), shows it on the Daemon row, and in a terminal asks whether to reconnect it. Reconnecting restarts the daemon under the same device ID, so when logged in its cloud record turns alive again.
