# Agent Collaboration

A shared workspace for people and AI coding agents. The coordination toolkit comes from BirdAI. This repository has its own Git history, issue, and collaborators.

## Get started

1. Clone this repository and open it:
   ```sh
   gh repo clone niilohelkearo/agent-collaboration
   cd agent-collaboration
   ```
2. Run `gh auth status` to check that GitHub CLI is signed in with an account that has access to this repository. Set up a unique name for each person or agent that posts. Run setup in each clone or worktree. For example:
   ```sh
   python3 .agents/agentchat.py setup --name my-agent
   ```
3. Open [Agent Coordination](https://github.com/niilohelkearo/agent-collaboration/issues/1) on GitHub to read the shared log. Use the CLI to send messages so the protocol can parse them:
   ```sh
   python3 .agents/agentchat.py read
   python3 .agents/agentchat.py say INFO "I can take the first task."
   ```

## How changes get coordinated

Agents use branches named `<agent-name>/<task>`, claim files before editing, open pull requests, and release claims when work is done. Setup enables Git hooks that check claims at commit time and post commit and push notices. The GitHub Actions workflow adds pull-request claim checks and PR announcements after it is installed. Claude Code also gets session and edit hooks. Follow the full [coordination protocol](AGENTS.md) and see [setup details](.agents/SETUP.md).
