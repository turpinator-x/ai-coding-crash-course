# Instructor Analytics Dashboard

Status: resolved

> **Archived, historical.** This describes what was planned and built at the time. For how analytics works now, read the code.
Source: https://github.com/ai-hero-dev/ai-coding-crash-course/issues/4

## Problem Statement

Instructors have no idea how they are doing. When an instructor logs in they land on the marketing home page, and the only thing built for them is a list of their courses and a per-course student roster. There is nowhere to see how much money a course has made, whether students are actually finishing it, or where in a course people give up.

Concretely, an instructor today cannot answer:

- How much have I earned on this platform, this month or ever?
- Which of my courses sells, and which doesn't?
- Do people finish my course, or do they buy it and vanish?
- Which specific lesson is the one where students quit?
- Who are my biggest customers, and is anyone worth reaching out to?

They also have no landing place. There is no post-login destination that says "here is your business."

## Solution

A dedicated Instructor Analytics page, reachable from the sidebar, that gives an instructor one screen answering "how is my teaching business doing."

It is split into two tabs:

**Overview** — the cross-course roll-up. Gross revenue, the platform's 20% cut, and net earnings, shown as three separate labelled numbers so "net" is never mistaken for a payout. A revenue chart over time. Buyers and students as two distinct counts. A leaderboard of the biggest buyers, so an instructor can identify who is worth contacting. Plus the things that prompt action: unanswered student questions, course ratings, and unredeemed team seats.

**Course detail** — pick one course and go deep. A per-lesson drop-off funnel grouped by module, showing exactly where students stop. Average student progress and how many students actually finished. Quiz pass rates. A breakdown of revenue by country, which makes purchasing-power-parity discounting visible.

Everything can be filtered to the last 7 days, 30 days, 90 days, or all time. The 7-day window exists specifically for watching a launch.

Admins get the same page with an added instructor picker, so they can view any instructor's numbers or the platform as a whole.

## User Stories

