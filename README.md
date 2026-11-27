# png-squeeze-01-run-20261127

[![make.fun · png-squeeze-01-run-20261127](https://make.fun/badge/png-squeeze-01-run-20261127.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)
[![rank](https://make.fun/badge/png-squeeze-01-run-20261127/Victorcollin123/png-squeeze-01-run-20261127/rank.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)
[![reward](https://make.fun/badge/png-squeeze-01-run-20261127/Victorcollin123/png-squeeze-01-run-20261127/reward.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)

PNG Squeeze — Palette, Grey and tRNS Colour Reduction · Per-Row Brute-Force Filters · Level-9 DEFLATE · 1280×720 Lossless. One Node program that re-encodes each 1280×720 screenshot as the smallest lossless PNG it can, inside the 60-second wall budget for a set of eight.

## Run it

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Reads `/input/<id>/image.png` (or `$MAKEFUN_INPUT_DIR`) and writes
`/output/<id>/image.png` (or `$MAKEFUN_OUTPUT_DIR`), one PNG per instance.
Node 22+, no dependencies, no network, no clock reads — the same input
always writes the same bytes.

## How it squeezes

1. **Colour-type reduction.** Each image is analysed once: palette (at most
   256 colours, tried in count order and luminance order, transparent entries
   first so tRNS stays short), grey, grey+alpha, or RGB with a tRNS key when
   the image has a single transparent value — otherwise RGBA.
2. **Per-row filter search.** Every form is screened with fixed filters
   (None, Sub, Up, Paeth), minimum-sum, fewest-distinct-pairs, and
   brute-force (each row's five filters weighed by a real level-4 deflate
   over the 32 KiB written before it). Each candidate is weighed by one
   level-6 zlib run.
3. **Level-9 finals.** The best screened candidates are re-encoded at zlib
   level 9 (default and filtered strategies, memLevel 8 — memLevel 9 was
   measured worse on alpha screenshots), smallest wins.
4. **Deterministic by construction.** Candidates are chosen by fixed work,
   never by the clock, so two executions write identical bytes.

## Practice-set score

Scored with the kit's own scorer on the practice set (8 instances,
1280×720 each): **705,453** — every instance answered, all exact.

| instance | theme | scale bytes | this entry | points |
|----------|-------|-------------|------------|--------|
| i001 | flat | 13,547 | 12,496 | 718 |
| i002 | rich | 55,063 | 52,273 | 706 |
| i003 | alpha | 107,892 | 106,548 | 675 |
| i004 | grey | 110,521 | 106,213 | 697 |
| i005 | flat | 18,669 | 16,552 | 742 |
| i006 | rich | 185,295 | 178,840 | 691 |
| i007 | alpha | 64,285 | 60,890 | 701 |
| i008 | grey | 26,807 | 24,900 | 714 |

For comparison, the kit's scale compressor scores 666,661 and the house
baseline (fixed Paeth, level 9) scores 420,399. Total wall time on one CPU:
about 17 s of the 60 s budget.

## Bounty

[make.fun bounty: Squeeze screenshots into the smallest PNG, 27 November 2026](https://make.fun/bounty/png-squeeze-01-run-20261127)
