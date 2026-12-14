# Instructions executed (deterministic, under Valgrind in a Linux arm64 VM)

Tomato v1.1.0 (release mode). valgrind-3.22.0 callgrind, Linux 6.8.0-151-generic aarch64, 4 cores. Ubuntu clang version 18.1.3, go1.27.4, rustc 1.100.1, Python 3.12.3. Every program ran 2 times; inputs are the counting inputs from sizes.txt.

These are INSTRUCTIONS EXECUTED by the whole process (startup included), not cycles. Valgrind has no pipeline model, so this says nothing about M1 cycles; it is the same on a busy machine and on an idle one.

| benchmark | input | tomato | go | rust | python |
| --- | --- | ---: | ---: | ---: | ---: |
| fib | 32 | 88.25 M | 109.98 M | 58.82 M | 3621.11 M |
| sieve | 1000000 | 31.93 M | 23.13 M | 25.50 M | 2706.80 M |
| matmul | 150 | 86.40 M | 52.42 M | 55.19 M | 6292.41 M |
| mandelbrot | 250 | 60.52 M | 28.73 M | 25.87 M | 7349.67 M |
| collatz | 50000 | 66.71 M | 36.45 M | 36.02 M | 8694.26 M |
| strings | 150000 | 71.04 M | 98.90 M | 87.82 M | 725.14 M |
| sort | 150000 | 23.52 M | 48.55 M | 26.95 M | 1177.80 M |
| wordcount | 250000 | 151.91 M | 189.33 M | 244.57 M | 1005.29 M |
| bigint | 10000 | 69.44 M | 41.12 M | 87.60 M | 214.71 M |
| objects | 100000 | 33.47 M | 79.24 M | 50.53 M | 2281.65 M |
| nbody | 75000 | 190.42 M | 46.55 M | 29.05 M | 4488.22 M |
| spectral_norm | 220 | 78.80 M | 31.80 M | 22.62 M | 4300.27 M |
| fannkuch | 9 | 207.01 M | 114.73 M | 95.97 M | 22575.79 M |
| nqueens | 10 | 12.94 M | 7.31 M | 7.33 M | 347.51 M |
| binary_trees | 11 | 91.57 M | 51.99 M | 83.98 M | 864.29 M |
| levenshtein | 1100 | 66.17 M | 34.68 M | 31.76 M | 6462.00 M |
| knapsack | 700 | 54.62 M | 34.33 M | 33.83 M | 7100.90 M |
| life | 70 | 54.42 M | 26.19 M | 29.79 M | 2692.74 M |
| dijkstra | 160 | 18.39 M | 8.63 M | 6.62 M | 836.41 M |
| quicksort | 100000 | 38.96 M | 23.75 M | 20.40 M | 2108.48 M |
| kmers | 50000 | 155.89 M | 110.60 M | 57.08 M | 1125.57 M |
| revcomp | 50000 | 17.64 M | 37.97 M | 29.59 M | 349.38 M |
| tokenize | 50000 | 40.87 M | 46.74 M | 40.76 M | 962.76 M |
| crc32 | 200000 | 24.96 M | 16.98 M | 9.86 M | 3072.33 M |
| hof | 200000 | 37.45 M | 92.43 M | 17.87 M | 1672.52 M |

Tomato's instructions divided by each other language's (below 1.0 Tomato executes fewer instructions, above 1.0 more):

| benchmark | tomato ÷ go | tomato ÷ rust | tomato ÷ python |
| --- | ---: | ---: | ---: |
| fib | 0.80 | 1.50 | 0.02 |
| sieve | 1.38 | 1.25 | 0.01 |
| matmul | 1.65 | 1.57 | 0.01 |
| mandelbrot | 2.11 | 2.34 | 0.01 |
| collatz | 1.83 | 1.85 | 0.01 |
| strings | 0.72 | 0.81 | 0.10 |
| sort | 0.48 | 0.87 | 0.02 |
| wordcount | 0.80 | 0.62 | 0.15 |
| bigint | 1.69 | 0.79 | 0.32 |
| objects | 0.42 | 0.66 | 0.01 |
| nbody | 4.09 | 6.55 | 0.04 |
| spectral_norm | 2.48 | 3.48 | 0.02 |
| fannkuch | 1.80 | 2.16 | 0.01 |
| nqueens | 1.77 | 1.77 | 0.04 |
| binary_trees | 1.76 | 1.09 | 0.11 |
| levenshtein | 1.91 | 2.08 | 0.01 |
| knapsack | 1.59 | 1.61 | 0.01 |
| life | 2.08 | 1.83 | 0.02 |
| dijkstra | 2.13 | 2.78 | 0.02 |
| quicksort | 1.64 | 1.91 | 0.02 |
| kmers | 1.41 | 2.73 | 0.14 |
| revcomp | 0.46 | 0.60 | 0.05 |
| tokenize | 0.87 | 1.00 | 0.04 |
| crc32 | 1.47 | 2.53 | 0.01 |
| hof | 0.41 | 2.10 | 0.02 |

Run-to-run difference, (largest - smallest) / smallest over 2 runs, in percent:

| benchmark | tomato | go | rust | python |
| --- | ---: | ---: | ---: | ---: |
| fib | 0.0000 | 0.0015 | 0.0000 | 0.0000 |
| sieve | 0.0000 | 0.2028 | 0.0000 | 0.0000 |
| matmul | 0.0000 | 0.0004 | 0.0000 | 0.0000 |
| mandelbrot | 0.0000 | 0.0096 | 0.0000 | 0.0000 |
| collatz | 0.0000 | 0.0123 | 0.0000 | 0.0000 |
| strings | 0.0000 | 0.1515 | 0.0000 | 0.0000 |
| sort | 0.0000 | 0.1913 | 0.0000 | 0.0000 |
| wordcount | 0.0000 | 0.0232 | 0.0016 | 0.0000 |
| bigint | 0.0000 | 0.3159 | 0.0000 | 0.0000 |
| objects | 0.0000 | 0.0619 | 0.0000 | 0.0000 |
| nbody | 0.0000 | 0.0020 | 0.0000 | 0.0000 |
| spectral_norm | 0.0000 | 0.0087 | 0.0000 | 0.0000 |
| fannkuch | 0.0000 | 0.0006 | 0.0000 | 0.0000 |
| nqueens | 0.0000 | 0.0865 | 0.0000 | 0.0000 |
| binary_trees | 0.0000 | 0.0245 | 0.0000 | 0.0000 |
| levenshtein | 0.0000 | 0.0096 | 0.0000 | 0.0000 |
| knapsack | 0.0000 | 0.0056 | 0.0000 | 0.0000 |
| life | 0.0000 | 0.3126 | 0.0000 | 0.0000 |
| dijkstra | 0.0000 | 0.1726 | 0.0000 | 0.0000 |
| quicksort | 0.0000 | 0.1632 | 0.0000 | 0.0000 |
| kmers | 0.0000 | 0.0286 | 0.0361 | 0.0000 |
| revcomp | 0.0000 | 1.1914 | 0.0000 | 0.0000 |
| tokenize | 0.0000 | 0.1065 | 0.0000 | 0.0000 |
| crc32 | 0.0000 | 0.0234 | 0.0000 | 0.0000 |
| hof | 0.0000 | 0.1056 | 0.0000 | 0.0000 |