1. As an instructor, I want a dedicated analytics page linked from the sidebar, so that I have somewhere to go to understand how my business is doing.
2. As an instructor, I want to see my total gross revenue, so that I know how much money my courses have generated.
3. As an instructor, I want to see the platform's cut shown as its own line, so that I understand why my earnings are lower than my sales.
4. As an instructor, I want to see my net earnings after the platform fee, so that I know what the platform considers to be mine.
5. As an instructor, I want gross, fee, and net labelled distinctly rather than a single unexplained number, so that I never mistake a sales figure for money I am owed.
6. As an instructor, I want to see revenue plotted over time, so that I can tell whether sales are growing or dying.
7. As an instructor, I want to filter every metric to the last 7 days, so that I can watch a launch as it happens.
8. As an instructor, I want to filter to the last 30 or 90 days, so that I can see recent trends without the noise of my whole history.
9. As an instructor, I want an all-time view, so that I can see the total value of what I have built.
10. As an instructor, I want the selected time range reflected in the URL, so that I can bookmark or share a particular view.
11. As an instructor, I want to see how many distinct buyers I have, so that I know the size of my customer base.
12. As an instructor, I want to see how many students are enrolled, so that I know how many people are actually learning from me.
13. As an instructor, I want buyers and students shown as separate numbers, so that team purchases don't make my customer count look wrong.
14. As an instructor, I want a leaderboard of my biggest buyers, so that I can identify who to reach out to and offer further support.
15. As an instructor, I want team buyers flagged on the leaderboard with their seat count, so that I understand why one person spent so much.
16. As an instructor, I want to see how many purchased seats are still unredeemed, so that I can chase a team buyer whose staff never signed up.
17. As an instructor, I want buyers who never enrolled to still appear on the leaderboard, so that I don't miss the purchasing manager who is my largest customer.
18. As an instructor, I want to see a count of unanswered student questions, so that I know when students are waiting on me.
19. As an instructor, I want to see my course ratings, so that I know how my teaching is being received.
20. As an instructor, I want to pick one of my courses and see metrics for just that course, so that I can diagnose a specific course.
21. As an instructor, I want the selected course reflected in the URL, so that I can return directly to a course's analytics.
22. As an instructor, I want to see the average progress of students in a course, so that I know whether people are actually working through it.
23. As an instructor, I want to see how many students have fully finished a course, so that I can distinguish real completions from partial progress.
24. As an instructor, I want progress measured by lessons completed rather than by lesson duration, so that a short lesson with a large exercise attached is not undercounted.
25. As an instructor, I want a per-lesson drop-off chart, so that I can see where in the course students give up.
26. As an instructor, I want the drop-off chart to show how many students got at least as far as each lesson, so that a skipped lesson doesn't look like an abandoned course.
27. As an instructor, I want the drop-off bars to only ever descend, so that a large gap between two neighbouring lessons unambiguously marks where students quit.
28. As an instructor, I want the size of each drop shown next to the bar, so that I can find the worst lesson without comparing bar lengths by eye.
29. As an instructor, I want drop-off lessons grouped under their module headings, so that a long course is scannable and I can see which module loses people.
30. As an instructor, I want module-level subtotals in the drop-off view, so that I can reason about my course at the structure level I designed it at.
31. As an instructor, I want to see quiz pass rates, so that I know whether my assessments are too hard or too easy.
32. As an instructor, I want to see where my buyers are in the world, so that I understand my audience's geography.
33. As an instructor, I want to see how much revenue comes from discounted purchasing-power-parity regions, so that I understand the real effect of that discount on my income.
34. As a brand-new instructor with no published courses, I want a clear message telling me to publish my first course, so that I am not confronted with a wall of zeroes on my first visit.
35. As an instructor with a course but no sales yet, I want each empty panel to explain itself, so that I can tell "nothing has happened yet" from "this feature is broken."
36. As an instructor, I want the page to load with a skeleton that matches its real layout, so that the page doesn't jump around as it loads.
37. As an instructor, I want a clear error message if something goes wrong, so that I am not left on a blank screen.
38. As an admin, I want to open the analytics page and pick any instructor, so that I can support instructors and understand the platform.
39. As an admin, I want a view spanning all instructors, so that I can see how the platform as a whole is performing.
40. As an admin, I want the selected instructor reflected in the URL, so that I can send a link to a colleague.
41. As a student, I want instructors to be able to see where I got stuck, so that the courses I take get better over time.
42. As a developer, I want all analytics logic in a service rather than in the page, so that it can be tested without rendering anything.
43. As a developer, I want the time-range cutoff calculated inside the service, so that the date-boundary logic is covered by tests.
44. As a developer, I want aggregate queries written as grouped SQL rather than per-student loops, so that the page does not degrade as an instructor's audience grows.
45. As a developer, I want database indexes on the tables these queries aggregate, so that we don't have to retrofit them once there is production data.
46. As a developer, I want realistic seed data spanning a year, so that I can tell a working dashboard from a broken one during QA.
47. As a developer, I want the seed to contain deliberate drop-off cliffs at known lessons, so that I can verify the funnel finds the answer I planted.
48. As a developer, I want the seed to include an instructor with no courses, so that the empty state is something I can actually look at.
49. As a developer, I want the seed to include data inside the last 7 days, so that the launch-week view is not blank by construction.

## Implementation Decisions

**Placement and access**

- A new instructor analytics page, registered in the route table and rendered inside the app layout with the sidebar. Linked from the sidebar for instructors and admins.
- The existing instructor course-list page is unchanged. This work does not introduce a role-based post-login redirect; that is a separate concern.
- The loader is guarded by the existing "instructor or admin" access helper. Per the project's routing skill, the loader guard is applied on its own terms — there is no action on this route in V1.
- Admins are admitted and see an instructor picker. This follows the existing precedent of passing a nullable instructor filter meaning "all instructors", already used by the unanswered-questions queue.

**Page structure**

