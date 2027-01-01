# Signal validation report, 2026-12-30

Model research-2. Frozen boards 2026-09-v1 (2026-09-07 to 2026-09-27).
Every figure below is produced by `node research/run.js`. Nothing here is typed in by hand.

## 1. Price experiment (known demand, uncertain price)

Demand is the 14 visible days of each frozen board. One plan is chosen, then replayed unchanged at each price.
Cells show traffic served and sites online on day 14.

### Set A: Mild drop ($2.00, $1.75)

| Board | Method | At $2.00 | At $1.75 | Average | Worst | HNT scheduled | Average vs equal |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Open field | No grants | 53.13% · 1 | 53.13% · 1 | 53.13% | 53.13% | 0 | −43.74 pts |
| Open field | Equal shares | 97.91% · 8 | 95.82% · 7 | 96.87% | 95.82% | 100 | 0.00 pts |
| Open field | Best plan at $2.00 | 100.00% · 19 | 83.26% · 9 | 91.63% | 83.26% | 94 | −5.24 pts |
| Open field | Best plan at $2.00, leftovers spread | 100.00% · 19 | 85.94% · 10 | 92.97% | 85.94% | 100 | −3.90 pts |
| Open field | Best plan at the lowest price | 99.98% · 18 | 99.93% · 17 | 99.96% | 99.93% | 100 | +3.09 pts |
| Open field | Best plan for the average | 99.98% · 18 | 99.93% · 17 | 99.96% | 99.93% | 100 | +3.09 pts |
| Middle mile | No grants | 25.78% · 0 | 25.78% · 0 | 25.78% | 25.78% | 0 | −48.82 pts |
| Middle mile | Equal shares | 81.77% · 3 | 67.44% · 0 | 74.60% | 67.44% | 100 | 0.00 pts |
| Middle mile | Best plan at $2.00 | 94.12% · 13 | 75.59% · 3 | 84.86% | 75.59% | 100 | +10.25 pts |
| Middle mile | Best plan at $2.00, leftovers spread | 94.12% · 13 | 75.59% · 3 | 84.86% | 75.59% | 100 | +10.25 pts |
| Middle mile | Best plan at the lowest price | 89.58% · 15 | 88.75% · 12 | 89.16% | 88.75% | 100 | +14.56 pts |
| Middle mile | Best plan for the average | 90.67% · 15 | 88.19% · 10 | 89.43% | 88.19% | 100 | +14.83 pts |
| Heavy hitters | No grants | 92.24% · 15 | 92.24% · 15 | 92.24% | 92.24% | 0 | −5.32 pts |
| Heavy hitters | Equal shares | 97.57% · 19 | 97.54% · 19 | 97.56% | 97.54% | 100 | 0.00 pts |
| Heavy hitters | Best plan at $2.00 | 100.00% · 20 | 97.59% · 19 | 98.80% | 97.59% | 13 | +1.24 pts |
| Heavy hitters | Best plan at $2.00, leftovers spread | 100.00% · 20 | 97.59% · 19 | 98.80% | 97.59% | 100 | +1.24 pts |
| Heavy hitters | Best plan at the lowest price | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 14 | +2.44 pts |
| Heavy hitters | Best plan for the average | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 14 | +2.44 pts |
| Underdogs | No grants | 26.22% · 0 | 26.22% · 0 | 26.22% | 26.22% | 0 | −30.49 pts |
| Underdogs | Equal shares | 62.11% · 0 | 51.31% · 0 | 56.71% | 51.31% | 100 | 0.00 pts |
| Underdogs | Best plan at $2.00 | 91.64% · 16 | 64.15% · 1 | 77.89% | 64.15% | 100 | +21.18 pts |
| Underdogs | Best plan at $2.00, leftovers spread | 91.64% · 16 | 64.15% · 1 | 77.89% | 64.15% | 100 | +21.18 pts |
| Underdogs | Best plan at the lowest price | 85.45% · 14 | 85.45% · 14 | 85.45% | 85.45% | 100 | +28.74 pts |
| Underdogs | Best plan for the average | 87.35% · 15 | 84.01% · 10 | 85.68% | 84.01% | 100 | +28.97 pts |
| Close call | No grants | 33.49% · 0 | 33.49% · 0 | 33.49% | 33.49% | 0 | −63.73 pts |
| Close call | Equal shares | 100.00% · 20 | 94.43% · 12 | 97.22% | 94.43% | 100 | 0.00 pts |
| Close call | Best plan at $2.00 | 100.00% · 20 | 91.86% · 8 | 95.93% | 91.86% | 96 | −1.29 pts |
| Close call | Best plan at $2.00, leftovers spread | 100.00% · 20 | 94.43% · 12 | 97.22% | 94.43% | 100 | 0.00 pts |
| Close call | Best plan at the lowest price | 99.17% · 19 | 97.81% · 14 | 98.49% | 97.81% | 100 | +1.27 pts |
| Close call | Best plan for the average | 99.17% · 19 | 97.81% · 14 | 98.49% | 97.81% | 100 | +1.27 pts |
| Photo finish | No grants | 45.83% · 0 | 45.83% · 0 | 45.83% | 45.83% | 0 | −54.17 pts |
| Photo finish | Equal shares | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 100 | 0.00 pts |
| Photo finish | Best plan at $2.00 | 100.00% · 20 | 95.60% · 15 | 97.80% | 95.60% | 64 | −2.20 pts |
| Photo finish | Best plan at $2.00, leftovers spread | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 100 | 0.00 pts |
| Photo finish | Best plan at the lowest price | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 69 | 0.00 pts |
| Photo finish | Best plan for the average | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 69 | 0.00 pts |

### Set B: Larger drop ($2.00, $1.50)

