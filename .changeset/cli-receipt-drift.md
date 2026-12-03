---
'agendex-cli': minor
---

Plan receipts now report drift: mentioned files that later work changed or deleted after the plan's window closed, the commits that did it, and how many commits reached the default branch since the plan. The MCP `get_plan` result includes it as `receipt.drift`, so agents can check whether an older plan is still safe to resume.
