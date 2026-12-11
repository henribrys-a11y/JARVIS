<!-- DRAFT written with AI from the project history. Rewrite it in your own words and add your own experiences before handing it in. Check your school's rules on AI use. Delete this comment when done. Limit: 500 words. -->

# Reflection

**What I wanted to make.** I wanted a personal assistant like JARVIS from Iron Man: one place where I can talk to AI about my own notes, calendar, email and school work. I also wanted to use the AI subscriptions I already had instead of paying for API keys. So the main question was whether a simple web page could control the official AI command-line tools on my Mac.

**How it went.** The first version, at the end of November, was a 650-line server with a chat box. It worked, which surprised me, and after that the project kept growing. I added more engines (Codex, Gemini, Grok), a memory, my calendar and Gmail, voice, and later Outlook. The biggest step was the Workshop, where four AIs build a program together, each with its own role. It felt like managing a small team instead of using one chatbot.

**Design.** The look changed four times: from a sci-fi HUD to a green-leather "gentleman's study", then ink and paper, and finally Apple-style Liquid Glass. Each redesign came from using JARVIS every day and noticing what bothered me. The cyan text was tiring to read, the leather was too dark, and on my laptop part of the screen was cut off. I learned that a design is only good when it still works after a week of real use. Keeping one layout with different CSS themes made it easy to experiment without breaking anything.

**What was hard.** Long jobs like a team build take 10 to 30 minutes, and a page reload used to kill them. I had to learn how to keep the work running on the server and let the page reconnect and replay what it missed. Other bugs were small but annoying: one wrong character in an automatic code edit crashed the whole HUD, a stray tab in an AI's reply broke the JSON, and an engine looked "down" after a single slow answer. Every bug taught me to test the real app, not just assume my change worked.

**Working with AI.** I built JARVIS together with AI coding assistants, and JARVIS can even suggest improvements to itself. That was very fast, but I learned that I still have to stay in charge. I decided what to build, tested every feature, and set the rules, for example that JARVIS may write email drafts but never send, delete or forward anything. AI gets you far quickly, but you still need to understand the system to know when an answer is wrong.

**What I would do differently.** I would plan the architecture earlier, especially the part that keeps long jobs alive. I would also write automated tests, because I checked most things by hand. Next steps are a wake word, so I don't have to click, and a version that runs on my phone.

**What I learned.** Technically: Node.js, streaming with Server-Sent Events, child processes, CSS design systems and a bit of security (allow-lists and origin checks). More generally: build something small that works, use it, and improve it step by step.
