# J.A.R.V.I.S.

> **School project.** [Design iterations](docs/DESIGN-ITERATIONS.md) · [Under the hood](docs/UNDER-THE-HOOD.md) · [Reflection](docs/REFLECTION.md) · [Demo script](docs/DEMO-SCRIPT.md)

![JARVIS in Liquid Glass](docs/images/4-liquid-glass-light.jpg)

A local assistant HUD for your Obsidian vault, powered by **Claude Code** and **Codex** through your existing subscriptions. No API keys are needed.

## Start it

JARVIS runs as a background service that starts at login and restarts itself if it crashes. Open http://localhost:7777, or double-click **`start.command`**.

Manage the service with `~/JARVIS/bin/jarvis`:

| Command | What it does |
|---|---|
| `bin/jarvis install` | Start now and at every login |
| `bin/jarvis restart` | Restart (needed after editing `server.js`, not after `config.json`); waits for running jobs, `restart now` does not |
| `bin/jarvis stop` / `start` | Stop or start it |
| `bin/jarvis status` / `logs` | Check it's running / follow `logs/jarvis.log` |
| `bin/jarvis uninstall` | Remove the login service |
| `bin/jarvis doctor` | Ask every AI engine to answer and show who is signed in |
| `bin/jarvis update` | Update Claude Code, Codex, Antigravity (Gemini) and Grok, then restart |

Without the service: `cd ~/JARVIS && node server.js --open` (Ctrl+C to stop).

## Which Claude model

JARVIS picks the Claude model for each request and never uses Fable:
- **Sonnet** for everyday requests: questions, notes, tasks, calendar, email, music and quick chat.
- **Opus** for building software, finished documents, careful writing or editing, analysis, maths, plans, decisions and long requests. The Team's architect, lead and reviewers, the Council's judge and document corrections always use Opus.
- **Haiku** only for small background jobs: routing, the agenda, health checks and chat summaries.

In AUTO, the router decides, and the reply header shows the model (for example "chose Claude · Opus"). When Claude is picked by hand, JARVIS decides from the request itself. Setting `claudeModel` in `config.json` overrides the choice, except that Fable is always refused.

## How "no API key" works

JARVIS doesn't call any AI API itself. It runs the official command-line tools that are already signed in on this Mac:

| Engine | Command it runs | Signed in with |
|---|---|---|
| Claude | `claude -p … --output-format stream-json` | your Claude Pro/Max login (`claude` → `/login`) |
| Codex | `codex exec --json …` | your ChatGPT login (`codex login`) |
| Gemini | `agy -p … --output-format stream-json` (Antigravity CLI) | your Google login (run `agy` once) |
| Grok | `grok -p … --output-format streaming-json` | your SuperGrok or X Premium+ login (`grok login`) |

