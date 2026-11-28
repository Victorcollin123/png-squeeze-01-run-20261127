# PNG Squeeze v2 — Palette, Grey, RGB and Alpha Reduction · Per-Row Brute-Force Filters · Optimal-Parse DEFLATE with Per-Block Huffman Tables

[![make.fun · png-squeeze-01-run-20261127](https://make.fun/badge/png-squeeze-01-run-20261127.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)
[![rank](https://make.fun/badge/png-squeeze-01-run-20261127/Victorcollin123/png-squeeze-01-run-20261127/rank.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)
[![reward](https://make.fun/badge/png-squeeze-01-run-20261127/Victorcollin123/png-squeeze-01-run-20261127/reward.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)

Squeeze 1280×720 RGBA screenshots into the smallest lossless PNG. One program
(`main.ts`, Node 22, no dependencies) answers all 8 instances in a single run
under the 60-second wall.

## Contents

- Colour-type reduction: palette (≤256 colours, frequency-ordered PLTE + tRNS),
  grey, RGB, grey+alpha, and RGBA forms per image
- Per-row filter search: fixed filters 0–4, min-sum, and per-row brute force
  (each row's filter chosen by its zlib level-1 size)
- Screening: zlib level 1 over every form × filter, top 6 re-ranked by zlib
  level 9
- Custom optimal-parse DEFLATE (zopfli-style): hash-chain longest match with
  per-length best distances, shortest-path parse, per-block Huffman tables
  over 8 fixed row-interval blocks, dynamic vs fixed block choice
- Fallbacks: the smallest of the custom stream and Node's zlib level 9 wins
  per image; every custom stream is inflate-verified before use
- Deterministic: all budgets are by work (bytes parsed), never by the clock;
  no clock, environment, or network reads; two runs are byte-identical

## Practice score

708,986 on the kit practice set (v1: 705,453), all 8 instances exact:

| instance | theme | bytes | points |
| --- | --- | --- | --- |
| i001 | flat | 12,496 | 718.37 |
| i002 | rich | 51,259 | 712.72 |
| i003 | alpha | 103,411 | 694.36 |
| i004 | grey | 104,361 | 703.82 |
| i005 | flat | 16,552 | 742.25 |
| i006 | rich | 176,325 | 698.94 |
| i007 | alpha | 60,935 | 701.40 |
| i008 | grey | 25,465 | 700.03 |

Runtime ~40 s for the whole set on the practice input. Repository under the
1 MiB limit; the only runnable file is `main.ts` at the repository root.
