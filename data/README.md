# Data

## `act_by_state_2018_2025.csv`

Average ACT results by state for the graduating classes of 2018–2025, one row per state per year
(50 states, District of Columbia, and a `National` row, so 52 rows × 8 years = 416 rows).

| Column | Meaning |
|---|---|
| `Year` | Graduating class |
| `State` | State name (`District of Columbia`, `National`) |
| `Tested` | Estimated % of the state's graduates who took the ACT |
| `Composite` | Average Composite score (1–36) |
| `EnglishBM`, `ReadingBM`, `MathBM`, `ScienceBM` | % of tested graduates meeting the ACT College Readiness Benchmark (English 18, Reading 22, Math 22, Science 23) |
| `AvgEnglish`, `AvgReading`, `AvgMath`, `AvgScience` | Average section score (1–36) |

An empty cell means the value was not published for that year:

| Year | Benchmarks | Section averages | Source |
|---|---|---|---|
| 2018 | ✓ | – | ACT, `sources/2018-…pdf` |
| 2019 | – | ✓ | NCES *Digest of Education Statistics* 2019, table 226.60 (from ACT data) |
| 2020 | ✓ | – | ACT, `sources/2020-…pdf` |
| 2021 | ✓ | – | ACT, `sources/2021-…pdf` |
| 2022 | – | ✓ | ACT, `sources/2022-…pdf` |
| 2023 | ✓ | – | ACT, `sources/2023-…pdf` |
| 2024 | ✓ | – | ACT, `sources/2024-…pdf` |
| 2025 | ✓ | ✓ | ACT, both `sources/2025-…pdf` files |

The 2026 state table had not been published by ACT when this file was built (December 2026).

### Notes

- **Participation changes the averages.** States that test every graduate post lower averages than states where
  only college-bound students test. Compare states with similar `Tested` values, and read year-to-year changes
  alongside changes in `Tested`.
- The 2019 `Tested` figure comes from NCES, which divides by a different graduate count than ACT does
  (for example, national 48% vs. the 52% ACT reported).
- 2018 Massachusetts Science benchmark is 66% (the PDF value; an earlier version of the 2018 CSV had 65%).
- Values were transcribed from the PDF tables and checked: section averages agree with the Composite to within
  0.35 points, and every year's National row matches ACT's published national figures.

## Other files

- `AverageACTScoreBYStateGraduatingClass2018.csv`: the original 2018-only table (kept for reference).
- `States.topojson`, `States.geojson`, `States1.geojson`: U.S. state boundaries (50 states; D.C. is not included).
- `sources/`: the original ACT PDF tables.
