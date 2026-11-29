---
'agendex-cli': patch
---

`agendex view` only opens canonical `/shared/<token>` links on the configured or default Agendex site, and the browser opener accepts only http(s) URLs and no longer runs them through `cmd /c start` on Windows.
