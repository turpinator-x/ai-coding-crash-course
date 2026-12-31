# 03 — Instructor analytics: buyers, leaderboard, questions and ratings

**Spec:** ../spec.md

**Source:** https://github.com/ai-hero-dev/ai-coding-crash-course/issues/7

**Blocked by:** 02

**Status:** resolved

## What to build

The rest of the Overview tab — the panels that turn a revenue figure into something an instructor can act on.

An instructor sees how many distinct buyers they have and, separately, how many students are enrolled. These are genuinely different numbers and conflating them would be wrong: a team purchase is a single purchase row covering several seats, and someone who redeems a seat coupon enrols without any purchase row of their own.

Below that, a leaderboard of their ten biggest buyers ranked by total spend, so they can identify who is worth reaching out to and offering further support. Team buyers are flagged with their seat count, and unredeemed seats are shown alongside — "bought 5, 3 unused" is a concrete prompt to chase a team buyer whose staff never signed up. Buyers who never enrolled still appear, because the purchasing manager who bought a dozen seats and never took the course is exactly the person worth contacting.

Finally, two panels that prompt action: a count of unanswered student questions, and the instructor's course ratings. Both read from services that already exist, so these are largely presentation.

Decisions that shape the implementation:

- Per-student revenue attribution walks from a redeemed seat coupon back to the team purchase that minted it. Averaging revenue over enrollees without this walk materially under-reports any instructor who sells to teams.
- Unredeemed seats are coupons that have never been claimed.
- The leaderboard ranks by total spend across all of the instructor's courses, capped at ten.
- Aggregates go in the analytics service as grouped queries, extending what ticket 2 established, and respect the same range token and instructor filter.
- Panels carry their own empty copy so an instructor with no sales can tell "nothing has happened yet" from "this is broken".

## Acceptance criteria

- [x] Overview shows a count of distinct buyers and a count of enrolled students as separate, separately labelled figures.
- [x] The two counts differ correctly on seeded data containing team purchases.
- [x] A leaderboard lists the top ten buyers by total spend across the instructor's courses.
- [x] Team buyers on the leaderboard are flagged and show their seat count.
- [x] Unredeemed seat counts are shown for team buyers.
- [x] Buyers who purchased but never enrolled still appear on the leaderboard.
- [x] A count of unanswered student questions is displayed.
- [x] Course ratings are displayed.
- [x] All panels respect the selected range and, for admins, the selected instructor.
- [x] Each panel shows meaningful empty copy when it has no data.
- [x] Service tests cover team-seat attribution, tracing per-student revenue back through redeemed coupons to the originating purchase.
- [x] A service test covers buyers and students producing genuinely different counts where team purchases exist.
- [x] A service test covers unredeemed seat counting.

## Comments

- Closed 2026-12-30. Two figures are deliberately all time and labelled so: unused team seats, and the total of questions still waiting, which sits beside the in-range count.