| Board | Method | At $2.00 | At $1.50 | Average | Worst | HNT scheduled | Average vs equal |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Open field | No grants | 53.13% · 1 | 53.13% · 1 | 53.13% | 53.13% | 0 | −42.71 pts |
| Open field | Equal shares | 97.91% · 8 | 93.76% · 6 | 95.84% | 93.76% | 100 | 0.00 pts |
| Open field | Best plan at $2.00 | 100.00% · 19 | 75.25% · 1 | 87.63% | 75.25% | 94 | −8.21 pts |
| Open field | Best plan at $2.00, leftovers spread | 100.00% · 19 | 77.92% · 2 | 88.96% | 77.92% | 100 | −6.88 pts |
| Open field | Best plan at the lowest price | 99.65% · 17 | 99.50% · 14 | 99.57% | 99.50% | 100 | +3.74 pts |
| Open field | Best plan for the average | 99.65% · 17 | 99.50% · 14 | 99.57% | 99.50% | 100 | +3.74 pts |
| Middle mile | No grants | 25.78% · 0 | 25.78% · 0 | 25.78% | 25.78% | 0 | −42.43 pts |
| Middle mile | Equal shares | 81.77% · 3 | 54.66% · 0 | 68.22% | 54.66% | 100 | 0.00 pts |
| Middle mile | Best plan at $2.00 | 94.12% · 13 | 58.45% · 0 | 76.29% | 58.45% | 100 | +8.07 pts |
| Middle mile | Best plan at $2.00, leftovers spread | 94.12% · 13 | 58.45% · 0 | 76.29% | 58.45% | 100 | +8.07 pts |
| Middle mile | Best plan at the lowest price | 82.60% · 13 | 81.69% · 10 | 82.15% | 81.69% | 100 | +13.93 pts |
| Middle mile | Best plan for the average | 85.08% · 14 | 80.61% · 9 | 82.85% | 80.61% | 100 | +14.63 pts |
| Heavy hitters | No grants | 92.24% · 15 | 92.24% · 15 | 92.24% | 92.24% | 0 | −5.31 pts |
| Heavy hitters | Equal shares | 97.57% · 19 | 97.53% · 19 | 97.55% | 97.53% | 100 | 0.00 pts |
| Heavy hitters | Best plan at $2.00 | 100.00% · 20 | 96.90% · 18 | 98.45% | 96.90% | 13 | +0.90 pts |
| Heavy hitters | Best plan at $2.00, leftovers spread | 100.00% · 20 | 97.56% · 19 | 98.78% | 97.56% | 100 | +1.22 pts |
| Heavy hitters | Best plan at the lowest price | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 16 | +2.45 pts |
| Heavy hitters | Best plan for the average | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 16 | +2.45 pts |
| Underdogs | No grants | 26.22% · 0 | 26.22% · 0 | 26.22% | 26.22% | 0 | −27.59 pts |
| Underdogs | Equal shares | 62.11% · 0 | 45.51% · 0 | 53.81% | 45.51% | 100 | 0.00 pts |
| Underdogs | Best plan at $2.00 | 91.64% · 16 | 50.98% · 0 | 71.31% | 50.98% | 100 | +17.49 pts |
| Underdogs | Best plan at $2.00, leftovers spread | 91.64% · 16 | 50.98% · 0 | 71.31% | 50.98% | 100 | +17.49 pts |
| Underdogs | Best plan at the lowest price | 79.87% · 12 | 79.71% · 12 | 79.79% | 79.71% | 100 | +25.98 pts |
| Underdogs | Best plan for the average | 82.94% · 13 | 77.28% · 9 | 80.11% | 77.28% | 100 | +26.30 pts |
| Close call | No grants | 33.49% · 0 | 33.49% · 0 | 33.49% | 33.49% | 0 | −56.35 pts |
| Close call | Equal shares | 100.00% · 20 | 79.68% · 1 | 89.84% | 79.68% | 100 | 0.00 pts |
| Close call | Best plan at $2.00 | 100.00% · 20 | 76.67% · 0 | 88.33% | 76.67% | 96 | −1.50 pts |
| Close call | Best plan at $2.00, leftovers spread | 100.00% · 20 | 79.68% · 1 | 89.84% | 79.68% | 100 | 0.00 pts |
| Close call | Best plan at the lowest price | 92.17% · 16 | 91.39% · 14 | 91.78% | 91.39% | 100 | +1.94 pts |
| Close call | Best plan for the average | 97.61% · 18 | 88.39% · 8 | 93.00% | 88.39% | 100 | +3.16 pts |
| Photo finish | No grants | 45.83% · 0 | 45.83% · 0 | 45.83% | 45.83% | 0 | −54.17 pts |
| Photo finish | Equal shares | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 100 | 0.00 pts |
| Photo finish | Best plan at $2.00 | 100.00% · 20 | 80.49% · 0 | 90.24% | 80.49% | 64 | −9.76 pts |
| Photo finish | Best plan at $2.00, leftovers spread | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 100 | 0.00 pts |
| Photo finish | Best plan at the lowest price | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 84 | 0.00 pts |
| Photo finish | Best plan for the average | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 84 | 0.00 pts |

### Set C: Three steps down ($2.00, $1.75, $1.50)

