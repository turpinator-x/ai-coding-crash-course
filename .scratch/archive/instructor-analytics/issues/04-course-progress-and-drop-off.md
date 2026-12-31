# 04 — Instructor analytics: course selector, progress and drop-off funnel

**Spec:** ../spec.md

**Source:** https://github.com/ai-hero-dev/ai-coding-crash-course/issues/8

**Blocked by:** 02

**Status:** resolved

## What to build

The Course detail tab: pick one course and find out whether people are finishing it, and if not, exactly where they give up.

An instructor selects one of their courses and sees two headline numbers — the average progress of enrolled students, and how many students have actually finished. Two numbers rather than one, deliberately: at least three defensible definitions of "completion rate" exist and they disagree substantially on real data, so a single figure would be wrong for whichever definition the reader had in mind. The finished count alone also undercounts, because enrolment completion is rarely marked.

Below that, the drop-off funnel. One bar per lesson, grouped under module headings with module subtotals, each bar showing how many students got at least as far as that lesson. Because a student who stops is absent from every subsequent bar, the series only ever descends — so a large gap between two neighbouring bars unambiguously marks the point where students quit. The size of each drop is shown next to the bar, so the worst lesson is findable without comparing bar lengths by eye.

The alternative — counting only students who completed that exact lesson — was rejected. It produces a zigzag in which a skipped lesson is indistinguishable from a lost student, and would send an instructor chasing a problem that isn't there.

Decisions that shape the implementation:

- Progress is the count of completed lessons over total lessons. Duration weighting is explicitly rejected: lesson duration is nullable and silently defaults to one minute when absent, seeded durations are editorial guesses, and decisively, a short lesson that dispatches a student to a long external exercise represents more work, not less.
- Drop-off is derived from lesson progress records, not from video watch events.
- In-progress lessons count as reached.
- The denominator is enrolled students.
- Lessons are grouped under their module headings because instructors think in modules — "nobody survives module 3" — and because it makes a long course scannable.
- The selected course lives in URL search params alongside the existing page state.
- The funnel uses plain HTML bars following the existing progress-bar idiom, not a charting library. A funnel is a long list of labelled rows; HTML renders that better and more accessibly than SVG.
- Metrics with no usable timestamp are labelled "all time" rather than silently filtered by the range control. Lesson progress records carry a completion timestamp only on completed rows and have no start timestamp at all, so in-progress work cannot be bucketed by date.

The funnel visual is a first-draft design and is expected to be critiqued once it can be seen.

## Acceptance criteria

- [x] The Course detail tab offers a course selector listing the instructor's courses, and the selection is reflected in the URL.
- [x] Average student progress across enrollees is displayed for the selected course.
- [x] The number of students who have finished the course is displayed as a separate figure.
- [x] Progress is computed by counting lessons, not by weighting lesson duration.
- [x] A drop-off funnel shows one bar per lesson, each counting students who reached at least that lesson.
- [x] The funnel series descends monotonically.
- [x] A student who skipped a lesson but continued past it is still counted as present at that lesson.
- [x] Lessons in progress count as reached.
- [x] Lesson bars are grouped under module headings with module subtotals.
- [x] The drop between each lesson and the next is displayed.
- [x] Metrics that cannot be filtered by date are labelled "all time".
- [x] Empty copy is shown for a course with no enrolled students.
- [x] Service tests assert the funnel is monotonically descending.
- [x] A service test asserts a skipped-but-passed lesson does not register as a drop.
- [x] Service tests assert the funnel identifies the drop-off cliffs deliberately planted in the seed.
- [x] A service test covers progress averaging and the finished count on a fixture where the two figures disagree.

## Comments

- Closed 2026-12-30.
