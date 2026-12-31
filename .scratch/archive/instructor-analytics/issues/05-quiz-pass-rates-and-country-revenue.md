# 05 — Instructor analytics: quiz pass rates and country revenue mix

**Spec:** ../spec.md

**Source:** https://github.com/ai-hero-dev/ai-coding-crash-course/issues/9

**Blocked by:** 04

**Status:** resolved

## What to build

The last two Course detail panels, completing the dashboard.

**Quiz pass rates.** For the selected course, an instructor sees how students are performing on its quizzes, so they can tell whether an assessment is too hard or too easy. Note that quizzes are sparse — most lessons have none — so this panel needs to degrade gracefully rather than assume every course has assessments.

**Revenue by country.** A breakdown of where the selected course's buyers are, which makes purchasing-power-parity discounting visible. An instructor can see how much of their income comes from discounted regions, which is currently invisible to them despite directly affecting what they earn.

Decisions that shape the implementation:

- Both panels reuse the analytics service and respect the existing course selection, range and instructor filters.
- Purchase country is already recorded per purchase. The discount applied is not recorded directly and is only approximately recoverable, because course prices are mutable and no price history is kept — so present country distribution and revenue, not a reconstructed discount percentage.
- Quiz attempts allow retakes, so a pass rate must decide and state whether it counts best attempts or all attempts. Prefer best attempt per student per quiz, matching how the existing student roster presents scores.
- Both panels carry explicit empty copy — a course with no quizzes, or with no sales, is a normal state and must not look broken.

## Acceptance criteria

- [x] The Course detail tab shows quiz pass rates for the selected course.
- [x] Pass rates count one result per student per quiz, using their best attempt, and the basis is stated in the UI.
- [x] A course with no quizzes shows meaningful empty copy rather than an empty or zeroed panel.
- [x] The Course detail tab shows a breakdown of revenue by buyer country for the selected course.
- [x] The country breakdown makes it visible how much revenue comes from discounted regions.
- [x] A course with no sales shows meaningful empty copy.
- [x] Both panels respect the selected course, range and, for admins, the selected instructor.
- [x] Service tests cover pass-rate calculation where a student has both a failing and a later passing attempt.
- [x] Service tests cover country revenue aggregation, including purchases with no recorded country.

## Comments

- Closed 2026-12-30.
