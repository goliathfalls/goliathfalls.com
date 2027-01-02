# AI Game Jam 2027

Entry for Asmongold's AI Game Jam. Official rules: https://joinaigamejam.com/#/rules (re-read on January 1, 2027, just after the build window opened; entries are not open and the final terms are not published yet, so re-read both before submitting).

## Start rule

No game design document, prompts, art, music, story, levels, code or prototype for this game before January 1, 2027 at 07:00 CET (12:00 AM Central). Broad ideas and general tools only.

## Entry rules

- Submit by January 28, 11:59 PM Central (January 29, 06:59 CET).
- Entrants are 18 or older. Each person enters one game, alone or in one team.
- New work only. Reuse general-purpose tools and libraries, and credit them.
- Windows or browser, free, at least 15 minutes of gameplay, with a clear beginning and ending. Repeated runs count. Our goal is about 40 minutes.
- It must run without extra runtimes, a separate login, a webcam or a VR headset, and be suitable for livestreams.
- One standalone ZIP as the main download, not marked as a demo, on a new itch.io page dated January 1, 2027 or later. It stays free for the whole event. Limits: at most 512 MiB packed, 2 GiB unpacked, 10,000 files, 512 MiB per file. No passwords, nested archives or links. No launcher that downloads the game.
- Online play needs a build that organizers can review from the ZIP, plus an explanation of the server setup, when it is available and how many players it needs.
- Trailer on YouTube or Vimeo: at most 60 seconds, with at least 30 seconds of unedited gameplay in total (several clips can count). Titles and credits count toward the 60 seconds. No QR codes, download links, directions to a download or playtest requests in the trailer, its description, the thumbnail or the cover.
- The form also asks for a cover image (the YouTube thumbnail can serve), description, genre, controls, setup steps, estimated playtime, team credits and a private contact.
- List every AI tool used, for ideas, autocomplete, debugging, code, art, writing, audio, cover images and trailers.
- Keep dated history as proof. Never backdate.
- Never post builds or store links in the jam Discord, or ask jam members to playtest.
- A free game hosted on Spawn (spawn.co) is accepted instead of the itch.io ZIP. Our plan is the itch.io ZIP.
- The ZIP must be the page's only upload, with stored or Deflate compression and at most 200x expansion per file and overall. Browser games include their playable export.
- No real person's name, likeness, voice or persona without written permission, Asmongold included.
- Every creator signs in with Discord (account created before December 1, 2026). Twitch is optional, except to register a Twitch channel for the gifted-subscription award. The submitter also links itch.io and puts the proof code in the game description.
- The first submission locks the team and the listing. The build can be updated until the deadline, but each new build or entry edit is scanned and approved again. After the deadline it must stay unchanged.

## How it is judged

- Both public votes use trailers only: January 29-31 for the top 30, then a new vote after the live showcase on February 1. The trailer must sell the game alone.
- Judges' Choice: fun and gameplay 40%, originality and creativity 20%, execution and polish 15%, visual and audio presentation 15%, replayability 10%.
- We keep ownership of the game, even if it wins, and may sell it after the jam. The jam can broadcast, clip and archive the gameplay and trailer. The public pages do not mention open source, so check the final terms for that.

## Status

- January 1, 2027: the game and Direction B (The Drowned Shore) are approved. Design in `docs/design.md`, art in `concept/` and `assets/concept/`. The name is Goliath Falls. The story and the three giants (Breakpalm, Keelpicker, Hushbill) are chosen too, with pictures in `assets/concept/beasts/`.
- January 2, 2027: the story changed. Living giants are wild and carry no cities, and the town grows on the body after the fall. The pictures in `assets/concept/beasts/` are out of date. Read "The story" in `docs/design.md`.
- Git history started on January 1, 2027. Never import or backdate.
- This folder becomes a public repository: no secrets, private project names, machine names or home paths in any file.

## How we work

- Do the hard, right thing. Reject workarounds, embrace the pain, and fix root causes. Caching, timeouts, limits and caps are a crutch until the code is fast: measure, find the cause, fix it, measure again.
- Never lower a check's number to make it pass, and never hide a fault in the picture or the camera. Timers that are part of the game, such as a wind-up, are design and stay.
- Show the work. Every report and pull request names the fault, its real cause, the fix, the evidence, and any workaround still in place with its reason.

## Code