- Two tabs using the existing tabs primitive: Overview (cross-course roll-up) and Course detail (per-course deep dive).
- Overview holds: gross/fee/net revenue, revenue over time, buyers vs students, top-buyer leaderboard, unanswered questions, ratings, unredeemed seats.
- Course detail holds: per-lesson drop-off funnel, average progress, finished count, quiz pass rates, country/PPP revenue mix.
- The tab split and the funnel visual are explicitly first-draft designs, expected to be critiqued and iterated after they can be seen.

**State**

- Tab, selected course, selected instructor, and time range all live in URL search params and are read in the loader. No client-only state. This makes views shareable and matches how the rest of the app works.

**Revenue and earnings**

- Gross revenue is the sum of purchase amounts, attributed to an instructor through the course's instructor relationship.
- The platform fee is a hardcoded 20% rate constant in the shared lib layer. There is no fee column, no payouts table, and none is introduced. Payout scheduling and money movement are a separate feature.
- Gross, fee, and net are all three displayed and labelled, because an unlabelled figure would be read as "what I get paid."
- Amounts are integer cents in a single implicit currency. There is no currency column and multi-currency is not introduced.
- Known lossiness, accepted for V1: there is no historical price record, so revenue analysed against a course's current list price will drift if an instructor changes the price. There is no refund concept, so revenue is never netted down.

**Buyers, students, and team seats**

- Buyers and students are separate metrics and must not be conflated. A team purchase is a single purchase row covering multiple seats, and a person who redeems a seat coupon enrols with no purchase row of their own.
- Per-student revenue attribution walks from the redeemed coupon back to the originating team purchase. Averaging revenue over enrollees without this walk materially under-reports instructors who sell to teams.
- The leaderboard ranks buyers by total spend across the instructor's courses, capped at 10. It includes buyers who never enrolled, flags team buyers with their seat count, and shows unredeemed seats alongside.
- Overview also shows average revenue per student: students enrolled in the range, each credited with what they paid plus an equal share of the team purchase behind a redeemed seat. Shares for unclaimed seats go to no student.

**Progress and completion**

- Progress is the count of completed lessons over total lessons. Duration weighting is explicitly rejected: lesson duration is nullable and silently defaults to one minute when absent, seeded durations are editorial guesses, and — decisively — a short lesson that dispatches the student to an external exercise represents more work, not less.
- Two headline completion numbers are shown rather than one: average progress across enrollees, and the count of students who have actually finished. A single figure called "completion rate" would be wrong for whichever definition the reader had in mind, and the finished count alone undercounts because enrolment completion is rarely marked.
- "Finished" means every lesson completed, or the enrolment marked complete. The app never marks enrolments itself, so the mark alone would report almost nobody.
- The unused "include quizzes" parameter on the existing progress calculation is deleted along with its call sites, all of which pass false.

**Drop-off**

- Drop-off is derived from lesson progress records, not video watch events.
- Each lesson's bar counts students who reached at least that lesson, counting in-progress as reached. This makes the series monotonically descending, so a gap between neighbouring lessons is unambiguously an abandonment point. The alternative — counting only students who completed that exact lesson — produces a zigzag in which a skipped lesson is indistinguishable from a lost student.
- The denominator is enrolled students. Per-lesson drop deltas are displayed. Lessons are grouped under their module headings with module subtotals.
- A lesson's drop is the number lost entering it (for the first lesson, those who never started). A module loses those who reached it but not the next module, so stalling on its last lesson counts against it.
- Within-lesson video drop-off is out of scope for V1; see Out of Scope.

**Time range**

- Range is one of last 7 days, 30 days, 90 days, or all time.
- The service accepts the range as a token and resolves the cutoff internally. The route does not compute dates. This decision exists so the date-boundary arithmetic sits behind the single test seam. The shape, which came out of sketching the seam:

  ```
  type AnalyticsRange = "7d" | "30d" | "90d" | "all"
  ```

- Range applies to revenue and other dated metrics. Metrics with no usable timestamp are labelled "all time" rather than being silently filtered. Notably, lesson progress records carry a completion timestamp only on completed rows and have no start timestamp at all, so in-progress work cannot be bucketed by date.
- The boundary is a known hazard: in current seed data the single largest transaction sits exactly on the 30-day edge and inclusive versus exclusive comparison swings a 30-day revenue figure by 6x. This is called out as a required test case.