| Board | Method | At $2.00 | At $1.75 | At $1.50 | Average | Worst | HNT scheduled | Average vs equal |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Open field | No grants | 53.13% · 1 | 53.13% · 1 | 53.13% · 1 | 53.13% | 53.13% | 0 | −42.70 pts |
| Open field | Equal shares | 97.91% · 8 | 95.82% · 7 | 93.76% · 6 | 95.83% | 93.76% | 100 | 0.00 pts |
| Open field | Best plan at $2.00 | 100.00% · 19 | 83.26% · 9 | 75.25% · 1 | 86.17% | 75.25% | 94 | −9.66 pts |
| Open field | Best plan at $2.00, leftovers spread | 100.00% · 19 | 85.94% · 10 | 77.92% · 2 | 87.95% | 77.92% | 100 | −7.88 pts |
| Open field | Best plan at the lowest price | 99.65% · 17 | 99.65% · 17 | 99.50% · 14 | 99.60% | 99.50% | 100 | +3.77 pts |
| Open field | Best plan for the average | 99.65% · 17 | 99.65% · 17 | 99.50% · 14 | 99.60% | 99.50% | 100 | +3.77 pts |
| Middle mile | No grants | 25.78% · 0 | 25.78% · 0 | 25.78% · 0 | 25.78% | 25.78% | 0 | −42.17 pts |
| Middle mile | Equal shares | 81.77% · 3 | 67.44% · 0 | 54.66% · 0 | 67.96% | 54.66% | 100 | 0.00 pts |
| Middle mile | Best plan at $2.00 | 94.12% · 13 | 75.59% · 3 | 58.45% · 0 | 76.06% | 58.45% | 100 | +8.10 pts |
| Middle mile | Best plan at $2.00, leftovers spread | 94.12% · 13 | 75.59% · 3 | 58.45% · 0 | 76.06% | 58.45% | 100 | +8.10 pts |
| Middle mile | Best plan at the lowest price | 82.60% · 13 | 82.55% · 13 | 81.69% · 10 | 82.28% | 81.69% | 100 | +14.32 pts |
| Middle mile | Best plan for the average | 87.50% · 15 | 85.50% · 10 | 77.24% · 6 | 83.41% | 77.24% | 100 | +15.45 pts |
| Heavy hitters | No grants | 92.24% · 15 | 92.24% · 15 | 92.24% · 15 | 92.24% | 92.24% | 0 | −5.31 pts |
| Heavy hitters | Equal shares | 97.57% · 19 | 97.54% · 19 | 97.53% · 19 | 97.55% | 97.53% | 100 | 0.00 pts |
| Heavy hitters | Best plan at $2.00 | 100.00% · 20 | 97.59% · 19 | 96.90% · 18 | 98.17% | 96.90% | 13 | +0.62 pts |
| Heavy hitters | Best plan at $2.00, leftovers spread | 100.00% · 20 | 97.59% · 19 | 97.56% · 19 | 98.38% | 97.56% | 100 | +0.84 pts |
| Heavy hitters | Best plan at the lowest price | 100.00% · 20 | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 16 | +2.45 pts |
| Heavy hitters | Best plan for the average | 100.00% · 20 | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 16 | +2.45 pts |
| Underdogs | No grants | 26.22% · 0 | 26.22% · 0 | 26.22% · 0 | 26.22% | 26.22% | 0 | −26.76 pts |
| Underdogs | Equal shares | 62.11% · 0 | 51.31% · 0 | 45.51% · 0 | 52.98% | 45.51% | 100 | 0.00 pts |
| Underdogs | Best plan at $2.00 | 91.64% · 16 | 64.15% · 1 | 50.98% · 0 | 68.92% | 50.98% | 100 | +15.94 pts |
| Underdogs | Best plan at $2.00, leftovers spread | 91.64% · 16 | 64.15% · 1 | 50.98% · 0 | 68.92% | 50.98% | 100 | +15.94 pts |
| Underdogs | Best plan at the lowest price | 79.87% · 12 | 79.87% · 12 | 79.71% · 12 | 79.82% | 79.71% | 100 | +26.84 pts |
| Underdogs | Best plan for the average | 81.41% · 13 | 81.41% · 13 | 78.14% · 9 | 80.32% | 78.14% | 100 | +27.34 pts |
| Close call | No grants | 33.49% · 0 | 33.49% · 0 | 33.49% · 0 | 33.49% | 33.49% | 0 | −57.88 pts |
| Close call | Equal shares | 100.00% · 20 | 94.43% · 12 | 79.68% · 1 | 91.37% | 79.68% | 100 | 0.00 pts |
| Close call | Best plan at $2.00 | 100.00% · 20 | 91.86% · 8 | 76.67% · 0 | 89.51% | 76.67% | 96 | −1.86 pts |
| Close call | Best plan at $2.00, leftovers spread | 100.00% · 20 | 94.43% · 12 | 79.68% · 1 | 91.37% | 79.68% | 100 | 0.00 pts |
| Close call | Best plan at the lowest price | 92.17% · 16 | 92.10% · 16 | 91.39% · 14 | 91.89% | 91.39% | 100 | +0.52 pts |
| Close call | Best plan for the average | 97.61% · 18 | 95.98% · 13 | 87.04% · 5 | 93.54% | 87.04% | 100 | +2.17 pts |
| Photo finish | No grants | 45.83% · 0 | 45.83% · 0 | 45.83% · 0 | 45.83% | 45.83% | 0 | −54.17 pts |
| Photo finish | Equal shares | 100.00% · 20 | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 100 | 0.00 pts |
| Photo finish | Best plan at $2.00 | 100.00% · 20 | 95.60% · 15 | 80.49% · 0 | 92.03% | 80.49% | 64 | −7.97 pts |
| Photo finish | Best plan at $2.00, leftovers spread | 100.00% · 20 | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 100 | 0.00 pts |
| Photo finish | Best plan at the lowest price | 100.00% · 20 | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 84 | 0.00 pts |
| Photo finish | Best plan for the average | 100.00% · 20 | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 84 | 0.00 pts |

### Set D: Up or down ($2.50, $2.00, $1.50)

