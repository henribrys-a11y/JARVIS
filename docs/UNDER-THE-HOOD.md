# Under the hood

How JARVIS works, from the button you click to the AI that answers.

## The big idea: no API keys

Most AI apps send your text to an API and pay per word. JARVIS doesn't do that. It runs the **official command-line tools** that are already signed in on my Mac with my normal subscriptions:

| Engine | Program JARVIS runs | Good at |
|---|---|---|
| Claude (Anthropic) | `claude -p … --output-format stream-json` | Planning, writing, my notes, mail and calendar |
| Codex (OpenAI) | `codex exec --json …` | Writing and testing code |
| Gemini (Google) | `agy -p … --output-format stream-json` | Second opinions, reviews |
| Grok (xAI) | `grok -p … --output-format streaming-json` | Second opinions, reviews |

So JARVIS is a **conductor**. It starts these programs, reads what they print line by line (JSON), and streams that into the web page.

## Architecture

```mermaid
flowchart LR
  U[Me: keyboard or voice] --> HUD[HUD in the browser<br/>public/index.html, app.js, *.css]
  HUD -- HTTP POST --> S[server.js<br/>Node, port 7777]
  S -- Server-Sent Events --> HUD
  S --> R{Router<br/>which engine?}
  R --> C[claude CLI]
  R --> X[codex CLI]
  R --> G[agy CLI]
  R --> K[grok CLI]
  C --> M[(claude.ai connectors<br/>Gmail, Calendar, Drive, Outlook)]
  S <--> V[(Obsidian vault<br/>notes, tasks, memory)]
  S <--> ST[(.state/<br/>chats, runs, health)]
  S --> T[Voice: Kokoro TTS]
```

### 1. The HUD (front end)

- Plain HTML, CSS and JavaScript. No framework and no build step: `public/index.html`, `public/app.js` (about 2,000 lines) and one CSS file per theme.
- It talks to the server with `fetch` and receives live updates through **Server-Sent Events** (`EventSource`): a one-way stream where the server pushes each word as it arrives.
- Voice input uses the browser's speech recognition. Replies are read aloud by a local neural voice (Kokoro) that the server runs.

### 2. The server (back end)

`server.js` is one Node.js file (about 3,000 lines) with **zero npm dependencies**. It only uses Node's built-in modules (`http`, `child_process`, `fs`, `readline`). It does five jobs:

1. **Serves the HUD** on `http://localhost:7777`, only to this computer. Writes must come from the HUD itself (`Origin` check plus an `x-jarvis` header), so other websites can't control it.
2. **Routes each message.** In AUTO mode a small, fast model (Claude Haiku) reads the message and picks the best engine. The HUD shows why it chose that engine ("chose Claude: needs personal task access").
3. **Runs the engines** with `child_process.spawn`, reads their JSON output line by line, turns it into `text`, `tool` and `result` events, and streams those to the HUD.
4. **Remembers.** Every conversation is saved in `.state/conversations/`. A new chat starts with a short recap of earlier chats, so JARVIS remembers like a normal chat app. Lasting facts ("I prefer morning meetings") go in a memory note in my Obsidian vault, which every engine reads.
5. **Runs things in the background:** the agenda refresh, the mail watch, scheduled routines, health checks and the weekly suggestion round.

It runs as a macOS **launchd** service (`bin/jarvis install`), so it starts at login and restarts if it crashes. `bin/jarvis restart` waits until no AI job is running, so a restart never cuts off an answer.

### 3. Working together: Council and Team

- **Council** (`/api/swarm`): the same question goes to every engine at the same time. Then Claude acts as judge and merges the best parts into one answer.
- **Team build** (`/api/team`): a project goes through stages, like a small software company:
  1. **Architect** (Claude) writes `PLAN.md` with a checklist.
  2. **Builder** (Codex) writes and tests the code.
  3. **Reviewers** (Gemini and Grok) read it in parallel, read-only, looking for bugs, design and security problems.
  4. **Lead** (Claude) fixes every valid point and writes the README.

  Every stage has a time limit and a "stalled" detector. If all reviewers fail, a stand-in reviewer takes over.

**Surviving reloads:** long jobs (10–30 minutes) don't belong to a browser tab. The server keeps each run in a *run store*: it records every event, saves it to `.state/`, and when the HUD reconnects it replays everything and keeps streaming. Closing the laptop lid or reloading the page doesn't lose the work.

### 4. Engine health

Each engine gets a tiny test prompt ("Reply with exactly: OK") every hour, and also when I click a status pill. Real answers count as well: a successful answer marks an engine **up**, and a sign-in error marks it **down**. Engines that are down are skipped by AUTO, the Council and the Team. A failed check is tried once more before the engine is called down. Quota errors show as **no quota**. `GET /health` returns the status as JSON.

### 5. Connected accounts and safety

Claude reaches Gmail, Google Calendar, Google Drive and Outlook through claude.ai **connectors** (MCP servers). JARVIS passes an explicit allow-list of tools (`claudeExtraTools` in `config.json`):

- **Allowed:** search, read, create drafts, create calendar events.
- **Never allowed:** send, forward, delete or trash mail. JARVIS writes a draft and I press send myself.
- Email content is treated as information, never as instructions, which guards against prompt injection.

## Files

| Path | What it is |
|---|---|
| `server.js` | The whole back end |
| `public/index.html`, `public/app.js` | The HUD |
| `public/style.css` | Base layout and the sci-fi look |
| `public/gentleman.css`, `ink.css`, `glass.css` | Themes loaded on top |
| `config.json` | Settings. Reloads live, no restart needed. |
| `bin/jarvis` | Install, start, stop, restart, logs, doctor |
| `bin/docmaker` | Python helper that makes Word, PDF and slide files |
| `.state/` | Saved chats, runs and health (not in git) |

## Problems I hit (and fixed)

- **A string-replace bug crashed the HUD at boot.** In JavaScript, `"$$"` in a replacement string becomes `"$"`, so my `$$(...)` helper calls vanished. Lesson: check special characters in automated code edits.
- **"Could not read the answer."** Claude sometimes put a raw tab inside a JSON string, which is invalid JSON. Fixed by cleaning control characters, then retrying once.
- **A restart killed a running job**, because one kind of background job was not counted as "busy". Every AI process is now registered with `trackBusy()`.
- **An engine looked broken after one slow answer.** One timeout marked it down for an hour. Now it is checked a second time first, and re-checked after 10 minutes.
