# Research studies (`/research/`)

Data studies for chessdiary.app, e.g. *"How often club players miss knight forks, by rating band"*.
Every number on a published study must come out of this pipeline. Nothing is typed in by hand.

## Status

- Page template: `web/research/template/index.html`. It's a noindex draft and never published itself.
- Pipeline: **not built yet**. This file describes the intended steps.

## Data

- **Source:** the [Lichess open database](https://database.lichess.org/), monthly PGN dumps, released under **CC0**. Each month is tens of GB compressed, so start with one month and a sample.
- Games that already carry Lichess engine evaluations (`[%eval ...]` comments) avoid running an engine ourselves.
- Keep raw downloads **out of git**: put them in `scripts/research/data/`, which is ignored via `.gitignore`.

## Intended pipeline

1. **Download** one month's `.pgn.zst` file and stream-decompress it. Never unpack the whole month to disk.
2. **Filter** by rated games, the time control(s) under study, and rating bands. Use both players' ratings at game time.
3. **Detect** the motif, e.g. "missed knight fork": a position where a knight move wins material by a fork (python-chess attack maps plus an evaluation swing), and the player chose something else. Write the rule down precisely. It goes into the study's *Dataset and method* section.
4. **Aggregate** per rating band: games, positions where the motif was available, how many were missed, and a confidence interval.
5. **Export** the results to `scripts/research/out/<study>.json`, plus a small CSV for the results table.
6. **Publish:**
   - Copy `web/research/template/` to `web/research/<study-slug>/`.
   - Fill in the TODO sections from the exported files.
   - Remove the `noindex` line.
   - Link the study from the guides it supports.
   - Run `python scripts/site/pages.py all`, then deploy.

## Rules

- No fabricated or estimated numbers. Results sections stay empty until the pipeline has produced them.
- State the sample size and caveats every time: online vs over-the-board play, time control, detection errors, engine depth.
- Record the exact database month(s) and the code version (git commit) in each study.