| Board | Method | At $2.50 | At $2.00 | At $1.50 | Average | Worst | HNT scheduled | Average vs equal |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Open field | No grants | 53.13% · 1 | 53.13% · 1 | 53.13% · 1 | 53.13% | 53.13% | 0 | −44.09 pts |
| Open field | Equal shares | 100.00% · 20 | 97.91% · 8 | 93.76% · 6 | 97.22% | 93.76% | 100 | 0.00 pts |
| Open field | Best plan at $2.00 | 100.00% · 19 | 100.00% · 19 | 75.25% · 1 | 91.75% | 75.25% | 94 | −5.47 pts |
| Open field | Best plan at $2.00, leftovers spread | 100.00% · 19 | 100.00% · 19 | 77.92% · 2 | 92.64% | 77.92% | 100 | −4.58 pts |
| Open field | Best plan at the lowest price | 99.65% · 17 | 99.65% · 17 | 99.50% · 14 | 99.60% | 99.50% | 100 | +2.37 pts |
| Open field | Best plan for the average | 99.65% · 17 | 99.65% · 17 | 99.50% · 14 | 99.60% | 99.50% | 100 | +2.37 pts |
| Middle mile | No grants | 25.78% · 0 | 25.78% · 0 | 25.78% · 0 | 25.78% | 25.78% | 0 | −53.03 pts |
| Middle mile | Equal shares | 100.00% · 20 | 81.77% · 3 | 54.66% · 0 | 78.81% | 54.66% | 100 | 0.00 pts |
| Middle mile | Best plan at $2.00 | 94.92% · 17 | 94.12% · 13 | 58.45% · 0 | 82.50% | 58.45% | 100 | +3.69 pts |
| Middle mile | Best plan at $2.00, leftovers spread | 94.92% · 17 | 94.12% · 13 | 58.45% · 0 | 82.50% | 58.45% | 100 | +3.69 pts |
| Middle mile | Best plan at the lowest price | 82.94% · 14 | 82.60% · 13 | 81.69% · 10 | 82.41% | 81.69% | 100 | +3.60 pts |
| Middle mile | Best plan for the average | 90.18% · 15 | 89.23% · 14 | 74.95% · 6 | 84.79% | 74.95% | 100 | +5.98 pts |
| Heavy hitters | No grants | 92.24% · 15 | 92.24% · 15 | 92.24% · 15 | 92.24% | 92.24% | 0 | −6.13 pts |
| Heavy hitters | Equal shares | 100.00% · 20 | 97.57% · 19 | 97.53% · 19 | 98.37% | 97.53% | 100 | 0.00 pts |
| Heavy hitters | Best plan at $2.00 | 100.00% · 20 | 100.00% · 20 | 96.90% · 18 | 98.97% | 96.90% | 13 | +0.60 pts |
| Heavy hitters | Best plan at $2.00, leftovers spread | 100.00% · 20 | 100.00% · 20 | 97.56% · 19 | 99.19% | 97.56% | 100 | +0.82 pts |
| Heavy hitters | Best plan at the lowest price | 100.00% · 20 | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 16 | +1.63 pts |
| Heavy hitters | Best plan for the average | 100.00% · 20 | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 16 | +1.63 pts |
| Underdogs | No grants | 26.22% · 0 | 26.22% · 0 | 26.22% · 0 | 26.22% | 26.22% | 0 | −42.99 pts |
| Underdogs | Equal shares | 100.00% · 20 | 62.11% · 0 | 45.51% · 0 | 69.21% | 45.51% | 100 | 0.00 pts |
| Underdogs | Best plan at $2.00 | 91.80% · 16 | 91.64% · 16 | 50.98% · 0 | 78.14% | 50.98% | 100 | +8.93 pts |
| Underdogs | Best plan at $2.00, leftovers spread | 91.80% · 16 | 91.64% · 16 | 50.98% · 0 | 78.14% | 50.98% | 100 | +8.93 pts |
| Underdogs | Best plan at the lowest price | 80.60% · 12 | 79.87% · 12 | 79.71% · 12 | 80.06% | 79.71% | 100 | +10.85 pts |
| Underdogs | Best plan for the average | 87.38% · 15 | 85.76% · 13 | 71.71% · 6 | 81.62% | 71.71% | 100 | +12.41 pts |
| Close call | No grants | 33.49% · 0 | 33.49% · 0 | 33.49% · 0 | 33.49% | 33.49% | 0 | −59.73 pts |
| Close call | Equal shares | 100.00% · 20 | 100.00% · 20 | 79.68% · 1 | 93.23% | 79.68% | 100 | 0.00 pts |
| Close call | Best plan at $2.00 | 100.00% · 20 | 100.00% · 20 | 76.67% · 0 | 92.22% | 76.67% | 96 | −1.00 pts |
| Close call | Best plan at $2.00, leftovers spread | 100.00% · 20 | 100.00% · 20 | 79.68% · 1 | 93.23% | 79.68% | 100 | 0.00 pts |
| Close call | Best plan at the lowest price | 92.29% · 16 | 92.17% · 16 | 91.39% · 14 | 91.95% | 91.39% | 100 | −1.28 pts |
| Close call | Best plan for the average | 99.28% · 19 | 97.75% · 17 | 87.65% · 7 | 94.90% | 87.65% | 100 | +1.67 pts |
| Photo finish | No grants | 45.83% · 0 | 45.83% · 0 | 45.83% · 0 | 45.83% | 45.83% | 0 | −54.17 pts |
| Photo finish | Equal shares | 100.00% · 20 | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 100 | 0.00 pts |
| Photo finish | Best plan at $2.00 | 100.00% · 20 | 100.00% · 20 | 80.49% · 0 | 93.50% | 80.49% | 64 | −6.50 pts |
| Photo finish | Best plan at $2.00, leftovers spread | 100.00% · 20 | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 100 | 0.00 pts |
| Photo finish | Best plan at the lowest price | 100.00% · 20 | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 84 | 0.00 pts |
| Photo finish | Best plan for the average | 100.00% · 20 | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 84 | 0.00 pts |

### Set E: Halving ($2.00, $1.00)

| Board | Method | At $2.00 | At $1.00 | Average | Worst | HNT scheduled | Average vs equal |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Open field | No grants | 53.13% · 1 | 53.13% · 1 | 53.13% | 53.13% | 0 | −32.15 pts |
| Open field | Equal shares | 97.91% · 8 | 72.66% · 3 | 85.29% | 72.66% | 100 | 0.00 pts |
| Open field | Best plan at $2.00 | 100.00% · 19 | 65.53% · 1 | 82.76% | 65.53% | 94 | −2.52 pts |
| Open field | Best plan at $2.00, leftovers spread | 100.00% · 19 | 69.03% · 2 | 84.52% | 69.03% | 100 | −0.77 pts |
| Open field | Best plan at the lowest price | 97.62% · 13 | 97.39% · 11 | 97.50% | 97.39% | 100 | +12.22 pts |
| Open field | Best plan for the average | 98.25% · 14 | 96.98% · 9 | 97.62% | 96.98% | 100 | +12.33 pts |
| Middle mile | No grants | 25.78% · 0 | 25.78% · 0 | 25.78% | 25.78% | 0 | −36.05 pts |
| Middle mile | Equal shares | 81.77% · 3 | 41.90% · 0 | 61.84% | 41.90% | 100 | 0.00 pts |
| Middle mile | Best plan at $2.00 | 94.12% · 13 | 42.29% · 0 | 68.21% | 42.29% | 100 | +6.37 pts |
| Middle mile | Best plan at $2.00, leftovers spread | 94.12% · 13 | 42.29% · 0 | 68.21% | 42.29% | 100 | +6.37 pts |
| Middle mile | Best plan at the lowest price | 67.86% · 9 | 66.57% · 7 | 67.21% | 66.57% | 100 | +5.37 pts |
| Middle mile | Best plan for the average | 85.59% · 11 | 55.00% · 3 | 70.29% | 55.00% | 100 | +8.46 pts |
| Heavy hitters | No grants | 92.24% · 15 | 92.24% · 15 | 92.24% | 92.24% | 0 | −5.28 pts |
| Heavy hitters | Equal shares | 97.57% · 19 | 97.47% · 19 | 97.52% | 97.47% | 100 | 0.00 pts |
| Heavy hitters | Best plan at $2.00 | 100.00% · 20 | 95.28% · 17 | 97.64% | 95.28% | 13 | +0.12 pts |
| Heavy hitters | Best plan at $2.00, leftovers spread | 100.00% · 20 | 97.50% · 19 | 98.75% | 97.50% | 100 | +1.23 pts |
| Heavy hitters | Best plan at the lowest price | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 22 | +2.48 pts |
| Heavy hitters | Best plan for the average | 100.00% · 20 | 100.00% · 20 | 100.00% | 100.00% | 22 | +2.48 pts |
| Underdogs | No grants | 26.22% · 0 | 26.22% · 0 | 26.22% | 26.22% | 0 | −22.22 pts |
| Underdogs | Equal shares | 62.11% · 0 | 34.76% · 0 | 48.44% | 34.76% | 100 | 0.00 pts |
| Underdogs | Best plan at $2.00 | 91.64% · 16 | 37.28% · 0 | 64.46% | 37.28% | 100 | +16.02 pts |
| Underdogs | Best plan at $2.00, leftovers spread | 91.64% · 16 | 37.28% · 0 | 64.46% | 37.28% | 100 | +16.02 pts |
| Underdogs | Best plan at the lowest price | 65.79% · 8 | 65.17% · 8 | 65.48% | 65.17% | 100 | +17.04 pts |
| Underdogs | Best plan for the average | 81.05% · 13 | 54.05% · 3 | 67.55% | 54.05% | 100 | +19.11 pts |
| Close call | No grants | 33.49% · 0 | 33.49% · 0 | 33.49% | 33.49% | 0 | −46.18 pts |
| Close call | Equal shares | 100.00% · 20 | 59.34% · 0 | 79.67% | 59.34% | 100 | 0.00 pts |
| Close call | Best plan at $2.00 | 100.00% · 20 | 58.50% · 0 | 79.25% | 58.50% | 96 | −0.42 pts |
| Close call | Best plan at $2.00, leftovers spread | 100.00% · 20 | 59.34% · 0 | 79.67% | 59.34% | 100 | 0.00 pts |
| Close call | Best plan at the lowest price | 78.06% · 11 | 75.96% · 9 | 77.01% | 75.96% | 100 | −2.66 pts |
| Close call | Best plan for the average | 96.16% · 18 | 66.04% · 1 | 81.10% | 66.04% | 100 | +1.43 pts |
| Photo finish | No grants | 45.83% · 0 | 45.83% · 0 | 45.83% | 45.83% | 0 | −47.29 pts |
| Photo finish | Equal shares | 100.00% · 20 | 86.25% · 9 | 93.12% | 86.25% | 100 | 0.00 pts |
| Photo finish | Best plan at $2.00 | 100.00% · 20 | 66.59% · 0 | 83.29% | 66.59% | 64 | −9.83 pts |
| Photo finish | Best plan at $2.00, leftovers spread | 100.00% · 20 | 86.25% · 9 | 93.12% | 86.25% | 100 | 0.00 pts |
| Photo finish | Best plan at the lowest price | 99.77% · 18 | 98.20% · 15 | 98.98% | 98.20% | 100 | +5.86 pts |
| Photo finish | Best plan for the average | 99.77% · 18 | 98.20% · 15 | 98.98% | 98.20% | 100 | +5.86 pts |

