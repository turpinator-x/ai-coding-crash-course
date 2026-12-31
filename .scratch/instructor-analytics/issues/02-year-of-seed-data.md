# 02 — A year of seed data

**Spec:** ../spec.md

**What to build:** Running the seed gives enough varied history to tell a working dashboard from a broken one.

**Blocked by:** None — can start immediately

**Status:** ready-for-agent

- [ ] About 12 months of history, 4-5 courses across 3 instructors, including one draft course, one course with no sales and one instructor with no courses
- [ ] About 40 students and 60 purchases, including several team purchases with redeemed and unredeemed seats
- [ ] Purchases and enrolments exist within the last 7 days, and the 30-day, 90-day and all-time windows differ
- [ ] Video watch events include the periodic progress heartbeat the real player sends
- [ ] New students are appended, so existing coupon redemptions still point at the same people
- [ ] The seed's printed summary reports real counts rather than hardcoded ones
- [ ] The seed runs cleanly and the existing tests still pass
