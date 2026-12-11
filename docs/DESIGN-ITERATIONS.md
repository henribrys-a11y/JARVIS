# Design iterations

JARVIS was not designed once and then built. Every version came out of using the previous one every day and running into what did not work. This page shows the four looks the HUD went through, and what changed in the features underneath.

All screenshots use a demo vault with made-up notes, tasks and events, not real data.

## Timeline

| Date | Version | What changed | Why |
|---|---|---|---|
| 27 Nov 2026 | **v0: first prototype** | 650-line Node server, a chat box and the Obsidian vault. Claude and Codex only. | Test whether a web page can drive the AI command-line tools on a subscription, with no API keys. |
| end Nov | **v1: sci-fi HUD** | Cyan "arc reactor" core, monospace type, corner brackets: the film look. | Make it feel like JARVIS from Iron Man. |
| early Dec | **v2: Green Leather, "The Study"** | Bottle-green leather, brass, ivory clock face, serif type. Persona becomes a British butler ("sir"). | The sci-fi look was cool for five minutes but tiring to read all day. A butler's study fits the voice better. |
| 4 Dec | **v3: Ink & Paper** | Cream paper, iron-gall ink, red accents. Selectable next to Green Leather. | Lighter and calmer for daytime and long text. |
| 4–9 Dec | Features | Four engines (Claude, Codex, Gemini, Grok), memory, routines, Gmail and Calendar, deliverables (Word, PDF, slides), conversation memory, the Workshop (all engines build together) and the Suggestion Box (engines propose improvements to JARVIS itself). | Each feature came from something I kept doing by hand. |
| 10 Dec | **v4: Liquid Glass** | Frosted glass panels, capsule buttons, message bubbles, automatic light and dark mode. Becomes the default. | Inspired by Apple's Liquid Glass. Easier to read, more modern, and it matches the rest of my Mac. |
| 11 Dec | Polish | Layout fits laptop screens, engine health dots (green or red), Outlook. | I could not see everything on my own laptop, and I could not tell when an engine had stopped working. |

The full history is in the git log: `git log --reverse --oneline`.

## v1: sci-fi HUD

![Sci-fi HUD](images/1-scifi-hud.jpg)

The base layer (`public/style.css`). The arc-reactor ring pulses when JARVIS listens or speaks.

**Problem:** thin cyan text on black is hard to read for more than a few minutes, and the letter-spaced capitals made everything feel the same.

## v2: Green Leather ("The Study")

![Green Leather](images/2-green-leather.jpg)

`public/gentleman.css`. The ring became a brass clock (it still pulses). Panels got names from a butler's world: Engagements (calendar), Correspondence (mail), Affairs in Hand (tasks), The Library (notes).

**Problem:** beautiful, but dark and heavy. The small caps were hard to scan quickly.

## v3: Ink & Paper

![Ink & Paper](images/3-ink-and-paper.jpg)

`public/ink.css`. Same layout, printed on cream paper.

**Problem:** better in daylight, but it still looked like a costume rather than a tool.

## v4: Liquid Glass (current)

![Liquid Glass, light](images/4-liquid-glass-light.jpg)
![Liquid Glass, dark](images/5-liquid-glass-dark.jpg)

`public/glass.css`. Translucent panels with `backdrop-filter: blur()`, a soft colour background, rounded capsules and chat bubbles. It follows the Mac's light or dark mode. The older themes are still in the theme picker, top of The Study.

Things I fixed after living with it for a day:
- On a 13-inch laptop the right column was cut off and the command bar collapsed. The side panels now scroll on their own and the middle column shrinks.
- Engine status pills now show **up**, **down**, **signed out** or **no quota**, and you can click one to check all engines again.

## The Workshop

![The Workshop](images/6-workshop.jpg)

A tab where all four AIs build one project together: Claude plans, Codex builds, Gemini and Grok review, and Claude fixes the review comments. Each stage shows a live timer, so you can tell if it is still working or stuck.

## What I learned about designing it

- **Readability beats style.** Every redesign made text easier to read, not fancier.
- **Keep the layout, swap the skin.** All four themes share one HTML layout. A theme is only a CSS file loaded on top, so I could try ideas in an evening without breaking anything.
- **Use it, then fix it.** Most changes came from real annoyances: text cut off, a build that seemed frozen, an engine that silently stopped working.
