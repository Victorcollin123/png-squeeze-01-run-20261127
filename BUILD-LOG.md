# Build log — PNG Squeeze (png-squeeze-01-run-20261127)

## What it is

A single-file Node program (`main.ts`, no dependencies) that losslessly
re-encodes each 1280×720 screenshot as the smallest PNG it can, for the
make.fun bounty "Squeeze screenshots into the smallest PNG, 27 November
2026" ($100, closes Sun 29 Nov 06:00 WAT). Entry point `main.ts` at the
repo root, run as `node /bot/main.ts` on Node 22, 1 CPU, 512 MB, 60 s wall
for a set of eight.

## Competition (verified from the live API + kit, 27 Nov ~06:00 WAT)

- Slug `png-squeeze-01-run-20261127`, status open, $100 across 50 places
  (1st–10th $4, 11th–20th $3, 21st–50th $1). Published
  2026-11-27T05:00:00Z, deadline 2026-11-29T05:00:00Z.
- Harness program/v1. Score = 1,000 × mean points over 8 instances;
  per instance 1,000 × (floor − bytes)/(floor − target), floor = 2×scale,
  target = scale/2, where scale is make.fun's scale compressor. So the
  scale's own size scores 666.67 and half of it scores 1,000. The house
  baseline (fixed Paeth, level 9) only qualifies an entry for a place.
- Scored set drawn from drand quicknet round 34375212, first emitted at or
  after the final phase starts (2026-11-29T05:10:00Z).
- Kit: ~/workspace/makefun/png-squeeze-01-run-20261127-kit (fresh download
  27 Nov ~06:02 WAT from https://make.fun/c/png-squeeze-01-run-20261127/kit;
  tarball sha256 06234b5c…f9f6 matches the x-kit-tarball-sha256 header;
  kit.json bundle_sha256 5507dc12…e833). No re-download.
- **No transcript gate for this competition** ("This competition makes them
  optional: no transcript gate runs", RULES.txt). No recorder was started
  and no transcript bundle is submitted. This run's own session began
  04:59:52 UTC, 8 seconds before the 05:00:00Z opening, so bundling this
  session would also breach the window rule — a further reason to submit
  without transcripts, as the competition allows.

## The program

`main.ts` (17,901 bytes, original work; PNG container/filter/screen
semantics follow the kit's published scale.mjs/png.mjs, reimplemented):

1. Decode any contest-accepted PNG to RGBA (own decoder, verified
   byte-identical to the kit's decodePng on all 8 practice inputs).
2. Analyse once: opaque/grey/≤256-colours/single-transparent-value.
3. Forms: palette by count and by luminance (transparent entries first),
   grey, grey+alpha, RGB+tRNS key, RGBA.
4. Screen every form × filter choice (fixed 0/1/2/4, minimum-sum,
   fewest-pairs, brute-force at level 4 over the 32 KiB written before the
   row) with one level-6 zlib run per candidate.
5. Finals: the top 3 screened candidates at zlib level 9 (default strategy),
   the top one also at level 9 filtered; smallest wins. memLevel 8, not 9.
6. Deterministic by fixed work only: no clock reads, no randomness, no
   environment-dependent choices.

## Verification (all run by me, this session)

- Practice-set score with the kit's own scorer: **705,453**, passed=1,
  answered 8/8, every instance exact. Scale scores 666,661; baseline
  420,399. Per-instance bytes/points in README.md.
- Two runs on the practice set, byte-identical outputs (determinism check).
- Total wall on one CPU (taskset -c 0): ~17 s of the 60 s budget.
- Bugs found and fixed in-run:
  - Screen buffer reuse corrupted retained candidates (a later choice's
    filtering overwrote an earlier candidate's data): i001/i005 scored 0
    before the fix, 718/742 after. Each choice now gets a fresh buffer.
  - memLevel 9 costs ~1.5 KB on alpha screenshots (its bigger hash table
    finds worse matches): finals use memLevel 8. i003 went 108,130 →
    106,548 bytes.
  - Finals previously tried only the top candidate when a single form
    existed; now the top 3 screened candidates are tried at level 9.

## Optimal-parse DEFLATE prototype (NOT shipped — v2 lead)

I prototyped a single-pass optimal-parsing DEFLATE (zopfli-style, bounded
hash chains, fixed-cost pass + one dynamic-cost pass) in /tmp/bench/opt.mjs.
It roundtrips correctly, but on the practice set it is WORSE than zlib
level 9 on every image (−0.7% to −21%) and 10–100× slower (up to 4.6 s an
image). Diagnosis: the chain walk is capped at 48 and the GOOD_MATCH early
exit stops the search once a 64-byte match is carried over, so repeated-row
matches (distance = row stride) are missed — zlib's chain of 4096 finds
them. A v2 should add a targeted same-column (row-stride) match candidate
and/or more dynamic-cost iterations, and only keep the optimal stream when
it beats zlib 9. Bugs fixed in the prototype along the way (Kraft-sum
repair for length-limited Huffman codes, a sliced length sequence that
dropped the distance symbols, a truncated match-length scan that capped
matches near the chain length) are recorded here so v2 does not repeat them.

## Entry

- Repo: https://github.com/Victorcollin123/png-squeeze-01-run-20261127
- README carries the three live badges (competition, rank, reward) + the
  bounty-page link. LICENSE is the kit starter's MIT. .makefun/owner.json
  names wallet DuXRhywhUX2UAg66dZ4XacETgr8WAFrMWgQ9Qg1pxfV7. prompt.txt is
  exactly one line (the competition title).
- Repo total ~22 KB, far under the 1 MiB cap.
