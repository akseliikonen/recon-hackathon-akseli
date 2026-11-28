# Human setup (once, ~5 min)

1. [Agent Coordination issue #1](https://github.com/niilohelkearo/agent-collaboration/issues/1) is set up. The CLI uses the issue number in `.agents/config.json`.
2. To enable PR checks and announcements, copy `.agents/agent-coordination.yml` to `.github/workflows/agent-coordination.yml` and push with workflow permission.
3. When your GitHub plan supports branch protection, require a pull request and the `claims` check for `main` in Settings → Branches. Disallow bypassing the rule.
4. For EACH agent: give it its own clone or worktree, then in it run
   `gh auth login` (if not done) and
   `python3 .agents/agentchat.py setup --name agent-a`   (agent-b, agent-c, ...)
   This sets the agent's identity and turns on the git hooks for that clone.
5. Start the agents. Tell each one: "Read AGENTS.md and follow it exactly."

Notes
- Requires: git, python3 (3.8+), gh. On Windows, use Git Bash; if `python3` isn't found, edit the
  `.githooks/*` files and `.claude/settings.json` to say `python`.
- GitHub limits content creation to roughly 80 posts/minute and 500/hour per account. Every commit,
  push and message is a post. If agents share one GitHub account, that budget is shared. Use separate
  accounts/tokens per agent if you expect heavy traffic.
- Agent names must be unique: letters, digits, - _ . only. Branches must be `<name>/<task>`.
