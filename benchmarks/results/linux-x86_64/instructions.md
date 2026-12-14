# Instructions executed (deterministic, under Valgrind in a Linux arm64 VM)

Tomato v1.1.0 (release mode). valgrind-3.26.0 callgrind, Linux 7.0.0-48-generic x86_64, 128 cores. clang version 21.1.8, go1.27.4, rustc 1.100.0, Python 3.14.4. Every program ran 2 times; inputs are the counting inputs from sizes.txt.

These are INSTRUCTIONS EXECUTED by the whole process (startup included), not cycles. Valgrind has no pipeline model, so this says nothing about M1 cycles; it is the same on a busy machine and on an idle one.

| benchmark | input | tomato | go | rust | python |
| --- | --- | ---: | ---: | ---: | ---: |
| fib | 32 | 123.56 M | 102.99 M | 67.27 M | 3378.32 M |
| sieve | 1000000 | 33.18 M | 23.23 M | 24.63 M | 2494.52 M |
| matmul | 150 | 83.99 M | 55.97 M | 55.41 M | 5541.52 M |
| mandelbrot | 250 | 75.59 M | 38.48 M | 29.29 M | 7513.10 M |
| collatz | 50000 | 82.15 M | 53.30 M | 46.13 M | 8545.04 M |
| strings | 150000 | 69.39 M | 106.32 M | 94.28 M | 571.45 M |
| sort | 150000 | 22.70 M | 50.54 M | 35.87 M | 1025.98 M |
| wordcount | 250000 | 168.35 M | 192.68 M | 240.80 M | 934.09 M |
| bigint | 10000 | 71.93 M | 64.11 M | 74.74 M | 369.34 M |
| objects | 100000 | 42.76 M | 81.37 M | 56.46 M | 1959.73 M |
| nbody | 75000 | 224.01 M | 56.29 M | 30.46 M | 4171.75 M |
| spectral_norm | 220 | 91.52 M | 41.56 M | 33.42 M | 3312.23 M |
| fannkuch | 9 | 266.08 M | 124.49 M | 104.64 M | 23491.61 M |
| nqueens | 10 | 15.03 M | 10.61 M | 7.03 M | 304.83 M |
| binary_trees | 11 | 104.73 M | 54.19 M | 107.10 M | 611.95 M |
| levenshtein | 1100 | 72.93 M | 38.37 M | 33.68 M | 5791.99 M |
| knapsack | 700 | 66.84 M | 39.25 M | 31.50 M | 6892.95 M |
| life | 70 | 78.40 M | 29.59 M | 40.55 M | 2832.86 M |
| dijkstra | 160 | 24.53 M | 10.50 M | 7.02 M | 765.44 M |
| quicksort | 100000 | 48.96 M | 25.30 M | 21.79 M | 1769.87 M |
| kmers | 50000 | 155.79 M | 113.57 M | 66.80 M | 1066.64 M |
| revcomp | 50000 | 18.22 M | 54.23 M | 30.83 M | 314.03 M |
| tokenize | 50000 | 38.40 M | 58.84 M | 45.32 M | 907.74 M |
| crc32 | 200000 | 31.47 M | 18.12 M | 9.71 M | 2896.99 M |
| hof | 200000 | 43.64 M | 92.57 M | 21.95 M | 1423.19 M |

Tomato's instructions divided by each other language's (below 1.0 Tomato executes fewer instructions, above 1.0 more):

| benchmark | tomato ÷ go | tomato ÷ rust | tomato ÷ python |
| --- | ---: | ---: | ---: |
| fib | 1.20 | 1.84 | 0.04 |
| sieve | 1.43 | 1.35 | 0.01 |
| matmul | 1.50 | 1.52 | 0.02 |
| mandelbrot | 1.96 | 2.58 | 0.01 |
| collatz | 1.54 | 1.78 | 0.01 |
| strings | 0.65 | 0.74 | 0.12 |
| sort | 0.45 | 0.63 | 0.02 |
| wordcount | 0.87 | 0.70 | 0.18 |
| bigint | 1.12 | 0.96 | 0.19 |
| objects | 0.53 | 0.76 | 0.02 |
| nbody | 3.98 | 7.35 | 0.05 |
| spectral_norm | 2.20 | 2.74 | 0.03 |
| fannkuch | 2.14 | 2.54 | 0.01 |
| nqueens | 1.42 | 2.14 | 0.05 |
| binary_trees | 1.93 | 0.98 | 0.17 |
| levenshtein | 1.90 | 2.17 | 0.01 |
| knapsack | 1.70 | 2.12 | 0.01 |
| life | 2.65 | 1.93 | 0.03 |
| dijkstra | 2.34 | 3.50 | 0.03 |
| quicksort | 1.94 | 2.25 | 0.03 |
| kmers | 1.37 | 2.33 | 0.15 |
| revcomp | 0.34 | 0.59 | 0.06 |
| tokenize | 0.65 | 0.85 | 0.04 |
| crc32 | 1.74 | 3.24 | 0.01 |
| hof | 0.47 | 1.99 | 0.03 |

Run-to-run difference, (largest - smallest) / smallest over 2 runs, in percent:

| benchmark | tomato | go | rust | python |
| --- | ---: | ---: | ---: | ---: |
| fib | 0.0000 | 0.0012 | 0.0000 | 0.0000 |
| sieve | 0.0000 | 0.3479 | 0.0000 | 0.0000 |
| matmul | 0.0000 | 0.1360 | 0.0000 | 0.0000 |
| mandelbrot | 0.0000 | 0.0025 | 0.0000 | 0.0000 |
| collatz | 0.0000 | 0.0064 | 0.0000 | 0.0000 |
| strings | 0.0000 | 0.0911 | 0.0000 | 0.0000 |
| sort | 0.0000 | 0.1788 | 0.0000 | 0.0000 |
| wordcount | 0.0000 | 0.0302 | 0.0053 | 0.0000 |
| bigint | 0.0000 | 0.0232 | 0.0000 | 0.0000 |
| objects | 0.0000 | 0.0748 | 0.0000 | 0.0000 |
| nbody | 0.0000 | 0.0014 | 0.0000 | 0.0000 |
| spectral_norm | 0.0000 | 0.2141 | 0.0000 | 0.0000 |
| fannkuch | 0.0000 | 0.0813 | 0.0000 | 0.0000 |
| nqueens | 0.0000 | 0.0000 | 0.0000 | 0.0000 |
| binary_trees | 0.0000 | 0.0347 | 0.0000 | 0.0000 |
| levenshtein | 0.0000 | 0.0012 | 0.0000 | 0.0000 |
| knapsack | 0.0000 | 0.2136 | 0.0000 | 0.0000 |
| life | 0.0000 | 0.0018 | 0.0000 | 0.0000 |
| dijkstra | 0.0000 | 0.0291 | 0.0000 | 0.0000 |
| quicksort | 0.0000 | 0.0275 | 0.0000 | 0.0000 |
| kmers | 0.0000 | 3.7763 | 0.0481 | 0.0000 |
| revcomp | 0.0000 | 0.0167 | 0.0000 | 0.0000 |
| tokenize | 0.0000 | 1.3383 | 0.0000 | 0.0000 |
| crc32 | 0.0000 | 0.4841 | 0.0000 | 0.0000 |
| hof | 0.0000 | 0.0083 | 0.0000 | 0.0000 |
