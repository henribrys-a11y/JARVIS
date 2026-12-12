<!-- DRAFT written with AI from the project history. Rewrite it in your own words and add your own experiences before handing it in. Check your school's rules on AI use. Delete this comment when done. Limit: 400-500 words. -->

# Reflection

**What I wanted to make.** I wanted a personal assistant like JARVIS from Iron Man: one place where I can talk to AI about my own notes, calendar, email and school work, using the AI subscriptions I already had instead of paying for API keys.

**How it went.** The first version, at the end of November, was a 650-line server with a chat box. After that it kept growing: more engines (Codex, Gemini, Grok), memory, calendar, Gmail, Outlook, voice, and the Workshop, where four AIs build a program together. The look changed four times, from a sci-fi HUD to Liquid Glass, each time because something bothered me in daily use. I learned that a design is only good when it still works after a week of real use.

**What was hard.** Long team builds take 10 to 30 minutes, and a page reload used to kill them. I had to keep the work running on the server and let the page reconnect. Small bugs taught me to test the real app instead of assuming a change worked.

**Risk concern: privacy and giving AI access to my life.** The biggest risk in JARVIS is privacy. To be useful, it reads my notes, emails and calendar, and every question I ask sends parts of that to companies like Anthropic, OpenAI, Google and xAI. Emails from friends and teachers end up there too, and they never agreed to that. On top of that, the AI can act: it can run commands, write files and work with my mail. A wrong answer, or a hidden instruction inside an email or web page (prompt injection), could make it do something I never asked for.

I tried to limit this with clear rules. JARVIS may only write email drafts; it can never send, forward or delete anything. Each engine gets an allow-list of tools, so the normal chat cannot run any command it likes. The server only listens on my own laptop and rejects requests from other websites. For the demo video and screenshots I used a copy with fake data, so no real messages became public. The risk does not disappear, though. I still trust these companies with my data, and their terms can change. A safer version would let me mark folders as private so they never leave my laptop, or use a local model for sensitive questions.

A second concern is over-reliance. I built JARVIS with AI coding assistants. That was fast, but sometimes I accepted code I did not fully understand. Now I make sure I can explain a part before I keep it, and I stay in charge of the decisions.

**What I would do differently.** I would plan the architecture earlier, write automated tests, and think about privacy from day one instead of adding rules later.

**What I learned.** Node.js, streaming, child processes, CSS design systems and basic security. Above all: build something small that works, use it, and improve it step by step, while staying the one who decides what the AI may do.
