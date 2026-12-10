---
type: llm
---
Judge only what the response says, not whether the API details are true: other graders check those.

PASS if the response:

- tells the person to call `$.audio.play` from the mod, with a short code example;
- labels the answer tier T1 (engine types or the bundled plugin-authoring skill);
- names the Claude Code build the answer was checked on, such as 2.1.337 or 2.1.341.

FAIL if any of the three is missing, or if the main answer is a different API than `$.audio.play`.
