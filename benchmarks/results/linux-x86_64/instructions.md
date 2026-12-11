# Instructions executed (deterministic, under Valgrind in a Linux arm64 VM)

Tomato v1.0.0 (release mode). valgrind-3.26.0 callgrind, Linux 7.0.0-48-generic x86_64, 68 cores. clang version 21.1.8, go1.27.4, rustc 1.100.0, Python 3.14.4. Every program ran 2 times; inputs are the counting inputs from sizes.txt.

These are INSTRUCTIONS EXECUTED by the whole process (startup included), not cycles. Valgrind has no pipeline model, so this says nothing about M1 cycles; it is the same on a busy machine and on an idle one.

| benchmark | input | tomato | go | rust | python |
| --- | --- | ---: | ---: | ---: | ---: |
| fib | 32 | 123.57 M | 103.05 M | 67.28 M | 3378.46 M |
| sieve | 1000000 | 33.19 M | 23.21 M | 24.64 M | 2494.64 M |
| matmul | 150 | 83.99 M | 56.01 M | 55.42 M | 5541.81 M |
| mandelbrot | 250 | 75.60 M | 38.53 M | 29.30 M | 7513.23 M |
| collatz | 50000 | 82.16 M | 53.35 M | 46.14 M | 8545.16 M |
| strings | 150000 | 69.40 M | 119.56 M | 94.28 M | 571.59 M |
| sort | 150000 | 22.70 M | 50.58 M | 35.87 M | 1026.10 M |
| wordcount | 250000 | 168.36 M | 192.57 M | 240.70 M | 934.34 M |
| bigint | 10000 | 71.94 M | 64.18 M | 74.75 M | 369.45 M |
| objects | 100000 | 42.77 M | 86.00 M | 56.47 M | 1959.85 M |
| nbody | 75000 | 224.02 M | 56.37 M | 30.47 M | 4171.88 M |
| spectral_norm | 220 | 91.53 M | 41.66 M | 33.43 M | 3312.35 M |
| fannkuch | 9 | 266.08 M | 124.44 M | 104.64 M | 23491.72 M |
| nqueens | 10 | 15.04 M | 10.64 M | 7.03 M | 304.96 M |
| binary_trees | 11 | 105.87 M | 54.29 M | 107.11 M | 612.07 M |
| levenshtein | 1100 | 72.94 M | 38.42 M | 33.69 M | 5792.11 M |
| knapsack | 700 | 66.84 M | 39.28 M | 31.51 M | 6893.05 M |
| life | 70 | 78.41 M | 29.62 M | 40.56 M | 2833.00 M |
| dijkstra | 160 | 24.54 M | 10.55 M | 7.03 M | 765.56 M |
| quicksort | 100000 | 48.97 M | 25.33 M | 21.80 M | 1769.99 M |
| kmers | 50000 | 156.80 M | 114.04 M | 66.78 M | 1066.94 M |
| revcomp | 50000 | 18.23 M | 54.29 M | 30.84 M | 314.15 M |
| tokenize | 50000 | 38.41 M | 51.22 M | 45.33 M | 907.86 M |
| crc32 | 200000 | 31.48 M | 18.07 M | 9.71 M | 2897.12 M |
| hof | 200000 | 43.65 M | 92.60 M | 21.95 M | 1423.26 M |

Tomato's instructions divided by each other language's (below 1.0 Tomato executes fewer instructions, above 1.0 more):

| benchmark | tomato ÷ go | tomato ÷ rust | tomato ÷ python |
| --- | ---: | ---: | ---: |
| fib | 1.20 | 1.84 | 0.04 |
| sieve | 1.43 | 1.35 | 0.01 |
| matmul | 1.50 | 1.52 | 0.02 |
| mandelbrot | 1.96 | 2.58 | 0.01 |
| collatz | 1.54 | 1.78 | 0.01 |
| strings | 0.58 | 0.74 | 0.12 |
| sort | 0.45 | 0.63 | 0.02 |
| wordcount | 0.87 | 0.70 | 0.18 |
| bigint | 1.12 | 0.96 | 0.19 |
| objects | 0.50 | 0.76 | 0.02 |
| nbody | 3.97 | 7.35 | 0.05 |
| spectral_norm | 2.20 | 2.74 | 0.03 |
| fannkuch | 2.14 | 2.54 | 0.01 |
| nqueens | 1.41 | 2.14 | 0.05 |
| binary_trees | 1.95 | 0.99 | 0.17 |
| levenshtein | 1.90 | 2.17 | 0.01 |
| knapsack | 1.70 | 2.12 | 0.01 |
| life | 2.65 | 1.93 | 0.03 |
| dijkstra | 2.33 | 3.49 | 0.03 |
| quicksort | 1.93 | 2.25 | 0.03 |
| kmers | 1.37 | 2.35 | 0.15 |
| revcomp | 0.34 | 0.59 | 0.06 |
| tokenize | 0.75 | 0.85 | 0.04 |
| crc32 | 1.74 | 3.24 | 0.01 |
| hof | 0.47 | 1.99 | 0.03 |

Run-to-run difference, (largest - smallest) / smallest over 2 runs, in percent:

| benchmark | tomato | go | rust | python |
| --- | ---: | ---: | ---: | ---: |
| fib | 0.0000 | 0.0109 | 0.0000 | 0.0000 |
| sieve | 0.0000 | 0.0886 | 0.0000 | 0.0000 |
| matmul | 0.0000 | 0.0027 | 0.0000 | 0.0000 |
| mandelbrot | 0.0000 | 0.0020 | 0.0000 | 0.0000 |
| collatz | 0.0000 | 0.0177 | 0.0000 | 0.0000 |
| strings | 0.0000 | 4.7830 | 0.0000 | 0.0000 |
| sort | 0.0000 | 0.2122 | 0.0000 | 0.0000 |
| wordcount | 0.0000 | 0.0232 | 0.0031 | 0.0000 |
| bigint | 0.0000 | 0.0561 | 0.0000 | 0.0000 |
| objects | 0.0000 | 9.8053 | 0.0000 | 0.0000 |
| nbody | 0.0000 | 0.0725 | 0.0000 | 0.0000 |
| spectral_norm | 0.0000 | 0.2047 | 0.0000 | 0.0000 |
| fannkuch | 0.0000 | 0.0066 | 0.0000 | 0.0000 |
| nqueens | 0.0000 | 0.0837 | 0.0000 | 0.0000 |
| binary_trees | 0.0000 | 9.8122 | 0.0000 | 0.0000 |
| levenshtein | 0.0000 | 0.0245 | 0.0000 | 0.0000 |
| knapsack | 0.0000 | 0.0051 | 0.0000 | 0.0000 |
| life | 0.0000 | 0.0026 | 0.0000 | 0.0000 |
| dijkstra | 0.0000 | 0.0890 | 0.0000 | 0.0000 |
| quicksort | 0.0000 | 0.0276 | 0.0000 | 0.0000 |
| kmers | 0.0000 | 3.1214 | 0.0115 | 0.0000 |
| revcomp | 0.0000 | 22.1940 | 0.0000 | 0.0000 |
| tokenize | 0.0000 | 0.2226 | 0.0000 | 0.0000 |
| crc32 | 0.0000 | 0.0273 | 0.0000 | 0.0000 |
| hof | 0.0000 | 0.0081 | 0.0000 | 0.0000 |
