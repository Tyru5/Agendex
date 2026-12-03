---
'agendex-cli': minor
---

The plan outline turns into an animated audio waveform while music is playing on your machine, including browser audio such as YouTube Music. The local API asks the OS media session whether anything is playing (macOS Now Playing, `playerctl` on Linux, system media sessions on Windows); it never records audio. Hovering the outline pauses the wave, and reduced motion turns it off.
