# forge-dispatch

Launch [agentforge](https://www.npmjs.com/package/@alexeino/agentforge)'s Claude Code subagents directly in the Claude Code VS Code extension's chat panel — no copy-pasting prompts required.

## Install

```sh
npm install -g forge-dispatch
```

This installs the `fd` command.

## Usage

```sh
fd review   # open a Claude Code tab pre-filled to run the code-reviewer subagent
fd secure   # open a Claude Code tab pre-filled to run the security-reviewer subagent
fd pr       # open both, one after another, in separate tabs
```

Each command pre-fills the Claude Code chat prompt box — you still press Enter to submit.

## Requirements

- The [Claude Code VS Code extension](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code) installed and VS Code running.
- `.claude/agents/code-reviewer.md` and `.claude/agents/security-reviewer.md` in your project, scaffolded by [`@alexeino/agentforge`](https://www.npmjs.com/package/@alexeino/agentforge)'s `forge init`. If they're missing, `fd` will offer to run `npx @alexeino/agentforge init` for you.

## License

ISC
