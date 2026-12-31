# 07 — Progress and quiz results

**Spec:** ../spec.md

**What to build:** In Course detail an instructor sees average progress, how many students finished, and quiz pass rates.

**Blocked by:** 03, 06

**Status:** ready-for-agent

- [ ] Progress is completed lessons over total lessons, not weighted by duration
- [ ] Average progress and number finished are shown as two figures, neither called completion rate
- [ ] Quiz pass rates are shown
- [ ] Figures that follow the range do so; the rest are labelled all time
- [ ] The unused include-quizzes parameter is removed from the progress calculation and its callers
- [ ] Service tests use a case where average progress and number finished disagree