### How often each method beats equal shares

| Set | Method | Average: ahead / level / behind | Worst price: ahead / level / behind | Average gap (pts) | Range (pts) |
| --- | --- | --- | --- | --- | --- |
| A | Best plan at $2.00 | 3 / 0 / 3 | 3 / 0 / 3 | +3.99 | −5.24 to +21.18 |
| A | Best plan at $2.00, leftovers spread | 3 / 2 / 1 | 3 / 2 / 1 | +4.80 | −3.90 to +21.18 |
| A | Best plan at the lowest price | 5 / 1 / 0 | 5 / 1 / 0 | +8.35 | 0.00 to +28.74 |
| A | Best plan for the average | 5 / 1 / 0 | 5 / 1 / 0 | +8.43 | 0.00 to +28.97 |
| B | Best plan at $2.00 | 3 / 0 / 3 | 2 / 0 / 4 | +1.17 | −9.76 to +17.49 |
| B | Best plan at $2.00, leftovers spread | 3 / 2 / 1 | 3 / 2 / 1 | +3.32 | −6.88 to +17.49 |
| B | Best plan at the lowest price | 5 / 1 / 0 | 5 / 1 / 0 | +8.01 | 0.00 to +25.98 |
| B | Best plan for the average | 5 / 1 / 0 | 5 / 1 / 0 | +8.38 | 0.00 to +26.30 |
| C | Best plan at $2.00 | 3 / 0 / 3 | 2 / 0 / 4 | +0.86 | −9.66 to +15.94 |
| C | Best plan at $2.00, leftovers spread | 3 / 2 / 1 | 3 / 2 / 1 | +2.83 | −7.88 to +15.94 |
| C | Best plan at the lowest price | 5 / 1 / 0 | 5 / 1 / 0 | +7.98 | 0.00 to +26.84 |
| C | Best plan for the average | 5 / 1 / 0 | 5 / 1 / 0 | +8.53 | 0.00 to +27.34 |
| D | Best plan at $2.00 | 3 / 0 / 3 | 2 / 0 / 4 | +0.04 | −6.50 to +8.93 |
| D | Best plan at $2.00, leftovers spread | 3 / 2 / 1 | 3 / 2 / 1 | +1.48 | −4.58 to +8.93 |
| D | Best plan at the lowest price | 4 / 1 / 1 | 5 / 1 / 0 | +2.86 | −1.28 to +10.85 |
| D | Best plan for the average | 5 / 1 / 0 | 5 / 1 / 0 | +4.01 | 0.00 to +12.41 |
| E | Best plan at $2.00 | 3 / 0 / 3 | 2 / 0 / 4 | +1.62 | −9.83 to +16.02 |
| E | Best plan at $2.00, leftovers spread | 3 / 2 / 1 | 3 / 2 / 1 | +3.81 | −0.77 to +16.02 |
| E | Best plan at the lowest price | 5 / 0 / 1 | 6 / 0 / 0 | +6.72 | −2.66 to +17.04 |
| E | Best plan for the average | 6 / 0 / 0 | 6 / 0 / 0 | +8.28 | +1.43 to +19.11 |
| all | Best plan at $2.00 | 15 / 0 / 15 | 11 / 0 / 19 | +1.54 | −9.83 to +21.18 |
| all | Best plan at $2.00, leftovers spread | 15 / 10 / 5 | 15 / 10 / 5 | +3.25 | −7.88 to +21.18 |
| all | Best plan at the lowest price | 24 / 4 / 2 | 26 / 4 / 0 | +6.78 | −2.66 to +28.74 |
| all | Best plan for the average | 26 / 4 / 0 | 26 / 4 / 0 | +7.53 | 0.00 to +28.97 |

### Underdogs: the $2.00 plan replayed at $1.75

