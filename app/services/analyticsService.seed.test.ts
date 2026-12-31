import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "~/db/schema";

// Runs the real seed into a throwaway directory (it writes data.db in the
// working directory), so the funnel is checked against the planted answer.

let dir: string;
let sqlite: Database.Database;
let seededDb: ReturnType<typeof drizzle<typeof schema>>;

vi.mock("~/db", () => ({
  get db() {
    return seededDb;
  },
}));

import { getCourseProgress, listCourses } from "~/services/analyticsService";

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "analytics-seed-"));
  execFileSync(
    path.resolve("node_modules/.bin/tsx"),
    [path.resolve("scripts/seed.ts")],
    { cwd: dir, stdio: "pipe" }
  );
  sqlite = new Database(path.join(dir, "data.db"));
  seededDb = drizzle(sqlite, { schema });
}, 60_000);

afterAll(() => {
  sqlite?.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe("getCourseProgress on the seed", () => {
  it.each([
    ["Introduction to TypeScript", 10, "Generic Constraints"],
    ["Building REST APIs", 13, "JWT Authentication"],
    ["React", 7, "Memoisation Under the Hood"],
  ])(
    "finds the planted cliff in %s entering lesson %i",
    (courseTitle, position, lessonTitle) => {
      const course = listCourses(null).find((c) =>
        c.title.includes(courseTitle)
      )!;
      const lessons = getCourseProgress(null, course.id)!.modules.flatMap(
        (m) => m.lessons
      );

      // The first lesson's drop is students who never started, not a cliff.
      const worst = lessons
        .slice(1)
        .reduce((a, b) => (b.drop > a.drop ? b : a));
      expect(worst.title).toBe(lessonTitle);
      expect(lessons.indexOf(worst)).toBe(position - 1);
      expect(lessons.map((l) => l.reached)).toEqual(
        lessons.map((l) => l.reached).sort((a, b) => b - a)
      );
    }
  );
});