**Data access**

- A new analytics service holds all aggregate queries. Existing per-student helpers are not looped over — the existing student-roster page demonstrates that N+1 pattern and it does not survive an instructor with a real audience.
- Fee and net are computed in the service, not in the component, so they fall inside the test seam.
- The route reads search params, calls the service, and renders. It contains no computation.

**Schema and migration**

- No new tables or columns. The only schema work is adding indexes to the tables these aggregates scan: purchases by course, lesson progress by user and lesson, and enrolments by course. These tables currently carry no indexes at all beyond primary keys.
- The migration is generated through the project's database-migrations workflow.

**UI**

- Recharts plus the shadcn chart component, added as a new dependency, for the revenue time series only.
- The drop-off funnel and progress indicators use plain div bars, following the existing progress-bar idiom. A funnel is a long list of labelled rows; HTML renders that better and more accessibly than SVG.
- Chart colours come from the existing chart CSS custom properties, which are already defined for light and dark themes. No hardcoded colours, since dark mode is a class toggle.
- Existing card, tabs, and table idioms are reused. The route exports metadata, loader, component, hydration fallback, and error boundary, following the established shape of every other page.
- An explicit empty state is shown when the instructor has no published courses. Individual panels carry their own empty copy.

**Seed data**

- The seed is rewritten as prerequisite work. Today the 30-day view shows a single sale, the 90-day and all-time views are pixel-identical because every fact row falls inside 90 days, and nothing exists in the last 11 days at all, so the launch-week view would be blank by construction.
- Target shape: roughly 12 months of history; 4-5 courses across 3 instructors including one draft course, one course with zero sales, and one instructor with no courses so the empty state is reachable; around 40 students; around 60 purchases including several team purchases; lesson progress containing deliberate drop-off cliffs at known lessons so the funnel can be checked against a planted answer; rows inside the last 7 days.
- Video watch events in the seed must emit the periodic progress heartbeat the real player sends. The seed currently emits an event type the player never produces, while the player's dominant event type appears zero times.
- Two hazards inside the seed file: the completion summary hardcodes its counts and will go stale silently, and the script picks coupon redeemers by array position, so new students must be appended rather than inserted or redemptions silently re-point at different people.

## Testing Decisions

**What makes a good test here.** Tests assert externally observable behaviour: given a known set of rows in the database, the service returns these numbers. They do not assert how a query is composed, which joins are used, or how many statements run. A test should survive the queries being rewritten for performance. Each test states the answer it expects in terms a person could verify by hand from the fixture.

**The seam: one.** All analytics logic is tested through the new analytics service, using the repository's single established testing seam — mocking the database module against a fresh in-memory database built from migrations. This is the pattern used by all existing database-touching service tests, and there are no route, component, or end-to-end test suites in this repository to reuse or extend.

The two design decisions above exist to keep this at one seam: the service takes a range token rather than a precomputed cutoff, and computes fee and net itself. Both would otherwise push logic into untested route or component code and force a second seam.

**Prior art.** The existing service tests, and the project's testing-services skill, define the setup: a per-test in-memory database, the database module mocked so services pick it up, and imports ordered so the mock is in place first. The existing pure-function tests in the shared lib layer are the precedent for testing the fee constant's arithmetic if it needs its own coverage.

**Modules tested.** The analytics service only.

**Cases that must be covered.**

- Revenue aggregation attributing purchases to the correct instructor.
- Gross, fee, and net computed consistently, including rounding at the fee boundary.
- The date-range boundary: a transaction sitting exactly on the cutoff. This is the case that swings a headline figure by 6x on current data, and it is the reason the range token lives in the service.
- Each range token returning the right subset, including all-time returning everything.
- Team-seat attribution: a single purchase covering multiple seats, with per-student revenue traced back through redeemed coupons.
- Buyers and students producing genuinely different counts where team purchases exist.
- Unredeemed seat counting.
- The drop-off funnel producing a monotonically descending series, and correctly counting a student who skipped a lesson but continued past it as still present.
- In-progress lessons counted as reached.
- Progress averaging over enrollees, and the finished count, on a fixture where they disagree.
- An instructor with no courses, no students, and no sales returning empty results rather than throwing or producing NaN.

