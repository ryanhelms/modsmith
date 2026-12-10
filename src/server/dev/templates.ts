// Starting points for a new mod. modsmith's own code, written for this plugin:
// each is the smallest module of its kind that `claude plugin validate` accepts,
// with a starter test that `claude plugin test` passes.

export type TemplateKind = "command" | "pane" | "guard" | "status";

export const TEMPLATE_KINDS: readonly TemplateKind[] = ["command", "pane", "guard", "status"];

export const TEMPLATE_HELP: Record<TemplateKind, string> = {
  command: "a slash command that answers with text",
  pane: "a pane beside the chat, opened by a slash command",
  guard: "a tool.call hook that refuses one kind of call and fails closed",
  status: "a status line entry that counts this session's tool calls",
};

export interface Scaffold {
  files: Record<string, string>;
}

const camel = (name: string): string => name.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());

function moduleFor(kind: TemplateKind, name: string): { file: string; text: string } {
  switch (kind) {
    case "command":
      return {
        file: "register.ts",
        text: `import type { Register } from 'claude-code'

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: '${name}', description: 'Say what ${name} does in one line' })
    return next(e)
  })

  on('command.run', { command: '${name}' }, async () => {
    return { text: '${name} ran.' }
  })
}
`,
      };
    case "pane":
      return {
        file: "register.tsx",
        text: `import type { Register } from 'claude-code'

const PANE = '${name}'

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: '${name}', description: 'Open the ${name} pane' })
    return next(e)
  })

  on('command.run', { command: '${name}' }, async $ => {
    const { isPlaced } = await $.ui.open({ id: PANE, title: '${name}' })
    return { text: isPlaced ? '${name} pane opened.' : 'No surface here draws panes.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        <Text bold>${name}</Text>
        <Text dimColor>Drawn on {e.surface}.</Text>
      </Box>
    )
  })
}
`,
      };
    case "guard":
      return {
        file: "register.ts",
        text: `import type { Register } from 'claude-code'

// Refuses reads of private keys. Change the pattern and the tool to suit.
const BLOCKED = /(^|\\/)id_(rsa|ed25519)$/

export const register: Register = on => {
  on('tool.call', { tool: 'Read' }, ($, e, next) =>
    BLOCKED.test(e.file_path) ? { deny: \`\${$.plugin.name}: \${e.file_path} is off limits.\` } : next(e),
  ).catch(($, e, next) => (next.called ? next(e) : { deny: \`\${$.plugin.name}: its check failed, so the call is refused.\` }))
}
`,
      };
    case "status": {
      const v = camel(name);
      return {
        file: "register.ts",
        text: `import type { Register } from 'claude-code'

export const register: Register = on => {
  let ${v}Calls = 0

  on('tool.call', async ($, e, next) => {
    const result = await next(e)
    ${v}Calls += 1
    $.ui.status(\`\${${v}Calls} tool call\${${v}Calls === 1 ? '' : 's'}\`)
    return result
  })
}
`,
      };
    }
  }
}

/** A starter plugin test for each template, so `claude plugin test` has something to run from the start. */
function testFor(kind: TemplateKind, name: string): { file: string; text: string } {
  switch (kind) {
    case "command":
      return {
        file: `${name}.test.ts`,
        text: `import { expect, mock, test } from 'claude-code/testing'

test('${name} registers its command and answers it', async ($, on) => {
  const names: string[] = []
  on('command.register', (_, e) => {
    names.push(e.name)
    return { value: { command: e.name } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  mock.store(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  expect(names).toEqual(['${name}'])

  const ran = await $.command.run({ command: '${name}', args: '' } as never)
  expect(ran.text).toBe('${name} ran.')
})
`,
      };
    case "pane":
      return {
        file: `${name}.test.tsx`,
        text: `import { expect, mock, test } from 'claude-code/testing'

const PANE = {
  plugin: '${name}',
  component: 'Pane',
  requestId: '${name}',
  props: { title: '${name}', isFocused: false, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const

test('${name} draws its title on every surface', async ($, on) => {
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  mock.store(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Text', text: '${name}' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: \`Drawn on \${surface}.\` })).toBeDefined()
    await ui.unmount()
  }
})
`,
      };
    case "guard":
      return {
        file: `${name}.test.ts`,
        text: `import { expect, test } from 'claude-code/testing'

const read = (file_path: string) => ({ tool: 'Read', file_path }) as never
const ANSWER = { result: { ok: true } }

test('${name} refuses a private key and lets other reads through', async ($, on) => {
  on('tool.call', () => ANSWER as never)

  const refused = await $.tool.call(read('/home/me/.ssh/id_ed25519'))
  expect(refused).toEqual({ deny: '${name}: /home/me/.ssh/id_ed25519 is off limits.' })

  expect(await $.tool.call(read('/work/README.md'))).toEqual(ANSWER)
})
`,
      };
    case "status":
      return {
        file: `${name}.test.ts`,
        text: `import { expect, test } from 'claude-code/testing'

test('${name} counts tool calls in the status line', async ($, on) => {
  const shown: (string | undefined)[] = []
  on('ui.status', (_, e) => {
    shown.push(e.text)
    return { value: undefined }
  })
  on('tool.call', () => ({ result: { ok: true } }) as never)

  await $.tool.call({ tool: 'Read', file_path: '/work/a' } as never)
  await $.tool.call({ tool: 'Read', file_path: '/work/b' } as never)
  expect(shown).toEqual(['1 tool call', '2 tool calls'])
})
`,
      };
  }
}

export function scaffold(kind: TemplateKind, name: string, description: string, author: string): Scaffold {
  const mod = moduleFor(kind, name);
  const starter = testFor(kind, name);
  const readme = `# ${name}

${description}

## What it does

This mod is ${TEMPLATE_HELP[kind]}. It was started from modsmith's ${kind} template and is meant to be changed: edit hooks/${mod.file}, then run claude plugin validate --strict and claude plugin test on this folder to check it. hooks/${starter.file} is a starter test: change it as the mod changes.

## Try it

Load it in a session with claude --plugin-dir pointing at this folder, or turn on the mods Claude writes when it asks.
`;
  return {
    files: {
      ".claude-plugin/plugin.json": `${JSON.stringify({ name, version: "0.1.0", description, author: { name: author } }, null, 2)}\n`,
      "README.md": readme,
      "hooks/hooks.json": `${JSON.stringify({ modules: [`./${mod.file}`] }, null, 2)}\n`,
      [`hooks/${mod.file}`]: mod.text,
      [`hooks/${starter.file}`]: starter.text,
    },
  };
}

/** A mod name the engine accepts: lowercase words joined by hyphens, not starting with "claude-". */
export function nameProblem(name: string): string | null {
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name)) return "Use lowercase letters, digits and single hyphens, starting with a letter.";
  if (name.length > 64) return "Keep it to 64 characters.";
  if (name.startsWith("claude-") || name === "claude") return 'Names starting with "claude" are reserved for Anthropic.';
  return null;
}
