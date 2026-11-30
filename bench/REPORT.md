# Benchmarks

Run 2026-11-30T03:58:41.670Z · 0.12.1 (774de34) · Mac17,8 Apple M5 Pro 48GB

Medians of 5 timed runs after 2 warm-ups. Compared only with runs on the same machine; "slower" and "faster" mark
a change of 20% or more against the last release.

| Benchmark | Size | This run | Last release (0.12.0) | Change | Release before | |
|---|---|---|---|---|---|---|
| core.open | S | 35.2 ms | 33 ms (0.12.0) | +2.3 ms (+7%) | — |  |
| core.transactions.all | S | 1.5 ms | 1.4 ms (0.12.0) | +0.04 ms (+3%) | — |  |
| core.transactions.filtered | S | 0.05 ms | 0.05 ms (0.12.0) | +0 ms (+4%) | — |  |
| core.search.text | S | 0.08 ms | 0.08 ms (0.12.0) | +0.01 ms (+9%) | — |  |
| core.search.amount | S | 0.47 ms | 0.46 ms (0.12.0) | +0.01 ms (+2%) | — |  |
| core.dashboard | S | 3.4 ms | 3.4 ms (0.12.0) | +0.03 ms (+1%) | — |  |
| core.recurrings | S | 2.2 ms | 2.1 ms (0.12.0) | +0.07 ms (+3%) | — |  |
| core.habits | S | 3.2 ms | 3.3 ms (0.12.0) | −0.09 ms (−3%) | — |  |
| core.import.csv500 | S | 158 ms | 295 ms (0.12.0) | −137 ms (−46%) | — | faster |
| core.import.review500 | S | 126 ms | 268 ms (0.12.0) | −142 ms (−53%) | — | faster |
| core.change_category | S | 3.1 ms | 2.9 ms (0.12.0) | +0.16 ms (+5%) | — |  |
| core.notifications | S | 2.1 ms | 118 ms (0.12.0) | −116 ms (−98%) | — | faster |
| core.open | M | 382 ms | 376 ms (0.12.0) | +6.7 ms (+2%) | — |  |
| core.transactions.all | M | 19.1 ms | 18.4 ms (0.12.0) | +0.71 ms (+4%) | — |  |
| core.transactions.filtered | M | 0.82 ms | 0.77 ms (0.12.0) | +0.05 ms (+7%) | — |  |
| core.search.text | M | 0.45 ms | 0.51 ms (0.12.0) | −0.05 ms (−10%) | — |  |
| core.search.amount | M | 3.7 ms | 3.9 ms (0.12.0) | −0.24 ms (−6%) | — |  |
| core.dashboard | M | 34 ms | 38.2 ms (0.12.0) | −4.2 ms (−11%) | — |  |
| core.recurrings | M | 28.8 ms | 31.2 ms (0.12.0) | −2.3 ms (−7%) | — |  |
| core.habits | M | 27 ms | 31 ms (0.12.0) | −4 ms (−13%) | — |  |
| core.import.csv500 | M | 544 ms | 2,795 ms (0.12.0) | −2,251 ms (−81%) | — | faster |
| core.import.review500 | M | 480 ms | 2,755 ms (0.12.0) | −2,275 ms (−83%) | — | faster |
| core.change_category | M | 26.9 ms | 26.2 ms (0.12.0) | +0.67 ms (+3%) | — |  |
| core.notifications | M | 12.1 ms | 16,819 ms (0.12.0) | −16,807 ms (−100%) | — | faster |
| screen.start | M | 711 ms | 726 ms (0.12.0) | −14.7 ms (−2%) | — |  |
| screen.first_open.transactions | M | 206 ms | 204 ms (0.12.0) | +2.3 ms (+1%) | — |  |
| screen.first_open.cashflow | M | 121 ms | 123 ms (0.12.0) | −1.7 ms (−1%) | — |  |
| screen.first_open.categories | M | 133 ms | 127 ms (0.12.0) | +6.4 ms (+5%) | — |  |
| screen.first_open.recurrings | M | 463 ms | 466 ms (0.12.0) | −3.9 ms (−1%) | — |  |
| screen.first_open.insights | M | 250 ms | 246 ms (0.12.0) | +4 ms (+2%) | — |  |
| screen.first_open.import | M | 75.3 ms | 73.4 ms (0.12.0) | +1.9 ms (+3%) | — |  |
| screen.recurring_to_transaction | M | 196 ms | 198 ms (0.12.0) | −2.1 ms (−1%) | — |  |
| screen.recurring_to_transaction.pill | M | 200 ms | 193 ms (0.12.0) | +7.1 ms (+4%) | — |  |
| screen.search_type | M | 40.4 ms | 36.8 ms (0.12.0) | +3.6 ms (+10%) | — |  |
| screen.transactions_scroll | M | 33.9 ms | 34.5 ms (0.12.0) | −0.6 ms (−2%) | — |  |
| screen.import_review500 | M | 310 ms | 272 ms (0.12.0) | +37.8 ms (+14%) | — |  |