**Fixtures.** The analytics tests build their own local fixture helpers — a team purchase with coupons, multi-lesson progress with a planted cliff, a zero-data instructor — rather than extending the shared base fixture. This keeps the existing database-touching test files untouched.

**Deliberately not tested.** The seed script and the index migration are verified by running them. Chart rendering and empty-state markup are verified by looking at them. Neither justifies introducing a new seam.

## Out of Scope

- **Within-lesson video drop-off.** Knowing that students quit three minutes into a twelve-minute video is more actionable than lesson-level drop-off, but the data is not usable yet: there are 11 watch events in total across two lessons, and the seeded event distribution does not match what the player actually emits. This is a phase 2 item gated on the seed fix and on emitting the right events. V1 ships lesson-level drop-off, which is honest and works today.
- **Conversion rate.** Not buildable and will not be faked. There is no page-view, visit, or traffic data anywhere in the schema — no events table beyond video watching. "How many people saw my sales page and bought" cannot be answered, and a plausible-looking fabricated number is worse than its absence.
- **Payouts.** No payouts table, no payout schedule, status, or provider integration. The 20% fee is a display calculation only. Money movement is a substantially larger feature.
- **Refunds.** No refund concept exists in the schema. Revenue is never netted down.
- **Multi-currency.** Amounts are integer cents in a single implicit currency.
- **Historical price tracking.** Course prices are mutable with no history kept, so past revenue analysed against current list price will drift. Accepted, not fixed here.
- **Role-based post-login redirect.** Instructors continue to land on the marketing home page. Making analytics the instructor's landing page is a separate change.
- **Exporting data.** No CSV or download.
- **Scheduled or emailed reports.** Nothing is pushed to instructors.
- **Per-student drill-down from the dashboard.** The existing per-course student roster already covers this.
- **Route-level and component-level tests.** Not the convention in this repository, and adding them would mean introducing new seams.

## Further Notes

**How this spec was reached.** The scope came out of an interview session with the developer, working the design as a tree of decisions. Several defaults were rejected on the way and it is worth recording why, so they are not silently reintroduced:

- Duration-weighted progress was rejected on the developer's argument, which is stronger than the data one: a three-minute lesson that sends a student off to build something for two hours represents more work, not less. Lesson duration is not a proxy for effort.
- A single "completion rate" figure was rejected because at least three defensible definitions exist and they disagree substantially on real data.
- Counting only exact-lesson completions in the funnel was rejected because it cannot distinguish a skipped lesson from a lost student.
- Building revenue analytics without stating the platform's cut was rejected because an unlabelled figure would be read as a payout amount.

**Two designs the developer expects to critique.** The two-tab split and the funnel visual were both accepted with the explicit caveat that they cannot be judged until they can be seen. Build the best version, expect iteration, and do not treat either as settled.

**Sequencing.** The seed rewrite comes first. It is not polish — without it the 7-day view is empty, the 90-day and all-time views are identical, and there is no way to distinguish a working dashboard from a broken one during QA. The index migration follows, then the service, then the route and UI, then the tests.

**Existing inconsistency worth knowing about, not fixing here.** Most instructor routes hand-roll their role checks inline rather than using the shared access helpers, and two of them lock admins out while the rest admit them. This page uses the shared helper and admits admins. Bringing the older routes in line is a separate cleanup.

**Scale caveat.** Every aggregate in this feature currently runs against tables with no indexes. That is invisible at seed scale and painful at production scale, which is why the index migration is bundled here rather than deferred. Performance beyond that is deliberately not optimised in advance; the agreement is to build the best-effort version and measure afterwards.