| Site | HNT | Installment at $2.00 | At $1.75 | Fees per day | Tightest morning at $2.00 | Closes on day | Short by | Traffic lost (GB) | HNT needed at $1.75 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Ash | 6 | $0.857 | $0.750 | $0.069 | $0.444 spare | 12 | $0.188 | 1.58 | 7 |
| Swift | 6 | $0.857 | $0.750 | $0.068 | $0.379 spare | 12 | $0.377 | 3.34 | 7 |
| Copper | 6 | $0.857 | $0.750 | $0.050 | $0.142 spare | 11 | $0.029 | 2.23 | 7 |
| Vale | 6 | $0.857 | $0.750 | $0.052 | $0.221 spare | 12 | $0.354 | 0.75 | 7 |
| Everest | 6 | $0.857 | $0.750 | $0.058 | $0.299 spare | 11 | $0.222 | 5.35 | 7 |
| Oak | 6 | $0.857 | $0.750 | $0.079 | $0.520 spare | 12 | $0.401 | 5.03 | 7 |
| Elm | 6 | $0.857 | $0.750 | $0.046 | $0.101 spare | 11 | $0.008 | 1.53 | 7 |
| Sable | 6 | $0.857 | $0.750 | $0.047 | $0.025 spare | 11 | $0.164 | 3.17 | 7 |
| Star | 6 | $0.857 | $0.750 | $0.051 | $0.063 spare | 11 | $0.031 | 2.50 | 7 |
| Osprey | 6 | $0.857 | $0.750 | $0.060 | $0.309 spare | 12 | $0.284 | 1.18 | 7 |
| Violet | 6 | $0.857 | $0.750 | $0.065 | $0.401 spare | 12 | $0.229 | 1.34 | 7 |
| Sun | 6 | $0.857 | $0.750 | $0.052 | $0.120 spare | 11 | $0.430 | 6.63 | 7 |
| Rain | 6 | $0.857 | $0.750 | $0.069 | $0.280 spare | 12 | $0.292 | 2.61 | 7 |
| Haven | 6 | $0.857 | $0.750 | $0.059 | $0.260 spare | 12 | $0.443 | 2.65 | 7 |
| Cloud | 6 | $0.857 | $0.750 | $0.063 | $0.363 spare | 12 | $0.196 | 0.80 | 7 |

## 2. Teaching diagnostic (exploratory)

Plan with September 7–13 repeated twice. Score on September 14–27. The cohort was chosen in hindsight, so treat this as an illustration.
Cells show traffic served · sites online · HNT scheduled.

### At $2.00

| Board | No grants | Equal shares | By trailing traffic | By trailing traffic, 15 HNT cap | Five grants of 20, best predicted | Flexible, forecast | Flexible, forecast, leftovers spread | Hindsight bound (not a policy) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Open field | 68.09% · 2 · 0 | 97.98% · 8 · 100 | 92.41% · 7 · 100 | 94.04% · 7 · 100 | 88.38% · 6 · 100 | 95.17% · 14 · 96 | 99.27% · 15 · 100 | 100.00% · 19 · 96 |
| Middle mile | 27.18% · 0 · 0 | 92.08% · 3 · 100 | 70.97% · 8 · 100 | 70.97% · 8 · 100 | 45.17% · 5 · 100 | 80.41% · 13 · 100 | 80.41% · 13 · 100 | 97.63% · 14 · 100 |
| Heavy hitters | 88.81% · 11 · 0 | 100.00% · 20 · 100 | 96.97% · 19 · 100 | 96.97% · 19 · 100 | 93.45% · 16 · 100 | 93.21% · 15 · 12 | 100.00% · 20 · 100 | 100.00% · 20 · 12 |
| Underdogs | 26.81% · 0 · 0 | 70.55% · 0 · 100 | 73.85% · 10 · 100 | 73.85% · 10 · 100 | 45.11% · 5 · 100 | 85.79% · 15 · 100 | 85.79% · 15 · 100 | 93.74% · 16 · 100 |
| Close call | 27.13% · 0 · 0 | 98.88% · 18 · 100 | 92.50% · 15 · 100 | 92.50% · 15 · 100 | 43.26% · 5 · 100 | 94.25% · 14 · 93 | 98.88% · 18 · 100 | 100.00% · 20 · 98 |
| Photo finish | 32.79% · 0 · 0 | 96.82% · 18 · 100 | 100.00% · 20 · 100 | 100.00% · 20 · 100 | 50.72% · 5 · 100 | 89.59% · 12 · 58 | 96.82% · 18 · 100 | 100.00% · 20 · 71 |

### At $1.50

| Board | No grants | Equal shares | By trailing traffic | By trailing traffic, 15 HNT cap | Five grants of 20, best predicted | Flexible, forecast | Flexible, forecast, leftovers spread | Hindsight bound (not a policy) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Open field | 68.09% · 2 · 0 | 93.42% · 6 · 100 | 90.55% · 6 · 100 | 92.55% · 7 · 100 | 88.38% · 6 · 100 | 94.66% · 11 · 100 | 94.66% · 11 · 100 | 99.74% · 16 · 100 |
| Middle mile | 27.18% · 0 · 0 | 63.60% · 0 · 100 | 61.10% · 3 · 100 | 61.10% · 3 · 100 | 45.17% · 5 · 100 | 66.84% · 5 · 100 | 66.84% · 5 · 100 | 89.80% · 8 · 100 |
| Heavy hitters | 88.81% · 11 · 0 | 100.00% · 20 · 100 | 96.97% · 19 · 100 | 96.97% · 19 · 100 | 93.45% · 16 · 100 | 93.21% · 15 · 16 | 100.00% · 20 · 100 | 100.00% · 20 · 16 |
| Underdogs | 26.81% · 0 · 0 | 50.75% · 0 · 100 | 56.14% · 2 · 100 | 56.14% · 2 · 100 | 45.11% · 5 · 100 | 71.70% · 10 · 100 | 71.70% · 10 · 100 | 81.98% · 11 · 100 |
| Close call | 27.13% · 0 · 0 | 74.37% · 2 · 100 | 72.37% · 5 · 100 | 72.37% · 5 · 100 | 43.26% · 5 · 100 | 76.06% · 6 · 100 | 76.06% · 6 · 100 | 91.21% · 13 · 100 |
| Photo finish | 32.79% · 0 · 0 | 96.80% · 18 · 100 | 99.06% · 19 · 100 | 99.06% · 19 · 100 | 50.72% · 5 · 100 | 87.84% · 11 · 73 | 96.80% · 18 · 100 | 100.00% · 20 · 91 |

### At $1.75