Before starting a CLI, the server removes `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `GOOGLE_API_KEY`, `XAI_API_KEY` and `GROK_API_KEY` from its environment. That way a stray key can't quietly switch you to paid API billing. Usage counts against your normal subscription limits.

Both tools run **inside your vault folder**, so they read and follow `CLAUDE.md` and can use your `/daily`, `/capture`, `/process-inbox`, `/weekly-review` and `/connect` commands.

## What's on screen

- **Outlook** (Microsoft 365 connector, connected on claude.ai → Settings → Connectors): JARVIS can search and read your Outlook email, calendar, people and OneDrive/SharePoint files, and write drafts (new, reply, reply-all) and calendar events. It cannot send, forward, delete, trash or relabel Outlook mail. Say "Outlook" (or "school"/"work" email) to use it; "Gmail" for Gmail; otherwise it checks both. Outlook events appear under Engagements and important unread Outlook mail under Correspondence with an **Outlook** tag. The allowed tools are listed in `config.json` → `claudeExtraTools`.

- **Engine health**: the CLAUDE / CODEX / GEMINI / GROK pills at the top show a green dot when the engine is up, red when it is down or signed out, grey when not checked yet. JARVIS checks every engine with a tiny prompt each hour while idle (`healthCheckMinutes`, 0 turns it off), and every real run updates it too: a sign-in error marks the engine down at once, the next success marks it up. Hover a pill for the reason, click one to check them all now. Engines that are down are left out of Team builds, the Workshop, the Council, the Suggestion Box and AUTO (if every engine looks down, JARVIS tries them anyway). `GET /health` (or `/api/engine-health`, add `?fresh=1` to check now) returns the same as JSON.

- **Look**: the HUD uses **Liquid Glass** by default: Apple-style frosted glass panels over a slowly drifting colour wallpaper, capsule buttons, message bubbles, and it follows your Mac's light or dark appearance. Switch to **Ink & Paper** or **Green Leather** with the picker in the Study header (remembered in this browser). Themes live in `public/glass.css`, `public/ink.css` and `public/gentleman.css`.

- **Comms console**: chat with Claude, Codex, Gemini or Grok (use the toggle). Replies stream in live, and each file the AI reads or edits shows as an amber line. The conversation continues until you press **NEW SESSION**.
- **Voice**: click the arc reactor or the mic (or press ⌘J) to talk, and say "Jarvis, …" if you like. Turn on **VOICE: ON** to have replies read aloud in a British voice. Voice input works in Chrome and Safari; in Safari, Siri/Dictation must be enabled.
- **Mission objectives**: every `- [ ]` task across your vault. Click a task to tick it off in the actual note, or Alt-click to open its note. New objectives go under `## Today` in `Areas/To-do.md`.
- **Protocols**: one-click buttons that run your Claude Code commands. They run in a fresh session so they don't clutter the chat.
- **Vault archive**: your most recent notes plus full-text search. Click a note to read it, or use **OPEN IN OBSIDIAN** and **ASK JARVIS** from there.
- **✦ AUTO** (default): JARVIS decides who handles each request. Clear cases are instant (slash commands go to Claude, "ask grok …" goes to Grok, "second opinion" goes to the swarm). Everything else is decided by a quick, cheap Claude Haiku call: coding goes to Claude or Codex in the coding workspace, real-time news and X to Grok, calendar and music to Claude, big decisions to the swarm. Follow-ups stay with the same engine. Each reply shows where it was routed and why.
- **Coding**: when a request is a coding job, the engine works in `~/JARVIS-Code` (`codeWorkspace`) instead of your vault. It makes a folder per project, writes the code, installs dependencies, runs it to check it works, and tells you how to run it. Here engines may run dev tools (npm, node, python, pip, git, swift, cargo and others, see `codeTools` in `server.js`) and reach the network, but not delete files or pipe downloads into a shell. Coding jobs get up to 45 minutes (`codeTimeoutMinutes`).
- **Review a Document**: drop a Word document (.docx, also .doc, .rtf, .odt, .txt, .md, .pdf) onto The Study, or use the **Review a Document** service. Type an optional brief (word limit, referencing style, rubric, focus) and press Proceed. JARVIS checks everything: verdict and grade, the brief and word count, spelling and grammar (every error quoted with its paragraph number), clarity, structure and argument, facts and figures (key ones verified on the web), citations and references, consistency and formatting, plus the top 5 fixes. The full report is saved to `Resources/Reviews/` in your vault (undo works on it); your original file is never changed. AUTO uses Claude for reviews; pick Council for every model's opinion. Uploads are kept in `~/JARVIS/uploads/`.
- **Corrections back as Word**: after a review, press **✒ Correct it & return the .docx** (or type "correct it"; with a fresh upload, typing "correct it" skips straight to corrections). JARVIS fixes spelling, grammar, punctuation, clumsy phrasing, consistency, certain factual errors and citation formatting, inside your own Word file so styles and layout survive. You get two files: **(corrected).docx** (downloads automatically) and **(tracked changes).docx**, where every edit is a Word tracked change by "J.A.R.V.I.S." that you can accept or reject. He never adds content or invents sources; anything that needs you (missing references, too short, weak argument) is listed under *Still for you*. Non-Word files (.rtf, .odt, .txt…) are converted to .docx first; PDFs can be reviewed but not corrected in place.
- **Shareable programs**: coding jobs are built to be sent to other people. With no platform named, apps are made as one self-contained `index.html` (no install, no internet, opens on any phone or computer); desktop tools say which systems they run on. Every project gets a README and never contains keys, passwords or paths from this Mac. After a build, a workshop card offers **▶ Try it** (opens on `localhost:7778`, a separate origin so project code can't touch JARVIS), **⤓ Single file**, **⤓ Package for sharing** (a clean .zip without `node_modules`, virtualenvs, `.git` or `.env` secrets) and **Show in Finder** (then AirDrop, Mail or Messages). Packages land in your downloads and in `~/JARVIS-Code/_shared/`. **The Workshop** service lists every project; "share it" or "package it" works by voice or text too.
- **⚒ Team build**: for a new app, game, website or program, AUTO (or the **⚒ Team** button) puts every AI to work on it together: **Claude** (Architect) writes `PLAN.md` with an acceptance checklist, **Codex** (Builder) implements and tests it, **Gemini** and **Grok** (Reviewers) inspect it read-only in parallel for bugs, gaps, design, accessibility and secrets, then **Claude** (Lead) fixes every valid point and finishes the README. Each stage shows live in its own card with a timer against its time limit; a line on top says which stage is running and the total time. If a stage goes quiet for half its stall limit, its card turns red ("quiet for 6:10 · stopped if silent 12 min") so you can tell stuck from busy. A stage that fails says why (timed out, stalled, error, no answer) and the team carries on. If every reviewer fails, a stand-in reviewer (another engine, or the lead) steps in. Roles fall back to whoever is available. The build runs on the server, not in the browser: reloading the page, closing the tab or a dropped connection does not stop it. When the HUD comes back it opens the Workshop and replays the build so far, then follows it live (and shows the result if it finished while you were away). Only **Belay** stops it. One team build runs at a time. The **⚜ Council** works the same way: its answers keep coming on the server if you reload, and the verdict appears when the HUD reconnects. If JARVIS itself restarts mid-build, the build is marked interrupted; the project folder keeps what was made. Expect 10-30 minutes; it uses all four subscriptions.
- **⚒ The Workshop** (tab above the Study): a space just for the team. Pick **A new project** or an existing one from `~/JARVIS-Code`, describe what you want, and press **Build together** (⌘Enter). All engines work on it in the stages above and their cards stream into the Workshop log, not the Study. Click a project to get its Try / Package / Publish / Polish buttons.
- **✉ Suggestion Box** (tab above the Study): every AI reads JARVIS's own code read-only and says what it would most like improved (features, bugs, its prompts, tools and timeouts). Press **Ask the staff**, or it happens by itself once a week when JARVIS is idle (`weeklySuggestions: false` turns that off). Approve or dismiss each one; approved ones have **Copy as task** to paste into Claude Code, then **Mark done**. Dismissed ideas are not suggested again. Stored in `.state/suggestions.json`.
- **🌐 Publish link**: on any workshop card. After you confirm, JARVIS creates a public GitHub repository under your account (signed in with `gh auth login`) and, for web apps, switches on GitHub Pages, giving a link like `https://<you>.github.io/<project>/` that anyone can open. Commits use GitHub's private no-reply email. Delete a repository on github.com whenever you like. Typing "publish it" works too.
- **Swarm**: choose **⬡ SWARM** in the provider switch. Your question goes to every engine at once (Claude, Codex, Gemini, Grok), each answers on its own in read-only mode, and you watch them work side by side. Then Claude merges the answers into one reply, says where they disagreed and which one it sided with, and reads it out. Engines that aren't signed in are skipped with a note. Swarm never edits files: switch back to one engine to act on the answer.
- **Agenda**: today's and tomorrow's Google Calendar events. Refreshed hourly (6:00 to 23:00), after JARVIS changes your calendar, or with ↻.
- **Heads-up alerts**: JARVIS speaks up and sends a Mac notification 10 minutes before each event (`alertMinutes`), and once a day after 9:00 about tasks due today or overdue. Due dates are read from `📅 2026-11-30`, `due:: 2026-11-30` or `@due(2026-11-30)`.
- **Morning briefing**: the first time you open the HUD each day, JARVIS reads out your schedule, top 3 priorities, yesterday's open loops and the inbox. Also on the **MORNING BRIEF** button. Turn off with `"autoBriefing": false`.
- **Debrief**: **DEBRIEF** starts a spoken end-of-day conversation (three questions, the mic opens by itself after each one), then writes a Debrief section into today's daily note and updates the To-do. Esc ends it.
- **Focus music**: **FOCUS MUSIC** (or "play some jazz") finds music with the Spotify connector and plays it in the Spotify app via `bin/spotify`.
- **Wake word**: **WAKE: ON** keeps the mic listening for "Jarvis, …". It pauses while JARVIS works or speaks. Note: in Chrome, browser speech recognition sends mic audio to Google while it listens.
- **Vault health**: inbox count, unlinked notes, due/overdue tasks and your daily-note streak. Click a gauge for details.
- **Undo**: JARVIS snapshots the vault before and after every AI run. **↺ UNDO** (in the console header, or under a reply) puts back exactly the files that run changed. Files you edited again since are left alone. The history lives in `~/JARVIS/.vault-history`, not in your vault.
- **📁 Deliverables**: ask for finished files and JARVIS makes them all, in one new folder per task under `~/Documents/JARVIS Deliverables/` (e.g. `2026-12-07 Lisbon team offsite/`). "Give me everything I need" works: it decides what the job needs. Word and PDF are made with `bin/docmaker` (Markdown to a styled .docx with real Word headings, lists and tables, plus a PDF printed by Chrome); spreadsheets (.xlsx, with formulas) and slide decks (.pptx) with Python in `tools/.venv` (openpyxl, python-pptx, python-docx); shareable apps as a self-contained `index.html` in a subfolder; plus `00 Contents.md` listing everything. The reply shows a card: click a file to open it, **Open the folder**, or **⤓ Zip it all** to send it. Follow-ups ("make the budget cheaper") update the same folder. The **Deliverables** service lists past folders. Change the location with `deliverablesFolder`.
- **Email and Drive**: Claude can search and read your Gmail and write *drafts* (never send, reply, forward or delete: you send from Gmail yourself), and read Google Drive. The morning briefing includes important unread email. During the hourly calendar check JARVIS also picks out unread emails that need you (people, deadlines, money; not newsletters) and lists them under **Correspondence** in the left panel, with an alert for new ones. Click one to have it summarised with a suggested reply. Turn the watch off with `"mailWatch": false`.
- **Focus Session**: the **Focus Session** service, or typing "focus 45 on the essay", starts a timer on the watch face (and in the browser tab). Spoken alerts wait until it ends, except events about to start. At the end you hear a chime and it is logged under `## Focus` in today's daily note. "stop focus" ends it early (still logged).
- **⚒ Polish with the team**: on any workshop card, or say "have the team improve tip-calculator…". The Architect adds a *Next round* section to the project's `PLAN.md`, Codex builds it, Gemini and Grok review, Claude fixes. Existing features are kept.
- **Upgrades**: when JARVIS's files change, an open HUD offers **Reload the HUD**. `bin/jarvis restart` waits for running jobs to finish (`restart now` skips the wait).
- **Memory**: JARVIS keeps lasting facts and preferences in `_AI/JARVIS Memory.md` in your vault, and every engine sees them. Say "remember that I prefer morning meetings", or type a fact under **The Butler's Book → Memory**; click × to forget one. You can edit the note yourself. It never stores passwords or codes.
- **Routines**: say or type something like "every weekday at 8:30 give me the market news" and JARVIS adds a routine (to `routines` in `config.json`). At that time it runs the prompt on the right engine, files the answer in `Resources/Routines/`, sends a notification and announces it. **Butler's Book → Routines** lists them, with **Run**, pause (Ⅱ) and remove (×). A routine missed while the Mac slept still runs within 90 minutes.
- **Roll Call and Ledger**: **Roll Call** asks every engine for a one-word reply and shows who is signed in (and how fast). **Ledger** counts runs per engine today and this week, average time, failures and a 7-day chart. If an engine fails twice in a row, AUTO rests it for 20 minutes (its pill shows *resting*).
- **Automatic fallback**: if an engine fails without answering, JARVIS hands the same request to the next available one (`autoFallback`).
- **Pictures**: drop, pick or paste (⌘V in the command line) a screenshot or photo, then ask about it: "what is this error?", "build this design". Claude or Codex looks at it (iPhone HEIC photos are converted).
- **Conversation memory**: like a normal Claude chat, JARVIS remembers what you talked about. Every exchange is saved in `~/JARVIS/.state/conversations` (one `.json` for the HUD and one `.md` per conversation). When an engine starts a fresh session, or you switch engine mid-conversation, it is told what was said so far plus a short summary of your recent conversations, and it can search the full transcripts. Conversations that go quiet for 15 minutes get a title and summary from the quick model. **The Butler's Book → Chats** lists them: search, click one to carry on where you left off, × to delete it (JARVIS then forgets it). **NEW SESSION** starts a new conversation; the old one stays remembered.
- **The Study keeps your conversation** across reloads (in this browser). **Keep** saves the visible conversation as a note in your inbox. ↑/↓ in the command line recall earlier commands; type **help** for a summary of what JARVIS can do.
- **Quick capture**: **CAPTURE** writes a note to `Inbox/` straight away. **FILE WITH AI** runs `/capture` so Claude files and links it.

Shortcuts: ⌘K focuses the input, ⌘J toggles the mic, ↑/↓ recall earlier commands, Esc closes the viewer or aborts a running request.

## JARVIS voice

Replies are spoken by **Kokoro**, a free neural voice model that runs entirely on this Mac. Nothing is sent online, and you don't need an API key or account. It lives in `tts/` (Python venv + models, about 350 MB).

- **Voice picker** (top of the console): George (default), a George × Fable blend, Fable, Lewis, Daniel, or the built-in macOS voices. Choosing one plays a test line.
- **FX: ON/OFF** switches the subtle "suit" filter (EQ, a light metallic flanger and a small room) on or off.
- **VOICE: ON/OFF** mutes spoken replies. Esc stops JARVIS mid-sentence.
- Default voice and speed live in `config.json` (`ttsVoice`, `ttsSpeed`). You can also blend voices, e.g. `"bm_george:70,bm_lewis:30"`.
- Samples of each voice are in `tts/samples/`.

## Safety

- The server only listens on `127.0.0.1`, so other devices can't reach it. It rejects requests from other websites, using Host/Origin checks and a required header.
- The vault endpoints can't read or write outside the vault or inside hidden folders.
- **Claude** can auto-edit files in the vault (`acceptEdits`), but it can only run the shell commands pre-approved in `server.js` (vault search, `ls`, `mv`, `mkdir`, `date`, …) plus any you add in `claudeExtraTools`. Anything else is blocked, and the HUD tells you what was blocked.
- **Codex** runs in its `workspace-write` sandbox, which can write inside the vault and has no network for shell commands.
- **Gemini** runs with `--approval-mode auto_edit`: it can edit files but can't run shell commands without approval, so those are blocked.
- **Grok** uses the same `claudePermissionMode` (`acceptEdits`): it can edit files in the vault, other actions are blocked.
- To allow more, edit `config.json`. **↺ UNDO** covers one AI run at a time; Time Machine is still worth having.

## Settings (`config.json`)

| Key | What it does |
|---|---|
| `vault` | Path to your vault |
| `port` | Default 7777 |
| `todoFile` / `todoSection` | Where new objectives go |
| `dailyFolder` / `inboxFolder` | Match your `/daily` and capture folders |
| `claudeModel` / `codexModel` / `geminiModel` | Leave empty to use each CLI's default |
| `grokModel` | Grok model (empty = the CLI's default; `grok models` lists them) |
| `geminiApprovalMode` | `auto_edit` (default), `default` or `plan` (read-only) |
| `claudeExtraTools` | Extra tools Claude may use without asking, e.g. `["Bash(git:*)", "Bash(open:*)"]` |
| `claudePermissionMode` | `acceptEdits` (default) or `plan` for read-only |
| `codexSandbox` | `workspace-write` (default) or `read-only` |
| `runTimeoutMinutes` | Stops runaway jobs (default 15) |
| `routerModel` | Model that picks the engine in AUTO mode (default `haiku`) |
| `codeWorkspace` / `codeTimeoutMinutes` | Folder for coding projects (default `~/JARVIS-Code`) and their time limit |
| `codeExtraTools` | Extra tool rules for coding jobs, e.g. `["Bash(docker:*)"]` |
| `disabledEngines` | Engines to leave out of AUTO, swarm and the switch, e.g. `["gemini"]` |
| `swarmJudge` | Engine that merges swarm answers (default `claude`) |
| `swarmTimeoutMinutes` | Time limit per swarm agent (default 5) |
| `autoBriefing` | Morning briefing on first visit each day (default `true`) |
| `alertMinutes` | Minutes before an event to warn you; `0` turns event alerts off (default 10) |
| `agendaRefreshMinutes` / `agendaModel` | How often the calendar is fetched (default 60) and with which Claude model (default `haiku`, the cheapest) |
| `notifications` | macOS notifications for alerts (default `true`) |
| `vaultSnapshots` | Snapshot the vault around every AI run, for undo (default `true`) |
| `memoryFile` | Note holding JARVIS's memory (default `_AI/JARVIS Memory.md`) |
| `routines` | Scheduled prompts: `[{ "name", "at": "08:30", "days": "daily"\|"weekdays"\|"weekends"\|"mon,fri", "prompt", "engine", "enabled" }]` |
| `routinesFolder` | Where routine answers are filed (default `Resources/Routines`) |
| `mailWatch` | Look for important unread email during the calendar check (default `true`) |
| `uploadKeepDays` | Days to keep uploaded documents and pictures in `uploads/` (default 30) |
| `healthCheckMinutes` | How often to check every engine is signed in and answering, while idle (default 60; 0 = only on demand) |
| `weeklySuggestions` | Ask every AI for improvement ideas once a week when idle (default `true`) |
| `reviewTimeoutMinutes` / `stallMinutes` | Team builds: time limit per reviewer (default 12) and how long any stage may go silent before it is stopped (default 12) |
| `deliverablesFolder` | Where deliverables folders are made (default `~/Documents/JARVIS Deliverables`) |
| `autoFallback` | Retry a failed request on the next engine (default `true`) |
| `calendarToolPrefix` | Name prefix of your Google Calendar connector's tools |

Settings reload by themselves when you save `config.json` (except `port`).

## Troubleshooting

- **CLAUDE/CODEX OFFLINE**: the tool isn't installed or isn't on the PATH. Run `which claude` / `which codex` in Terminal.
- **"log in" errors**: run `claude` (then `/login`) or `codex login` once in Terminal.
- **Port busy**: JARVIS is already running. Just open http://localhost:7777.
- **GEMINI OFFLINE / auth errors**: Gemini runs through Google's Antigravity CLI. Run `agy` once in Terminal, sign in with Google, then remove `"gemini"` from `disabledEngines` in `config.json`.
- **GROK OFFLINE / "Not signed in"**: run `grok login` once in Terminal. It needs a SuperGrok or X Premium+ subscription.
- **Agenda says "Calendar unavailable"**: check the Google Calendar connector is connected in Claude (`claude mcp list`), then press ↻.
