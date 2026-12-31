# 04 — Buyers and students

**Spec:** ../spec.md

**What to build:** An instructor sees how many buyers and how many students they have, who spends the most, and which team seats are unused.

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] Buyers and students are separate counts that differ where team purchases exist
- [ ] A top-10 leaderboard ranks buyers by total spend across the instructor's courses, including buyers who never enrolled
- [ ] Team buyers are flagged with their seat count
- [ ] Unredeemed seats are shown
- [ ] Revenue attributed to a student who redeemed a seat is traced back to the team purchase
- [ ] Dated figures follow the selected range
- [ ] Aggregates are grouped queries, not per-student loops
- [ ] Service tests cover team attribution, buyers versus students and unredeemed seats