| Board | No grants | Equal shares | By trailing traffic | By trailing traffic, 15 HNT cap | Five grants of 20, best predicted | Flexible, forecast | Flexible, forecast, leftovers spread | Hindsight bound (not a policy) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Open field | 68.09% · 2 · 0 | 95.78% · 6 · 100 | 92.07% · 6 · 100 | 93.53% · 7 · 100 | 88.38% · 6 · 100 | 95.16% · 12 · 100 | 95.16% · 12 · 100 | 99.97% · 17 · 100 |
| Middle mile | 27.18% · 0 · 0 | 77.22% · 1 · 100 | 67.56% · 7 · 100 | 67.56% · 7 · 100 | 45.17% · 5 · 100 | 76.03% · 7 · 100 | 76.03% · 7 · 100 | 94.47% · 10 · 100 |
| Heavy hitters | 88.81% · 11 · 0 | 100.00% · 20 · 100 | 96.97% · 19 · 100 | 96.97% · 19 · 100 | 93.45% · 16 · 100 | 93.04% · 14 · 13 | 100.00% · 20 · 100 | 100.00% · 20 · 15 |
| Underdogs | 26.81% · 0 · 0 | 60.45% · 0 · 100 | 62.36% · 6 · 100 | 62.36% · 6 · 100 | 45.11% · 5 · 100 | 78.69% · 14 · 100 | 78.69% · 14 · 100 | 87.46% · 12 · 100 |
| Close call | 27.13% · 0 · 0 | 91.03% · 11 · 100 | 85.97% · 10 · 100 | 85.97% · 10 · 100 | 43.26% · 5 · 100 | 90.47% · 11 · 100 | 90.47% · 11 · 100 | 97.30% · 17 · 100 |
| Photo finish | 32.79% · 0 · 0 | 96.80% · 18 · 100 | 99.67% · 19 · 100 | 99.67% · 19 · 100 | 50.72% · 5 · 100 | 85.56% · 10 · 63 | 96.80% · 18 · 100 | 100.00% · 20 · 82 |

### At $2.50

| Board | No grants | Equal shares | By trailing traffic | By trailing traffic, 15 HNT cap | Five grants of 20, best predicted | Flexible, forecast | Flexible, forecast, leftovers spread | Hindsight bound (not a policy) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Open field | 68.09% · 2 · 0 | 100.00% · 20 · 100 | 93.79% · 7 · 100 | 96.56% · 8 · 100 | 88.38% · 6 · 100 | 95.19% · 15 · 77 | 100.00% · 20 · 100 | 100.00% · 19 · 76 |
| Middle mile | 27.18% · 0 · 0 | 100.00% · 20 · 100 | 75.97% · 14 · 100 | 75.97% · 14 · 100 | 45.17% · 5 · 100 | 96.39% · 16 · 95 | 100.00% · 20 · 100 | 100.00% · 20 · 97 |
| Heavy hitters | 88.81% · 11 · 0 | 100.00% · 20 · 100 | 96.97% · 19 · 100 | 96.97% · 19 · 100 | 93.45% · 16 · 100 | 93.21% · 15 · 10 | 100.00% · 20 · 100 | 100.00% · 20 · 12 |
| Underdogs | 26.81% · 0 · 0 | 100.00% · 20 · 100 | 77.91% · 11 · 100 | 77.91% · 11 · 100 | 45.11% · 5 · 100 | 100.00% · 20 · 100 | 100.00% · 20 · 100 | 100.00% · 20 · 100 |
| Close call | 27.13% · 0 · 0 | 100.00% · 20 · 100 | 99.51% · 19 · 100 | 99.51% · 19 · 100 | 43.26% · 5 · 100 | 94.16% · 15 · 76 | 100.00% · 20 · 100 | 100.00% · 20 · 80 |
| Photo finish | 32.79% · 0 · 0 | 100.00% · 20 · 100 | 100.00% · 20 · 100 | 100.00% · 20 · 100 | 50.72% · 5 · 100 | 90.15% · 13 · 49 | 100.00% · 20 · 100 | 100.00% · 20 · 60 |

## 3. Walk-forward benchmark

**SIMULATED.** These runs use invented fixture panels. They show that the harness works. They are not evidence about Helium.
Protocol 1.0: history runs to the day before the decision.

### Fixture seed 1 (2031-01-06 to 2031-07-06, 240 sites)

Development windows: 6 decided, 4 scored, 1 skipped, 1 not scoreable. 29 boards. 163 site-days had no report and were scored as no recorded traffic. 38 late reports were hidden from decisions. 0 failed policy runs. Leak check: 0 of 9 decisions moved when the future was rewritten. Final block (3 windows): not scored.

| Policy | Served | Online | Scheduled | Paid | Vs equal | Rough 95% range | Periods ahead / behind | Boards ahead / behind | Worst period | Gap to hindsight (pts) | Extra GB per paid HNT |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| No grants | 85.32% | 4.7 | 0.0 | 0.0 | −13.98 pts | −18.13 to −10.22 | 0 / 4 of 4 | 0 / 29 | −20.04 pts | 14.68 | – |
| Equal shares | 99.31% | 12.5 | 100.0 | 93.1 | 0.00 pts | 0.00 to 0.00 | 0 / 0 of 4 | 0 / 0 | 0.00 pts | 0.69 | 3.46 |
| By trailing traffic | 93.84% | 7.8 | 100.0 | 94.5 | −5.46 pts | −6.68 to −4.43 | 0 / 4 of 4 | 0 / 29 | −7.29 pts | 6.16 | 1.85 |
| By trailing traffic, 15 HNT cap | 95.61% | 9.1 | 100.0 | 93.3 | −3.69 pts | −4.26 to −3.06 | 0 / 4 of 4 | 0 / 29 | −4.44 pts | 4.39 | 2.40 |
| Five grants of 20, best predicted | 92.56% | 9.1 | 100.0 | 100.0 | −6.75 pts | −7.90 to −5.81 | 0 / 4 of 4 | 0 / 29 | −8.46 pts | 7.44 | 1.67 |
| Flexible, forecast | 98.14% | 16.5 | 73.1 | 72.2 | −1.16 pts | −2.68 to +0.23 | 2 / 2 of 4 | 17 / 12 | −3.60 pts | 1.86 | 4.20 |
| Flexible, forecast, leftovers spread | 99.88% | 18.0 | 100.0 | 98.6 | +0.57 pts | +0.40 to +0.79 | 4 / 0 of 4 | 29 / 0 | +0.36 pts | 0.12 | 3.39 |
| Flexible, demand-week scenarios | 99.81% | 18.6 | 82.0 | 81.3 | +0.51 pts | +0.35 to +0.66 | 4 / 0 of 4 | 27 / 2 | +0.34 pts | 0.19 | 4.11 |
| Flexible, demand-week scenarios, leftovers spread | 99.89% | 18.8 | 100.0 | 99.2 | +0.58 pts | +0.43 to +0.74 | 4 / 0 of 4 | 29 / 0 | +0.37 pts | 0.11 | 3.39 |
| Hindsight bound (not a policy) | 100.00% | 18.8 | 68.9 | 68.7 | +0.69 pts | +0.43 to +1.07 | 4 / 0 of 4 | 29 / 0 | +0.37 pts | 0.00 | 4.91 |

