# 06 — Course detail with drop-off

**Spec:** ../spec.md

**What to build:** An instructor opens a Course detail tab, picks one of their courses and sees where students stop, lesson by lesson.

**Blocked by:** 01, 02

**Status:** ready-for-agent

- [ ] The page has Overview and Course detail tabs; tab and course are in the URL
- [ ] An instructor cannot view another instructor's course by editing the URL
- [ ] Each lesson counts enrolled students who reached at least that far, counting in-progress as reached, so bars never rise
- [ ] A student who skipped a lesson but carried on still counts as present
- [ ] Lessons are grouped by module with subtotals, and each drop is shown; bars are plain HTML
- [ ] Figures are labelled all time
- [ ] The seed plants drop-off cliffs at known lessons and the funnel shows them
- [ ] Lesson progress is indexed by user and lesson, and enrolments by course, through a generated migration
- [ ] Service tests cover the descending series, skipped lessons, in-progress lessons and a course with no students
