# PGT ranking

Static PWA on GitHub Pages (same model as the Silver Games app): no backend, no Firebase.
- Results are fetched in the browser from `https://tournament-api.golfgamebook.com/api/1/site/tournament/<id>/leaderboard`.
- Competitions per season are listed in `config.json` (GameBook tournament ids). Add new ones there. A multi-round tournament can be split into separate competitions with `"round": 1`, `"round": 2` (SCR from that round's strokes, HCP from that round's `scoreTotal`).
- SCR is computed from hole strokes in the `scratch` list: a pickup (empty/"-" stroke) counts 2 × par + 2; positions by total strokes, equal totals share the position.
- HCP is shown as "PB HCP" (handicap stableford). It uses the primary/secondary list whose scores are not gross scores; positions are recomputed from the score (equal scores share the position; direction taken from GameBook's order). If both lists are stableford, the one with the higher top score (net PB) is used.
- Points: config `points` table, ties average the shared positions' points, best `bestN` results count.
- Manual competitions (GameBook app games without a tournament page): config entry with `results: {SCR: [[name, score]], HCP: [[name, score]]}`, `date`, `course`, `city`, and `scrFormat: "pb"` when SCR was gross stableford (higher wins); with `par` set, PB SCR is shown as strokes = par + (36 − PB) (same order). See `manualConvert` in app.js.
- Optional `city` on any competition is shown after the course name.
- `members` in config (per season): only these players get points; non-members are removed before positions are computed (positions among members only).
- `plannedEvents` in config = number of competitions in the season (hero shows played / planned).
- Layout copies the SilverGameBook app (green hero + framed photo, gold figure, pill tabs, .kisa list).
- Shared password: SHA-256 hash in `app.js` (`PASS`).
- Bump `CACHE` in `sw.js` and `app.js?v=` in `index.html` on every release.
- UI text is Finnish. Never use real player names (e.g. from other tours) as examples; use Matti Meikäläinen etc.
- GameBook blocks the HeadlessChrome user agent; in Playwright tests set a normal Chrome userAgent.