### Fixture seed 2 (2031-01-06 to 2031-07-06, 240 sites)

Development windows: 6 decided, 4 scored, 1 skipped, 1 not scoreable. 31 boards. 143 site-days had no report and were scored as no recorded traffic. 49 late reports were hidden from decisions. 0 failed policy runs. Leak check: 0 of 9 decisions moved when the future was rewritten. Final block (3 windows): not scored.

| Policy | Served | Online | Scheduled | Paid | Vs equal | Rough 95% range | Periods ahead / behind | Boards ahead / behind | Worst period | Gap to hindsight (pts) | Extra GB per paid HNT |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| No grants | 78.47% | 3.0 | 0.0 | 0.0 | −20.39 pts | −22.02 to −17.82 | 0 / 4 of 4 | 0 / 31 | −22.05 pts | 21.53 | – |
| Equal shares | 98.86% | 11.4 | 100.0 | 92.7 | 0.00 pts | 0.00 to 0.00 | 0 / 0 of 4 | 0 / 0 | 0.00 pts | 1.14 | 3.16 |
| By trailing traffic | 92.76% | 7.4 | 100.0 | 93.0 | −6.10 pts | −6.84 to −5.36 | 0 / 4 of 4 | 0 / 31 | −7.19 pts | 7.24 | 1.99 |
| By trailing traffic, 15 HNT cap | 94.26% | 8.6 | 100.0 | 91.9 | −4.60 pts | −4.87 to −4.37 | 0 / 4 of 4 | 0 / 31 | −5.01 pts | 5.74 | 2.31 |
| Five grants of 20, best predicted | 88.94% | 7.4 | 100.0 | 100.0 | −9.93 pts | −10.65 to −8.54 | 0 / 4 of 4 | 0 / 31 | −10.68 pts | 11.06 | 1.45 |
| Flexible, forecast | 99.62% | 18.7 | 89.9 | 89.4 | +0.76 pts | +0.60 to +0.92 | 4 / 0 of 4 | 26 / 5 | +0.55 pts | 0.38 | 3.37 |
| Flexible, forecast, leftovers spread | 99.86% | 19.0 | 100.0 | 99.3 | +1.00 pts | +0.90 to +1.10 | 4 / 0 of 4 | 30 / 1 | +0.90 pts | 0.14 | 3.09 |
| Flexible, demand-week scenarios | 99.93% | 18.9 | 93.2 | 92.7 | +1.06 pts | +0.89 to +1.24 | 4 / 0 of 4 | 31 / 0 | +0.87 pts | 0.07 | 3.31 |
| Flexible, demand-week scenarios, leftovers spread | 99.93% | 19.0 | 100.0 | 99.5 | +1.07 pts | +0.89 to +1.24 | 4 / 0 of 4 | 31 / 0 | +0.88 pts | 0.07 | 3.09 |
| Hindsight bound (not a policy) | 100.00% | 19.1 | 81.4 | 81.0 | +1.14 pts | +0.93 to +1.34 | 4 / 0 of 4 | 31 / 0 | +0.90 pts | 0.00 | 3.80 |

### Fixture seed 3 (2031-01-06 to 2031-07-06, 240 sites)

Development windows: 6 decided, 4 scored, 1 skipped, 1 not scoreable. 29 boards. 274 site-days had no report and were scored as no recorded traffic. 35 late reports were hidden from decisions. 0 failed policy runs. Leak check: 0 of 9 decisions moved when the future was rewritten. Final block (3 windows): not scored.

| Policy | Served | Online | Scheduled | Paid | Vs equal | Rough 95% range | Periods ahead / behind | Boards ahead / behind | Worst period | Gap to hindsight (pts) | Extra GB per paid HNT |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| No grants | 85.21% | 3.9 | 0.0 | 0.0 | −14.12 pts | −16.76 to −11.47 | 0 / 4 of 4 | 0 / 29 | −16.97 pts | 14.79 | – |
| Equal shares | 99.33% | 12.0 | 100.0 | 93.0 | 0.00 pts | 0.00 to 0.00 | 0 / 0 of 4 | 0 / 0 | 0.00 pts | 0.67 | 3.47 |
| By trailing traffic | 92.91% | 6.9 | 100.0 | 93.5 | −6.42 pts | −7.09 to −5.50 | 0 / 4 of 4 | 0 / 29 | −7.16 pts | 7.09 | 1.64 |
| By trailing traffic, 15 HNT cap | 94.66% | 8.2 | 100.0 | 92.0 | −4.67 pts | −5.03 to −4.17 | 0 / 4 of 4 | 0 / 29 | −5.12 pts | 5.34 | 2.29 |
| Five grants of 20, best predicted | 92.44% | 8.7 | 100.0 | 100.0 | −6.89 pts | −7.92 to −5.62 | 0 / 4 of 4 | 0 / 29 | −8.08 pts | 7.56 | 1.68 |
| Flexible, forecast | 99.07% | 17.1 | 79.7 | 78.6 | −0.27 pts | −0.99 to +0.33 | 2 / 2 of 4 | 16 / 13 | −1.39 pts | 0.93 | 4.04 |
| Flexible, forecast, leftovers spread | 99.77% | 18.1 | 100.0 | 98.6 | +0.43 pts | +0.22 to +0.59 | 4 / 0 of 4 | 28 / 1 | +0.09 pts | 0.23 | 3.38 |
| Flexible, demand-week scenarios | 99.55% | 18.2 | 85.0 | 84.1 | +0.22 pts | −0.38 to +0.57 | 3 / 1 of 4 | 24 / 5 | −0.67 pts | 0.45 | 3.90 |
| Flexible, demand-week scenarios, leftovers spread | 99.94% | 18.6 | 100.0 | 98.9 | +0.61 pts | +0.51 to +0.70 | 4 / 0 of 4 | 29 / 0 | +0.48 pts | 0.06 | 3.41 |
| Hindsight bound (not a policy) | 100.00% | 18.8 | 74.3 | 74.0 | +0.67 pts | +0.54 to +0.77 | 4 / 0 of 4 | 29 / 0 | +0.48 pts | 0.00 | 4.58 |

