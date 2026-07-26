# forge-dispatch

Run [agentforge](https://www.npmjs.com/package/@alexeino/agentforge)'s Claude Code subagents directly from the CLI — no VS Code, no copy-pasting prompts.

## Install

**Recommended — global install:**

```sh
npm install -g forge-dispatch
```

This installs the `fd` command, usable from any project on your machine — JS or not. Nothing gets written to the project you run it in beyond what `agentforge` scaffolds (`.claude/agents/*.md`, `.claude/settings.json`, `CLAUDE.md`); no `package.json` or `node_modules` required in that project.

**Alternative — local install, JS projects only:** if your team wants everyone using the same pinned `forge-dispatch` version instead of relying on whatever's globally installed per-machine, add it as a dev dependency:

```sh
npm install --save-dev forge-dispatch
```

Then run it via `npx fd review` or an npm script (`"scripts": { "review": "fd review" }`). This only works in projects that already have `package.json`/npm — non-JS projects should use the global install above.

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
3. Runs `branch-code-reviewer` and `branch-security-reviewer` headlessly, asking each to save its findings as JSON to a file under `.forge-dispatch/findings/`. If that file exists and parses, its findings are posted as inline, line-anchored PR comments; otherwise the agent's full markdown review is posted as one general comment. Re-running `fd pr` updates those comments in place rather than duplicating them.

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
- The [GitHub CLI](https://cli.github.com/) (`gh`), installed and authenticated (`gh auth login`), for `fd pr`. If `gh` isn't installed or isn't authenticated, `fd pr` checks this up front (before pushing anything) and tells you which one it is and how to fix it — no partial pushes or half-finished PRs from a failed auth check.
- The [Claude Code VS Code extension](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code) installed and VS Code running, for `--interactive` mode.
- `.claude/agents/code-reviewer.md` and `.claude/agents/security-reviewer.md` in your project, scaffolded by [`@alexeino/agentforge`](https://www.npmjs.com/package/@alexeino/agentforge)'s `forge init`. If they're missing, `fd` will offer to run `npx @alexeino/agentforge@latest init` for you — always the newest published agentforge, never a stale cached version. This only scaffolds *missing* files; it won't touch or overwrite agent files a project already has, even if they're from an older agentforge version — re-run `npx @alexeino/agentforge@latest init` yourself to refresh those.
- For `--branch` and `fd pr`, agentforge >= 1.0.2 (scaffolds `branch-code-reviewer.md` and `branch-security-reviewer.md` — older versions hardcoded HEAD as the reviewed branch).
- For inline PR comments specifically, agentforge >= 1.0.4 (branch-scoped agents write structured findings to a file when asked; older versions only produce freeform markdown, so `fd pr` falls back to general comments).

## License

ISC
