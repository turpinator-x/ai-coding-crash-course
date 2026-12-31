# 01 — Earnings page, end to end

**Spec:** ../spec.md

**What to build:** An instructor opens Analytics from the sidebar and sees all-time gross revenue, the platform's 20% fee and net earnings for their own courses. This is the tracer bullet: the page, the access rule, the analytics service and its tests are all established here.

**Blocked by:** None — can start immediately

**Status:** ready-for-agent

- [ ] The page is linked from the sidebar for instructors and admins and uses the shared instructor-or-admin guard; others are refused
- [ ] Gross, fee and net are three separately labelled figures, computed in the analytics service in integer cents
- [ ] The fee rate is one hardcoded constant; the fee is rounded to the nearest cent and net is gross minus fee
- [ ] The service takes a nullable instructor, where none means the whole platform; admins see platform totals until the picker exists
- [ ] An instructor sees only revenue from their own courses
- [ ] An instructor with no published courses is told to publish their first course; a course with no sales explains itself
- [ ] The page has a loading skeleton matching its layout and a clear error state
- [ ] Purchases are indexed by course, through a generated migration
- [ ] Service tests cover attribution to the right instructor, rounding at the fee boundary, and no courses or sales (no errors, no NaN)
