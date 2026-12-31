# 03 — Time ranges and revenue chart

**Spec:** ../spec.md

**What to build:** An instructor filters revenue to the last 7, 30 or 90 days, or all time, and sees it plotted over time.

**Blocked by:** 01, 02

**Status:** ready-for-agent

- [ ] The range is in the URL and read by the loader
- [ ] The service accepts a range token (7d, 30d, 90d, all) and works out the cutoff itself
- [ ] A sale exactly on the cutoff is included, and a test proves it
- [ ] Tests show each range returning the right subset
- [ ] Revenue over time is charted with Recharts and the shadcn chart component, using the theme's chart colours in light and dark
- [ ] A range with no sales explains itself