- Bun, Vite, TypeScript and Three.js. `bun run dev`, `bun run test`, `bun run e2e`, `bun run build`, `bun run format`.
- `src/sim` holds all rules, runs at a fixed 60 steps a second and never touches the page, so tests and a future server can run it. `src/render` only draws what the sim says.
- `src/sim/town.ts` holds the town's rules, shared by the pages (`town.html`, `hunter.html`), the hunt and the optional server (`server/town.ts`). Pages change the town only through `src/town/store.ts`.
- `giants.html` shows each giant in the real game: `bun run dev`, then open `/giants.html`. Drag to turn, scroll to come closer. It is a tool for us and is not part of the build. `bun e2e/giants.ts <folder>` takes pictures of it.
- Every pull request belongs to an issue, and the board shows them all. Write "Closes #12" in the description when it finishes the issue, or "Part of #12" when more follows. No issue yet? Open one first, two lines are enough. A check looks for it.
- A change is checked by "Rules, types and style" and a short fight in a browser (the tests tagged `@quick`). Merging puts nothing of the game online.
- A release runs every check on one commit of main, puts it online only when all are green, and publishes it: `gh workflow run release.yml -f version=v0.1.0`. Add `-f commit=<full commit>` for an earlier one. https://play.goliathfalls.com/api/health shows what runs.
- To put an earlier version online again: `gh workflow run release.yml -f version=v0.1.0 -f what="go back"`. Never start a release from your computer in another way.
- When a check of a release fails, read why first. `gh run rerun <run> --failed` starts only the failed jobs again, and both results stay visible. Never add automatic retries.
- To check two copies at once on one computer, set `GAME_PORT` and `TOWN_PORT` for `bun run e2e`.
- `src/numbers/` counts how the online version is played, and `server/numbers.ts` keeps it in a file of its own beside the towns and shows it at `/numbers` behind a key. The ZIP counts and sends nothing. `src/numbers/format.ts` is the whole list of what may be sent: never add names, addresses, free text or anything that tells one person apart, and change the sentence behind "Privacy" when the list grows. Nothing is sent before a page with that word was on the screen. Names in its lists are only added at the end.
- To see the page with your own test hunts: set `NUMBERS_KEY_HASH` to the SHA-256 of a key you make up, run `bun run online`, play with `?bot`, open `/numbers` and choose the computer players.
- Open the live game with `?from=test` when you play it by hand. That visit, and every later one from the same town, then counts as a test and not as a player.
- `bun run perf [old] [new]` measures what one frame of a built game costs. `--full` adds other screen sizes and growth with the company. `bun run perf:first [old] [new]` measures the loading of a first visit, which has no finished shaders yet, and of a second one. Never call a loading time good from a browser that had the game open before. `bun run perf:guard` checks draw calls, triangles, memory and the growth of a rule step against `e2e/perf/limits.json`. When it fails, find the cause rather than raise the limit. If something was added on purpose, run `bun run perf:guard --write`, commit the new limits, and write in the pull request what was added and what it costs.
- `src/sim/tuning.ts` holds the numbers that decide how the fight feels.
- `site/` is the website, goliathfalls.com. `site/public/` is served as it is, without a build step, and Vercel publishes it from `main`. The picture shown when somebody posts a link is `assets/site/share.jpg`, for the website and the game's pages. Each upload gives it a new address, because X keeps the old one for days.
- Pictures, models, textures, videos and sounds never go into this repository. `assets.json` says which files belong to a commit, and `assets/` holds them on your computer, ignored by Git.
  - `bun run assets` fetches what the game needs (`game` and `sound`). Name other groups to get them: `bun run assets site concept`. `dev`, `build` and `online` run it first. A missing or wrong file stops the build.
  - `bun run assets:put --source "Who made it" --licence "What allows it" assets/game/breakpalm.glb` uploads a file, updates `assets.json` and the links to it. Commit both. Names at cdn.goliathfalls.com contain a hash of the content, so nothing there is ever replaced.
  - `assets/sound/` is private, because our sound licences forbid offering the sounds as files. Players get them only inside the built game. The online version and `bun run zip` use `bun run assets --release`, which fails without them.
  - Import each file with `?url`, never by a path put together at run time. Pages opened from a folder cannot read files, so `bun run zip` writes models and textures into the page's script, and each `assets/sound/<name>.pack` into `sound/<name>.js`, which calls `goliathPack(name, base64)`. It fails when a listed file is in no script.
  - `cdn/access.js` runs at the CDN and lets only our own pages and local development read files from code. Changing it here does not change it there.
- `CREDITS.md` lists every AI tool and every reused library. Update it with each addition.
