# 01 — Analytics groundwork: indexes, seed rewrite, and progress prefactor

**Spec:** ../spec.md

**Source:** https://github.com/ai-hero-dev/ai-coding-crash-course/issues/5

**Blocked by:** None — can start immediately

**Status:** resolved

## What to build

Groundwork so the analytics dashboard can be built and, crucially, QA'd. Today the seed makes the dashboard impossible to evaluate: a 30-day view would show a single sale, the 90-day and all-time views would be pixel-identical because every fact row falls inside 90 days, and nothing exists at all in the last 11 days so a launch-week view would be blank by construction. You could not tell a working dashboard from a broken one.

After this ticket, running the seed produces a database that looks like a real teaching platform, with answers deliberately planted in it so later tickets can be verified against a known result.

Three pieces of work, grouped because they all touch the data layer and none is demoable alone:

**Seed rewrite.** Roughly 12 months of history. Three instructors, one of whom has no courses at all so the empty state is reachable. Four to five courses including one draft and one with zero sales. Around 40 students and around 60 purchases, several of them team purchases with seat coupons in mixed redeemed and unredeemed states. Lesson progress containing deliberate drop-off cliffs at specific known lessons. Rows inside the last 7 days so the launch-week range is populated. Video watch events emitting the periodic progress heartbeat the real player actually sends — the current seed emits an event type the player never produces, while the player's dominant event type appears zero times, so building against today's seed means building against a fictional event distribution.

**Index migration.** The tables the analytics aggregates will scan carry no indexes beyond primary keys: purchases by course, lesson progress by user and lesson, and enrolments by course. Invisible at seed scale, painful at production scale, and awkward to retrofit once there is live data. Generated through the project's database-migrations workflow. Sequenced before the seed rewrite so migrations settle before data is regenerated.

**Prefactor.** The existing course-progress calculation accepts an "include quizzes" argument that it ignores entirely. Remove it and update its call sites, all of which pass false. Make the change easy before making the easy change.

Two hazards inside the seed file to handle rather than trip over: the completion summary hardcodes its counts and will silently go stale, and the script selects coupon redeemers by array position, so new students must be appended rather than inserted or redemptions will quietly re-point at different people.

## Acceptance criteria

- [x] The index migration is generated through the project's migration workflow and applies cleanly.
- [x] Indexes exist for purchases by course, lesson progress by user and lesson, and enrolments by course.
- [x] Seeding drops, migrates and repopulates without error, and completes in a reasonable time.
- [x] Seeded history spans roughly 12 months.
- [x] There are three instructors, one of whom owns no courses.
- [x] There are four to five courses, including at least one draft and at least one published course with zero sales.
- [x] There are roughly 40 students and roughly 60 purchases.
- [x] Several purchases are team purchases with seat coupons, in both redeemed and unredeemed states.
- [x] Lesson progress contains deliberate drop-off cliffs at specific lessons, and those lessons are recorded in a comment so later tickets can assert against them.
- [x] Fact rows exist inside the last 7 days.
- [x] Video watch events include the periodic progress heartbeat the real player emits, and no event types the player never produces.
- [x] The seed's completion summary reports counts that match what was actually inserted.
- [x] Coupon redeemers are selected in a way that does not silently change when students are added.
- [x] The unused "include quizzes" parameter is gone from the progress calculation and all its call sites.
- [x] The existing test suite passes unchanged.

## Comments

- Closed 2026-12-30. "Passes unchanged": `progressService.test.ts` was edited only to drop the removed `includeQuizzes` argument and reformat; all 38 of its tests remain.
