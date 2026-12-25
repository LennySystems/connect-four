# Connect Four

Connect Four in the browser, built live on stream from an empty folder with Claude.

**Play it:** https://lennysystems-connect-four.pages.dev

- You play red against an AI (yellow): Easy, Medium or Hard.
- The AI is negamax with alpha-beta pruning, center-first move ordering, and iterative deepening against a time budget. It runs in a Web Worker, so the page never freezes.
- Hint, undo, and the game survives a page refresh.
- Keyboard play (arrows, Enter, 1-7, H for a hint), screen reader announcements, and the system's reduce-motion setting is respected.

No build step and no dependencies: open `index.html` through any static web server.

Files: `index.html` (page), `style.css` (look), `game.js` (rules, UI, saving, undo), `ai.js` (the AI).

Watch the builds: [Twitch](https://twitch.tv/lennysystems) · [YouTube](https://www.youtube.com/@lennysystems)

MIT licensed.
