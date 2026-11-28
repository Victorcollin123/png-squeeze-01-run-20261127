# PNG Squeeze v2 — Build Log

## Result

- Practice score: **708,986** (v1: 705,453, +3,533), all 8 instances exact.
- Runtime: ~40 s for the whole set (two runs: 40.4 s, 40.1 s), byte-identical outputs.
- Method: colour-type reduction (palette/grey/RGB/grey+alpha/RGBA), per-row filter
  search (fixed 0–4, min-sum, per-row brute force by zlib level-1 size),
  screening (zlib L1 over every form × filter, top 6 re-ranked by zlib L9),
  custom optimal-parse DEFLATE (hash-chain longest match with per-length best
  distances, shortest-path parse, per-block Huffman tables over 8 fixed
  row-interval blocks), smallest of the custom stream and zlib level 9 wins.

## Per-instance (practice set, kit scorer)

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

## Notes

- The v2 encoder was rebuilt fresh in-session after a VM restart wiped the
  /tmp experiment files; the rebuilt optimal-parse DEFLATE and per-block
  Huffman tables were verified by synthetic round-trips (random, repetitive,
  zeros, text, skew, 1-byte, 2-byte, empty) and by the kit scorer.
- Determinism: all budgets are by work (bytes parsed), never by the clock;
  no clock, environment, or network reads. Two runs produce byte-identical
  outputs (verified by diff).
- The custom stream is inflate-verified before use; on any verification
  failure the entry falls back to zlib level 9 for that image.
- Reference ceiling (zopfli --i15 on the same screened inputs) is ~787k;
  this entry closes part of that gap within the 60-second wall.
