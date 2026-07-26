# forge-dispatch

Run [agentforge](https://www.npmjs.com/package/@alexeino/agentforge)'s Claude Code subagents directly from the CLI — no VS Code, no copy-pasting prompts.

## Install

```sh
npm install -g forge-dispatch
```

This installs the `fd` command.

## Usage

```sh
fd review   # run the code-reviewer subagent headlessly, save findings to a markdown file
fd secure   # run the security-reviewer subagent headlessly, save findings to a markdown file
fd pr       # push the current branch, create/update a PR, and post findings as GitHub comments
```

`review` and `secure` run entirely via the `claude` CLI (no VS Code involved) and write their findings to `.forge-dispatch/reviews/<agent>-[branch-]<timestamp>.md` in the current project, printing the file path when done. `.forge-dispatch/` is automatically added to `.gitignore` on first use.

`pr` operates on whatever branch is currently checked out (no `--branch` flag) and runs entirely via the `claude` and `gh` CLIs:

1. Confirms with you before doing anything ("This will push '\<branch\>' to origin and create/update a PR against '\<base\>'. Continue?").
2. Pushes the current branch and creates a PR against `--base` (default `main`), or reuses the existing open PR for that branch if one already exists — safe to re-run after pushing more commits.
3. Runs `branch-code-reviewer` and `branch-security-reviewer` headlessly and posts their findings as PR comments — inline, line-anchored comments if the agent emits structured findings (not yet supported by agentforge as of this writing), otherwise one general comment per agent with the full review. Re-running `fd pr` updates those comments in place rather than duplicating them.

Add `--interactive` to `review`, `secure`, or `pr` to fall back to the old behavior instead: opening Claude Code chat tab(s) pre-filled with the prompt, which you submit yourself — no headless execution, no `gh`/GitHub calls.

### Reviewing a branch instead of the whole project

Pass `--branch <name>` to `fd review`/`fd secure` to scope the review to a branch's changes instead of the whole project. This dispatches to agentforge's branch-scoped agents (`branch-code-reviewer` / `branch-security-reviewer`) instead of the whole-project ones:

```sh
fd review --branch feature/my-branch            # diff against main (default)
fd review --branch feature/my-branch --base develop
fd secure --branch feature/my-branch
```

`fd pr` doesn't take `--branch` — it always operates on the currently checked-out branch, since that's the one being pushed.

## Requirements

- The [Claude Code CLI](https://code.claude.com/docs) (`claude`) installed and on your `PATH` (`npm install -g @anthropic-ai/claude-code`), for headless `fd review`/`fd secure`/`fd pr`.
- The [GitHub CLI](https://cli.github.com/) (`gh`), installed and authenticated (`gh auth login`), for `fd pr`.
- The [Claude Code VS Code extension](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code) installed and VS Code running, for `--interactive` mode.
- `.claude/agents/code-reviewer.md` and `.claude/agents/security-reviewer.md` in your project, scaffolded by [`@alexeino/agentforge`](https://www.npmjs.com/package/@alexeino/agentforge)'s `forge init`. If they're missing, `fd` will offer to run `npx @alexeino/agentforge init` for you.
- For `--branch` and `fd pr`, agentforge >= 1.0.2 (scaffolds `branch-code-reviewer.md` and `branch-security-reviewer.md` — older versions hardcoded HEAD as the reviewed branch).

## License

ISC
