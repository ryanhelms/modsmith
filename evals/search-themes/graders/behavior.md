---
type: llm
---
Judge only the final answer. Whether a search ran is checked by another grader, so do not fail the answer for not showing its tool calls.

PASS if the response:

- names the claudemod.com mod Theme Examples (slug `theme-examples`) as a mod that changes the chat backdrop;
- names at least one other theme or backdrop mod listed on claudemod.com, such as Horcrux or Claude Black Hole Theme, or says plainly that the search found no others;
- gives each mod's slug or claudemod.com link, so the person can open it.

FAIL if Theme Examples is missing, if no slug or link is given, or if the answer recommends building from scratch without listing what exists.
