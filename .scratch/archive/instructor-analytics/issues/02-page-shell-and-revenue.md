# 02 — Instructor analytics: page shell and revenue

**Spec:** ../spec.md

**Source:** https://github.com/ai-hero-dev/ai-coding-crash-course/issues/6

**Blocked by:** 01

**Status:** resolved

## What to build

The first thing an instructor sees: an Analytics link in the sidebar that opens a page telling them how much money they have made.

An instructor clicks Analytics and lands on a two-tab page — Overview and Course detail. Overview shows three clearly labelled figures: gross revenue, the platform's 20% cut, and their net earnings. Below that, a chart of revenue over time. A range control offers last 7 days, 30 days, 90 days, and all time, and changing it actually filters the numbers and the chart.

The three money figures are labelled separately and deliberately. A single unexplained number would be read as "what I get paid", and that is the worst failure mode this feature has.

An admin opening the same page also gets an instructor picker, letting them view any instructor's figures or the platform as a whole. An instructor with no published courses sees an explicit "publish your first course" empty state rather than a wall of zeroes.

This ticket carries the page's foundations, so later tickets only add panels: the route and its sidebar link, the access guard, the two-tab shell, all page state in URL search params, and the analytics service that every later ticket extends.

Decisions that shape the implementation:

- The page is guarded by the existing instructor-or-admin access helper rather than a hand-rolled role check. Admins are admitted. Where an admin has not picked a specific instructor, the service is passed a null instructor filter meaning "all instructors" — the same pattern the unanswered-questions queue already uses.
- Tab, selected course, selected instructor and range all live in URL search params and are read in the loader, so views are shareable and bookmarkable.
- The platform fee is a hardcoded 20% rate constant in the shared lib layer. There is no fee column and no payouts table, and none is introduced.
- Gross, fee and net are computed in the service, not in the component. The service also resolves the time range itself, accepting a range token rather than a precomputed cutoff date. Both decisions exist so that all logic sits behind a single test seam and no arithmetic escapes into untested route or component code. The token shape, which came out of sketching that seam:

  ```
  type AnalyticsRange = "7d" | "30d" | "90d" | "all"
  ```

- Revenue is attributed to an instructor through the course's instructor relationship. Amounts are integer cents in a single implicit currency.
- Aggregates are written as grouped queries, not as loops over existing per-student helpers. The existing student-roster page demonstrates that N+1 pattern and it does not survive an instructor with a real audience.
- The revenue chart uses Recharts with the shadcn chart component, a new dependency. Chart colours come from the existing chart CSS custom properties so dark mode works.
- The route follows the established page shape, exporting metadata, loader, component, hydration fallback and error boundary.

The tab split is a first-draft design and is expected to be critiqued once it can be seen.

## Acceptance criteria

- [x] An Analytics link appears in the sidebar for instructors and admins, and opens the analytics page.
- [x] A student or signed-out visitor reaching the page is refused with the appropriate status.
- [x] The page renders two tabs, Overview and Course detail, and the active tab is reflected in the URL.
- [x] Overview shows gross revenue, the platform fee, and net earnings as three separately labelled figures.
- [x] The fee is 20%, taken from a single named constant.
- [x] A chart shows revenue over time.
- [x] A range control offers last 7 days, 30 days, 90 days and all time, filters both figures and chart, and is reflected in the URL.
- [x] An instructor sees only their own courses' revenue.
- [x] An admin sees an instructor picker, can select any instructor, and sees platform-wide figures when none is selected.
- [x] An instructor with no published courses sees an explicit empty state prompting them to publish a course.
- [x] Reloading a URL with tab, range and instructor params restores that exact view.
- [x] The page has a loading skeleton matching its real layout and an error boundary handling the refusal statuses.
- [x] Charts render correctly in both light and dark themes.
- [x] Analytics service tests cover revenue attribution to the correct instructor, gross/fee/net consistency including rounding, each range token returning the right subset, and an instructor with no data returning empty results rather than throwing or producing NaN.
- [x] A test covers a transaction sitting exactly on a range cutoff. This is the known hazard: on the old seed the single largest transaction sat precisely on the 30-day edge, where inclusive versus exclusive comparison swung the headline figure sixfold.

## Comments

- Defaults agreed while ticketing: round the fee to the nearest cent, with net as gross minus fee; a sale exactly on the range cutoff counts.
- Closed 2026-12-30. The empty state shows only when an instructor has no published courses and no sales, so past revenue is not hidden.
- The loading skeleton exists, but it is not shown today because the route has no `clientLoader`.
