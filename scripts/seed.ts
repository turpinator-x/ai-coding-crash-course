import Database from "better-sqlite3";
import { count, eq, isNotNull, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import path from "path";
import { fileURLToPath } from "url";
import * as schema from "../app/db/schema";
import {
  UserRole,
  CourseStatus,
  LessonProgressStatus,
  QuestionType,
  TeamMemberRole,
} from "../app/db/schema";
import { calculatePppPrice } from "../app/lib/ppp";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migrationsFolder = path.resolve(__dirname, "../drizzle");

const sqlite = new Database("data.db");
sqlite.pragma("journal_mode = WAL");
sqlite.pragma("foreign_keys = ON");

const db = drizzle(sqlite, { schema });

// ─── Helpers ───

const DAY_MS = 24 * 60 * 60 * 1000;
const seededAt = Date.now();

// Fractions are allowed: daysAgo(0.5) is twelve hours ago.
function daysAgo(n: number): string {
  return new Date(seededAt - n * DAY_MS).toISOString();
}

function countRows(table: SQLiteTable, where?: SQL): number {
  return db.select({ rows: count() }).from(table).where(where).get()!.rows;
}

// ─── Audience Data ───
// The bulk of the students, sales and progress, as data. seed() turns each row
// into users, purchases, enrollments, progress, quiz attempts and watch events.
// Nothing is random, so every run plants the same answers.
//
// PLANTED DROP-OFF CLIFFS
//
// Lesson numbers are course-wide and start at 1. "Stop at" is a student's
// furthest lesson, whether in progress or completed. "Reached" counts students
// whose furthest lesson is this one or later. "Drop" is the number lost
// entering a lesson: reached the previous lesson, but not this one.
//
// Introduction to TypeScript: 5 modules of 3, 4, 4, 5 and 3 lessons
//   Enrolled 27. Never started 1. Finished every lesson 6.
//   CLIFF 1: 9 stop at lesson 8 "Function Types" (module 3, lesson 1), so the
//     largest drop is 9, entering lesson 9 "Generics Basics" (22 -> 13).
//   CLIFF 2: 4 stop at lesson 13 "Type Guards and Narrowing" (module 4,
//     lesson 2), so the next largest drop is 4, entering lesson 14 "Mapped
//     Types" (12 -> 8).
//   Everyone else who quits, 1 at each of lessons 2, 3, 4, 5, 12, 16 and 18.
//   Reached, lessons 1-19:
//     26 26 25 24 23 22 22 22 13 13 13 13 12 8 8 8 7 7 6
//   One student skips lesson 6 but goes on to lesson 12.
//
// Building REST APIs with Node.js: 5 modules of 4, 4, 4, 3 and 5 lessons
//   Enrolled 23. Never started 2. Finished every lesson 5.
//   CLIFF: 8 stop at lesson 12 "Transactions" (module 3, lesson 4), so the
//     largest drop is 8, entering lesson 13 "JWT Authentication" (15 -> 7).
//   Everyone else who quits, 1 at each of lessons 1, 2, 4, 7, 8, 11 and 15.
//   Reached, lessons 1-20:
//     21 20 19 19 18 18 18 17 16 16 16 15 7 7 7 6 6 6 6 6
//   One of the 6 who reach the end skipped lesson 11, so has not finished.
//
// Testing JavaScript Applications: 3 modules of 3, 4 and 3 lessons
//   Enrolled 19. Never started 2. Finished every lesson 6.
//   CLIFF: 7 stop at lesson 3 "Your First Unit Test" (module 1, lesson 3), so
//     the largest drop is 7, entering lesson 4 "Mocking and Module Boundaries"
//     (17 -> 10).
//   Everyone else who quits, 1 at lesson 5, 1 at lesson 6 and 2 at lesson 8.
//   Reached, lessons 1-10: 17 17 17 10 10 9 8 8 6 6
//
// Changing a JOURNEYS row, or the progress of Emma, James, Olivia, Liam or
// Sophia in seed(), changes these numbers.

type CourseKey = "typescript" | "restApis" | "testing";

// Appended after the original students. Countries matter: a seat can only be
// redeemed from the buyer's country.
const LEARNERS: { name: string; country: string }[] = [
  { name: "Hannah Clarke", country: "GB" },
  { name: "Oliver Bennett", country: "GB" },
  { name: "Amelia Foster", country: "GB" },
  { name: "George Hughes", country: "GB" },
  { name: "Isla Morgan", country: "GB" },
  { name: "Aditi Sharma", country: "IN" },
  { name: "Vikram Rao", country: "IN" },
  { name: "Neha Gupta", country: "IN" },
  { name: "Arjun Patel", country: "IN" },
  { name: "Lena Fischer", country: "DE" },
  { name: "Jonas Becker", country: "DE" },
  { name: "Noah Anderson", country: "US" },
  { name: "Ava Robinson", country: "US" },
  { name: "Ethan Brooks", country: "US" },
  { name: "Mia Carter", country: "US" },
  { name: "Lucas Reed", country: "US" },
  { name: "Grace Turner", country: "US" },
  { name: "Henry Cole", country: "US" },
  { name: "Chloe Tremblay", country: "CA" },
  { name: "Jack Murphy", country: "AU" },
  { name: "Ana Souza", country: "BR" },
  { name: "Pedro Lima", country: "BR" },
  { name: "Zofia Kowalska", country: "PL" },
  { name: "Diego Hernandez", country: "MX" },
  { name: "Maria Santos", country: "PH" },
  { name: "Thabo Nkosi", country: "ZA" },
  { name: "Linh Nguyen", country: "VN" },
  { name: "Chidi Okafor", country: "NG" },
  { name: "Fatima Khan", country: "PK" },
  { name: "Wanjiru Kamau", country: "KE" },
  { name: "Sofie Jansen", country: "NL" },
];

// Buy seats for other people. Dana and Aarav never enroll themselves.
const TEAM_BUYERS: { name: string; country: string }[] = [
  { name: "Dana Whitfield", country: "GB" },
  { name: "Aarav Mehta", country: "IN" },
  { name: "Klaus Weber", country: "DE" },
];

// Oldest first, so each team dates from its buyer's first purchase.
const TEAM_SALES = [
  // 5 of 8 seats redeemed
  {
    id: "dana-ts",
    buyer: "Dana Whitfield",
    course: "typescript",
    day: 210,
    seats: 8,
  },
  // Fully redeemed, bought at a PPP price
  {
    id: "aarav-rest",
    buyer: "Aarav Mehta",
    course: "restApis",
    day: 150,
    seats: 4,
  },
  // 3 of 6 seats redeemed, one by the buyer
  {
    id: "klaus-testing",
    buyer: "Klaus Weber",
    course: "testing",
    day: 75,
    seats: 6,
  },
  // 2 of 5 seats redeemed (Olivia and Liam)
  {
    id: "bossy-rest",
    buyer: "Bossy McBossface",
    course: "restApis",
    day: 30,
    seats: 5,
  },
  // No seats redeemed
  {
    id: "bossy-ts",
    buyer: "Bossy McBossface",
    course: "typescript",
    day: 12,
    seats: 3,
  },
  // Inside the last 7 days, 1 of 4 seats redeemed
  {
    id: "dana-testing",
    buyer: "Dana Whitfield",
    course: "testing",
    day: 5,
    seats: 4,
  },
] as const satisfies {
  id: string;
  buyer: string;
  course: CourseKey;
  day: number;
  seats: number;
}[];

type TeamSaleId = (typeof TEAM_SALES)[number]["id"];

type Journey = {
  student: string;
  // Days ago the student enrolled.
  day: number;
  // How many lessons in they got. The last one is left in progress unless it is
  // the final lesson of the course. 0 means enrolled but never started.
  reached: number;
  // Enrolled by redeeming a seat from this sale, instead of buying the course.
  seatFrom?: TeamSaleId;
  // Lesson number passed over. The student carried on to later lessons.
  skipped?: number;
};

const JOURNEYS: Record<CourseKey, Journey[]> = {
  typescript: [
    { student: "Noah Anderson", day: 355, reached: 19 },
    { student: "Ava Robinson", day: 340, reached: 8 },
    { student: "Ethan Brooks", day: 322, reached: 8 },
    { student: "Ana Souza", day: 301, reached: 13 },
    { student: "Chloe Tremblay", day: 284, reached: 19 },
    { student: "Vikram Rao", day: 262, reached: 8 },
    { student: "Mia Carter", day: 240, reached: 5 },
    { student: "Zofia Kowalska", day: 221, reached: 8 },
    { student: "Hannah Clarke", day: 209, reached: 19, seatFrom: "dana-ts" },
    { student: "Oliver Bennett", day: 208, reached: 8, seatFrom: "dana-ts" },
    { student: "Amelia Foster", day: 205, reached: 8, seatFrom: "dana-ts" },
    { student: "George Hughes", day: 200, reached: 13, seatFrom: "dana-ts" },
    { student: "Chidi Okafor", day: 190, reached: 19 },
    { student: "Isla Morgan", day: 180, reached: 0, seatFrom: "dana-ts" },
    { student: "Jack Murphy", day: 166, reached: 13 },
    { student: "Lucas Reed", day: 141, reached: 8 },
    { student: "Grace Turner", day: 118, reached: 12, skipped: 6 },
    { student: "Thabo Nkosi", day: 97, reached: 8 },
    { student: "Diego Hernandez", day: 81, reached: 16 },
    { student: "Sofie Jansen", day: 62, reached: 8 },
    { student: "Linh Nguyen", day: 41, reached: 13 },
    { student: "Henry Cole", day: 19, reached: 19 },
    { student: "Pedro Lima", day: 2.3, reached: 3 },
  ],
  restApis: [
    { student: "Ethan Brooks", day: 292, reached: 12 },
    { student: "Noah Anderson", day: 271, reached: 20, skipped: 11 },
    { student: "Lucas Reed", day: 249, reached: 20 },
    { student: "Ava Robinson", day: 228, reached: 12 },
    { student: "Pedro Lima", day: 203, reached: 12 },
    { student: "Grace Turner", day: 178, reached: 20 },
    { student: "Fatima Khan", day: 156, reached: 12 },
    { student: "Aditi Sharma", day: 149, reached: 20, seatFrom: "aarav-rest" },
    { student: "Vikram Rao", day: 147, reached: 12, seatFrom: "aarav-rest" },
    { student: "Neha Gupta", day: 146, reached: 12, seatFrom: "aarav-rest" },
    { student: "Arjun Patel", day: 139, reached: 0, seatFrom: "aarav-rest" },
    { student: "Maria Santos", day: 131, reached: 15 },
    { student: "Henry Cole", day: 109, reached: 20 },
    { student: "Mia Carter", day: 88, reached: 12 },
    { student: "Wanjiru Kamau", day: 70, reached: 7 },
    { student: "Jack Murphy", day: 52, reached: 20 },
    { student: "Diego Hernandez", day: 38, reached: 12 },
    { student: "Chloe Tremblay", day: 17, reached: 4 },
    { student: "Zofia Kowalska", day: 6, reached: 1 },
    { student: "Thabo Nkosi", day: 1.4, reached: 0 },
  ],
  testing: [
    { student: "Noah Anderson", day: 96, reached: 10 },
    { student: "Grace Turner", day: 93, reached: 10 },
    { student: "Ava Robinson", day: 86, reached: 3 },
    { student: "Lucas Reed", day: 78, reached: 3 },
    { student: "Klaus Weber", day: 74, reached: 10, seatFrom: "klaus-testing" },
    { student: "Lena Fischer", day: 73, reached: 3, seatFrom: "klaus-testing" },
    { student: "Jonas Becker", day: 70, reached: 8, seatFrom: "klaus-testing" },
    { student: "Amelia Foster", day: 66, reached: 10 },
    { student: "Chidi Okafor", day: 58, reached: 3 },
    { student: "Henry Cole", day: 47, reached: 10 },
    { student: "Ana Souza", day: 43, reached: 3 },
    { student: "Sofie Jansen", day: 33, reached: 6 },
    { student: "Ethan Brooks", day: 27, reached: 8 },
    { student: "Maria Santos", day: 22, reached: 3 },
    { student: "Jack Murphy", day: 14, reached: 10 },
    { student: "Linh Nguyen", day: 9, reached: 5 },
    { student: "Fatima Khan", day: 4.6, reached: 3 },
    { student: "Hannah Clarke", day: 4, reached: 0, seatFrom: "dana-testing" },
    { student: "Wanjiru Kamau", day: 0.6, reached: 0 },
  ],
};

// ─── Seed Data ───

async function seed() {
  console.log("Seeding database...");

  // Drop and recreate tables for a clean seed
  sqlite.exec(`
    DROP TABLE IF EXISTS comments;
    DROP TABLE IF EXISTS course_ratings;
    DROP TABLE IF EXISTS video_watch_events;
    DROP TABLE IF EXISTS quiz_answers;
    DROP TABLE IF EXISTS quiz_attempts;
    DROP TABLE IF EXISTS quiz_options;
    DROP TABLE IF EXISTS quiz_questions;
    DROP TABLE IF EXISTS quizzes;
    DROP TABLE IF EXISTS lesson_progress;
    DROP TABLE IF EXISTS coupons;
    DROP TABLE IF EXISTS team_members;
    DROP TABLE IF EXISTS teams;
    DROP TABLE IF EXISTS purchases;
    DROP TABLE IF EXISTS enrollments;
    DROP TABLE IF EXISTS lessons;
    DROP TABLE IF EXISTS modules;
    DROP TABLE IF EXISTS courses;
    DROP TABLE IF EXISTS categories;
    DROP TABLE IF EXISTS users;
    DROP TABLE IF EXISTS __drizzle_migrations;
  `);

  // Create tables using the same Drizzle migrations as the live database
  migrate(db, { migrationsFolder });

  console.log("Tables created.");

  // ─── Users ───
  // The original cast first, then everyone else appended. People are looked up by
  // name, never by array position, so adding students cannot re-point old rows.

  const [admin] = db
    .insert(schema.users)
    .values({
      name: "Alex Rivera",
      email: "alex.rivera@ralph.dev",
      role: UserRole.Admin,
      avatarUrl: "https://api.dicebear.com/9.x/avataaars/svg?seed=alex",
      createdAt: daysAgo(400),
    })
    .returning()
    .all();

  const [instructor1] = db
    .insert(schema.users)
    .values({
      name: "Sarah Chen",
      email: "sarah.chen@ralph.dev",
      role: UserRole.Instructor,
      avatarUrl: "https://api.dicebear.com/9.x/avataaars/svg?seed=sarah",
      bio: "Senior TypeScript engineer with 10 years of experience building large-scale web applications. Previously at Stripe and Vercel. Passionate about type safety and developer tooling.",
      createdAt: daysAgo(390),
    })
    .returning()
    .all();

  const [instructor2] = db
    .insert(schema.users)
    .values({
      name: "Marcus Johnson",
      email: "marcus.johnson@ralph.dev",
      role: UserRole.Instructor,
      avatarUrl: "https://api.dicebear.com/9.x/avataaars/svg?seed=marcus",
      bio: "Full-stack developer and API architect specializing in Node.js and cloud infrastructure. Has built and scaled APIs serving millions of requests daily. Conference speaker and open-source contributor.",
      createdAt: daysAgo(320),
    })
    .returning()
    .all();

  const students = db
    .insert(schema.users)
    .values([
      {
        name: "Emma Wilson",
        email: "emma.wilson@student.dev",
        role: UserRole.Student,
        avatarUrl: "https://api.dicebear.com/9.x/avataaars/svg?seed=emma",
        createdAt: daysAgo(60),
      },
      {
        name: "James Park",
        email: "james.park@student.dev",
        role: UserRole.Student,
        avatarUrl: "https://api.dicebear.com/9.x/avataaars/svg?seed=james",
        createdAt: daysAgo(55),
      },
      {
        name: "Olivia Martinez",
        email: "olivia.martinez@student.dev",
        role: UserRole.Student,
        avatarUrl: "https://api.dicebear.com/9.x/avataaars/svg?seed=olivia",
        createdAt: daysAgo(45),
      },
      {
        name: "Liam Thompson",
        email: "liam.thompson@student.dev",
        role: UserRole.Student,
        avatarUrl: "https://api.dicebear.com/9.x/avataaars/svg?seed=liam",
        createdAt: daysAgo(30),
      },
      {
        name: "Sophia Davis",
        email: "sophia.davis@student.dev",
        role: UserRole.Student,
        avatarUrl: "https://api.dicebear.com/9.x/avataaars/svg?seed=sophia",
        createdAt: daysAgo(20),
      },
    ])
    .returning()
    .all();

  const [bossy] = db
    .insert(schema.users)
    .values({
      name: "Bossy McBossface",
      email: "bossy.mcbossface@student.dev",
      role: UserRole.Student,
      avatarUrl: "https://api.dicebear.com/9.x/avataaars/svg?seed=bossy",
      createdAt: daysAgo(40),
    })
    .returning()
    .all();

  // Owns no courses, so the analytics empty state is reachable.
  db.insert(schema.users)
    .values({
      name: "Priya Nair",
      email: "priya.nair@ralph.dev",
      role: UserRole.Instructor,
      avatarUrl: "https://api.dicebear.com/9.x/avataaars/svg?seed=priya",
      bio: "Data engineer and first-time instructor, currently outlining a course on analytics pipelines.",
      createdAt: daysAgo(20),
    })
    .run();

  // Everyone signs up shortly before the first thing they buy or join.
  function firstActivityDay(name: string): number {
    const days = [
      ...Object.values(JOURNEYS)
        .flat()
        .filter((j) => j.student === name)
        .map((j) => j.day),
      ...TEAM_SALES.filter((t) => t.buyer === name).map((t) => t.day),
    ];
    if (days.length === 0) throw new Error(`${name} has no seeded activity`);
    return Math.max(...days);
  }

  const audience = [...LEARNERS, ...TEAM_BUYERS];
  const appendedStudents = db
    .insert(schema.users)
    .values(
      audience.map(({ name }) => ({
        name,
        email: `${name.toLowerCase().replace(" ", ".")}@student.dev`,
        role: UserRole.Student,
        avatarUrl: `https://api.dicebear.com/9.x/avataaars/svg?seed=${name.split(" ")[0].toLowerCase()}`,
        createdAt: daysAgo(firstActivityDay(name) + 1),
      }))
    )
    .returning()
    .all();

  const studentsByName = new Map(
    [...students, bossy, ...appendedStudents].map((u) => [u.name, u])
  );
  const countryByName = new Map([
    ["Bossy McBossface", "US"],
    ...audience.map((p) => [p.name, p.country] as const),
  ]);

  function studentNamed(name: string) {
    const student = studentsByName.get(name);
    if (!student) throw new Error(`No seeded student named ${name}`);
    return student;
  }

  function countryOf(name: string) {
    const country = countryByName.get(name);
    if (!country) throw new Error(`No seeded country for ${name}`);
    return country;
  }

  const emma = studentNamed("Emma Wilson");
  const james = studentNamed("James Park");
  const olivia = studentNamed("Olivia Martinez");
  const liam = studentNamed("Liam Thompson");
  const sophia = studentNamed("Sophia Davis");

  console.log(`Created ${countRows(schema.users)} users.`);

  // ─── Categories ───

  const categoriesData = db
    .insert(schema.categories)
    .values([
      { name: "Programming", slug: "programming" },
      { name: "Design", slug: "design" },
      { name: "Data Science", slug: "data-science" },
      { name: "DevOps", slug: "devops" },
      { name: "Marketing", slug: "marketing" },
    ])
    .returning()
    .all();

  const catBySlug = Object.fromEntries(categoriesData.map((c) => [c.slug, c]));

  console.log(`Created ${categoriesData.length} categories.`);

  // ─── Course 1: Introduction to TypeScript (Sarah Chen) ───

  const [course1] = db
    .insert(schema.courses)
    .values({
      title: "Introduction to TypeScript",
      slug: "introduction-to-typescript",
      description:
        "Master TypeScript from the ground up. Learn type annotations, interfaces, generics, and advanced patterns that will make your JavaScript code safer and more maintainable. Includes hands-on projects and real-world examples.",
      salesCopy: `## Why TypeScript?

If you've been writing JavaScript and wondering why your code breaks in production with cryptic "undefined is not a function" errors, TypeScript is the answer you've been looking for.

TypeScript adds a powerful type system on top of JavaScript that catches bugs before they ever reach your users. It's not just about finding errors — it's about writing code with confidence, knowing that your editor understands your code as well as you do.

## What You'll Learn

This course takes you from zero TypeScript knowledge to confidently using advanced patterns in real projects. We start with the basics — type annotations, interfaces, and simple generics — and build up to discriminated unions, mapped types, conditional types, and template literal types.

Every concept is taught through practical examples. You won't just learn what a generic is — you'll learn when and why to use one, and how to constrain them for maximum type safety.

### Course Highlights

- **19 lessons** across 5 modules, from setup to advanced patterns
- **Hands-on quizzes** to test your understanding as you go
- **Real-world React examples** showing TypeScript in production code
- **Error handling patterns** using Result types and discriminated unions

## Who Is This Course For?

This course is perfect for JavaScript developers who want to level up their code quality. Whether you're working on a personal project or a large team codebase, TypeScript will make your development experience faster, safer, and more enjoyable.

No prior TypeScript experience required — just a solid understanding of JavaScript fundamentals.

## What Makes This Course Different

Unlike courses that just show you syntax, this course focuses on *thinking in types*. You'll learn to design your types first and let them guide your implementation, catching entire categories of bugs at compile time instead of runtime.

By the end of this course, you'll understand why TypeScript has become the default choice for serious JavaScript development.`,
      instructorId: instructor1.id,
      categoryId: catBySlug["programming"].id,
      status: CourseStatus.Published,
      coverImageUrl: "/images/course-typescript.svg",
      price: 4999,
      createdAt: daysAgo(365),
      updatedAt: daysAgo(10),
    })
    .returning()
    .all();

  // Course 1 modules and lessons
  const c1Modules = [
    {
      title: "Getting Started with TypeScript",
      lessons: [
        {
          title: "What is TypeScript?",
          duration: 8,
          videoUrl: "https://www.youtube.com/watch?v=zQnBQ4tB3ZA",
          githubRepoUrl:
            "https://github.com/total-typescript/ts-intro-what-is-ts",
          content: `## What is TypeScript?

TypeScript is a typed superset of JavaScript that compiles to plain JavaScript. It adds optional static typing and class-based object-oriented programming to the language.

### Why TypeScript?

- Catch errors at compile time instead of runtime
- Better IDE support with autocompletion
- Easier to refactor large codebases
- Self-documenting code through types`,
        },
        {
          title: "Installing and Configuring TypeScript",
          duration: 12,
          videoUrl: "https://www.youtube.com/watch?v=zQnBQ4tB3ZA",
          content: `## Setting Up TypeScript

Let's get TypeScript installed and configured in your development environment.

### Installation

\`\`\`bash
npm install -g typescript
tsc --version
\`\`\`

### tsconfig.json

The \`tsconfig.json\` file configures the TypeScript compiler options for your project.`,
        },
        {
          title: "Your First TypeScript Program",
          duration: 15,
          videoUrl: "https://www.youtube.com/watch?v=zQnBQ4tB3ZA",
          githubRepoUrl:
            "https://github.com/total-typescript/ts-intro-first-program",
          content: `## Hello, TypeScript!

Let's write our first TypeScript program and see the compilation process in action.

\`\`\`typescript
function greet(name: string): string {
  return \\\`Hello, \\\${name}!\\\`;
}

console.log(greet('World'));
\`\`\``,
        },
      ],
    },
    {
      title: "Type System Fundamentals",
      lessons: [
        {
          title: "Primitive Types",
          duration: 10,
          videoUrl: "https://www.youtube.com/watch?v=zQnBQ4tB3ZA",
          content: `## Primitive Types

TypeScript supports the same primitive types as JavaScript, plus a few extras.

- \`string\` — text values
- \`number\` — numeric values (integer and float)
- \`boolean\` — true/false
- \`null\` and \`undefined\`
- \`symbol\` and \`bigint\``,
        },
        {
          title: "Arrays and Tuples",
          duration: 12,
          videoUrl: "https://www.youtube.com/watch?v=zQnBQ4tB3ZA",
          content: `## Arrays and Tuples

Learn how to type arrays and fixed-length tuples in TypeScript.

\`\`\`typescript
const numbers: number[] = [1, 2, 3];
const pair: [string, number] = ['age', 25];
\`\`\``,
        },
        {
          title: "Type Aliases and Interfaces",
          duration: 18,
          videoUrl: "https://www.youtube.com/watch?v=zQnBQ4tB3ZA",
          content: `## Type Aliases vs Interfaces

Both type aliases and interfaces let you define custom types, but they have subtle differences.

### Type Alias

\`\`\`typescript
type User = {
  name: string;
  age: number;
};
\`\`\`

### Interface

\`\`\`typescript
interface User {
  name: string;
  age: number;
}
\`\`\``,
        },
        {
          title: "Union and Intersection Types",
          duration: 14,
          videoUrl: "https://www.youtube.com/watch?v=zQnBQ4tB3ZA",
          content: `## Union and Intersection Types

Combine types in powerful ways using unions (\`|\`) and intersections (\`&\`).

\`\`\`typescript
type StringOrNumber = string | number;
type Named = { name: string };
type Aged = { age: number };
type Person = Named & Aged;
\`\`\``,
        },
      ],
    },
    {
      title: "Functions and Generics",
      lessons: [
        {
          title: "Function Types",
          duration: 11,
          videoUrl: "https://www.youtube.com/watch?v=zQnBQ4tB3ZA",
          content: `## Typing Functions

TypeScript lets you type function parameters, return values, and even the function itself.

\`\`\`typescript
function add(a: number, b: number): number {
  return a + b;
}

const multiply: (a: number, b: number) => number = (a, b) => a * b;
\`\`\``,
        },
        {
          title: "Generics Basics",
          duration: 20,
          videoUrl: "https://www.youtube.com/watch?v=zQnBQ4tB3ZA",
          githubRepoUrl:
            "https://github.com/total-typescript/ts-generics-basics",
          content: `## Introduction to Generics

Generics let you write reusable code that works with multiple types while maintaining type safety.

\`\`\`typescript
function identity<T>(value: T): T {
  return value;
}

const str = identity('hello'); // string
const num = identity(42); // number
\`\`\``,
        },
        {
          title: "Generic Constraints",
          duration: 16,
          videoUrl: "https://www.youtube.com/watch?v=zQnBQ4tB3ZA",
          content: `## Constraining Generics

Use \`extends\` to limit what types a generic can accept.

\`\`\`typescript
function getLength<T extends { length: number }>(item: T): number {
  return item.length;
}

getLength('hello'); // OK
getLength([1, 2, 3]); // OK
// getLength(42); // Error!
\`\`\``,
        },
        {
          title: "Utility Types",
          duration: 15,
          videoUrl: "https://www.youtube.com/watch?v=zQnBQ4tB3ZA",
          content: `## Built-in Utility Types

TypeScript provides several utility types for common type transformations.

- \`Partial<T>\` — makes all properties optional
- \`Required<T>\` — makes all properties required
- \`Pick<T, K>\` — selects specific properties
- \`Omit<T, K>\` — excludes specific properties
- \`Record<K, V>\` — creates an object type with keys K and values V`,
        },
      ],
    },
    {
      title: "Advanced Patterns",
      lessons: [
        {
          title: "Discriminated Unions",
          duration: 14,
          videoUrl: "https://www.youtube.com/watch?v=zQnBQ4tB3ZA",
          content: `## Discriminated Unions

A pattern that combines union types with literal types to create type-safe tagged unions.

\`\`\`typescript
type Shape =
  | { kind: 'circle'; radius: number }
  | { kind: 'rectangle'; width: number; height: number };

function area(shape: Shape): number {
  switch (shape.kind) {
    case 'circle': return Math.PI * shape.radius ** 2;
    case 'rectangle': return shape.width * shape.height;
  }
}
\`\`\``,
        },
        {
          title: "Type Guards and Narrowing",
          duration: 13,
          videoUrl: "https://www.youtube.com/watch?v=zQnBQ4tB3ZA",
          content: `## Type Guards

Type guards are expressions that narrow a type within a conditional block.

\`\`\`typescript
function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function process(value: string | number) {
  if (isString(value)) {
    console.log(value.toUpperCase()); // string
  } else {
    console.log(value.toFixed(2)); // number
  }
}
\`\`\``,
        },
        {
          title: "Mapped Types",
          duration: 17,
          videoUrl: "https://www.youtube.com/watch?v=zQnBQ4tB3ZA",
          content: `## Mapped Types

Create new types by transforming each property of an existing type.

\`\`\`typescript
type Readonly<T> = {
  readonly [K in keyof T]: T[K];
};

type Optional<T> = {
  [K in keyof T]?: T[K];
};
\`\`\``,
        },
        {
          title: "Conditional Types",
          duration: 19,
          videoUrl: "https://www.youtube.com/watch?v=zQnBQ4tB3ZA",
          content: `## Conditional Types

Types that depend on a condition, similar to ternary expressions but at the type level.

\`\`\`typescript
type IsString<T> = T extends string ? true : false;

type A = IsString<'hello'>; // true
type B = IsString<42>; // false
\`\`\``,
        },
        {
          title: "Template Literal Types",
          duration: 10,
          videoUrl: "https://www.youtube.com/watch?v=zQnBQ4tB3ZA",
          content: `## Template Literal Types

Construct string types using template literal syntax.

\`\`\`typescript
type Color = 'red' | 'blue' | 'green';
type CSSProperty = \\\`color-\\\${Color}\\\`;
// 'color-red' | 'color-blue' | 'color-green'
\`\`\``,
        },
      ],
    },
    {
      title: "Real-World TypeScript",
      lessons: [
        {
          title: "TypeScript with React",
          duration: 22,
          videoUrl: "https://www.youtube.com/watch?v=zQnBQ4tB3ZA",
          githubRepoUrl:
            "https://github.com/total-typescript/ts-react-examples",
          content: `## TypeScript + React

Learn how to use TypeScript effectively in React applications.

\`\`\`typescript
interface ButtonProps {
  label: string;
  onClick: () => void;
  variant?: 'primary' | 'secondary';
}

function Button({ label, onClick, variant = 'primary' }: ButtonProps) {
  return <button onClick={onClick} className={variant}>{label}</button>;
}
\`\`\``,
        },
        {
          title: "Error Handling Patterns",
          duration: 14,
          videoUrl: "https://www.youtube.com/watch?v=zQnBQ4tB3ZA",
          content: `## Error Handling in TypeScript

Strategies for handling errors in a type-safe way.

\`\`\`typescript
type Result<T, E = Error> =
  | { ok: true; value: T }
  | { ok: false; error: E };

function divide(a: number, b: number): Result<number> {
  if (b === 0) return { ok: false, error: new Error('Division by zero') };
  return { ok: true, value: a / b };
}
\`\`\``,
        },
        {
          title: "Course Wrap-Up and Next Steps",
          duration: 8,
          content: `## Congratulations!

You've completed the Introduction to TypeScript course. Here's what we covered:

- TypeScript fundamentals and type system
- Functions, generics, and utility types
- Advanced patterns like discriminated unions and mapped types
- Real-world usage with React

### Next Steps

Practice by converting an existing JavaScript project to TypeScript. Start with strict mode enabled and work through the errors one by one.`,
        },
      ],
    },
  ];

  const course1LessonIds: number[] = [];

  for (let mi = 0; mi < c1Modules.length; mi++) {
    const modData = c1Modules[mi];
    const [mod] = db
      .insert(schema.modules)
      .values({
        courseId: course1.id,
        title: modData.title,
        position: mi + 1,
        createdAt: daysAgo(365 - mi),
      })
      .returning()
      .all();

    for (let li = 0; li < modData.lessons.length; li++) {
      const lessonData = modData.lessons[li];
      const [lesson] = db
        .insert(schema.lessons)
        .values({
          moduleId: mod.id,
          title: lessonData.title,
          content: lessonData.content,
          videoUrl: lessonData.videoUrl ?? null,
          githubRepoUrl:
            ("githubRepoUrl" in lessonData ? lessonData.githubRepoUrl : null) ??
            null,
          position: li + 1,
          durationMinutes: lessonData.duration,
          createdAt: daysAgo(365 - mi),
        })
        .returning()
        .all();
      course1LessonIds.push(lesson.id);
    }
  }

  console.log(
    `Created course "${course1.title}" with ${c1Modules.length} modules and ${course1LessonIds.length} lessons.`
  );

  // ─── Course 2: Building REST APIs with Node.js (Marcus Johnson) ───

  const [course2] = db
    .insert(schema.courses)
    .values({
      title: "Building REST APIs with Node.js",
      slug: "building-rest-apis-with-nodejs",
      description:
        "Learn to build production-ready REST APIs using Node.js and Express. Covers routing, middleware, authentication, database integration, error handling, testing, and deployment best practices.",
      salesCopy: `## Build APIs That Actually Work in Production

Most API tutorials teach you how to return JSON from an endpoint. This course teaches you how to build APIs that handle real traffic, real users, and real problems — the kind you'll face on the job.

From your first Express route to deploying a production-ready API, you'll learn every layer of the stack: routing, middleware, validation, authentication, database integration, testing, and deployment.

## What You'll Build

Throughout this course, you'll build a complete REST API from scratch. Not a toy project — a properly structured API with authentication, input validation, error handling, pagination, and tests.

### Topics Covered

- **Express fundamentals** — routing, middleware chains, request/response lifecycle
- **Input validation with Zod** — never trust user input, validate everything
- **Database integration** — Drizzle ORM with SQLite, CRUD operations, transactions
- **JWT authentication** — secure your endpoints with industry-standard tokens
- **Security hardening** — rate limiting, CORS, security headers with Helmet
- **Testing** — unit tests with Vitest, integration tests with Supertest
- **Deployment** — environment config, process management, CI/CD basics

## Who Should Take This Course?

This course is designed for developers who know JavaScript and want to build backend services. If you've built frontends but never created your own API, this is the perfect next step.

You should be comfortable with JavaScript basics — functions, async/await, and working with objects. No backend experience required.

## Why Node.js for APIs?

Node.js lets you use the same language on both frontend and backend. Its non-blocking I/O model handles concurrent requests efficiently, and the npm ecosystem gives you battle-tested libraries for every common backend task.

Express is the most widely-used Node.js web framework for a reason — it's minimal, flexible, and has a massive community. The patterns you learn here will transfer to any Node.js framework.

## 20 Lessons, 5 Modules, Zero Fluff

Every lesson is focused and practical. No 45-minute lectures where 40 minutes are filler. Each lesson teaches one concept, shows you how to implement it, and moves on.`,
      instructorId: instructor2.id,
      categoryId: catBySlug["programming"].id,
      status: CourseStatus.Published,
      coverImageUrl: "/images/course-nodejs.svg",
      price: 5999,
      createdAt: daysAgo(300),
      updatedAt: daysAgo(5),
    })
    .returning()
    .all();

  const c2Modules = [
    {
      title: "API Fundamentals",
      lessons: [
        {
          title: "What is a REST API?",
          duration: 10,
          videoUrl: "https://www.youtube.com/watch?v=lsMQRaeKNDk",
          content: `## REST API Fundamentals

REST (Representational State Transfer) is an architectural style for designing networked applications. RESTful APIs use HTTP methods to perform CRUD operations on resources.

### Key Principles

- Stateless communication
- Resource-based URLs
- Standard HTTP methods (GET, POST, PUT, DELETE)
- JSON as the data format`,
        },
        {
          title: "Setting Up Express",
          duration: 15,
          videoUrl: "https://www.youtube.com/watch?v=lsMQRaeKNDk",
          githubRepoUrl:
            "https://github.com/total-typescript/rest-api-express-setup",
          content: `## Express.js Setup

Express is the most popular Node.js web framework for building APIs.

\`\`\`javascript
import express from 'express';

const app = express();
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.listen(3000, () => console.log('Server running on port 3000'));
\`\`\``,
        },
        {
          title: "HTTP Methods and Status Codes",
          duration: 12,
          videoUrl: "https://www.youtube.com/watch?v=lsMQRaeKNDk",
          content: `## HTTP Methods

- **GET** — Retrieve resources (200 OK)
- **POST** — Create resources (201 Created)
- **PUT** — Update resources (200 OK)
- **DELETE** — Remove resources (204 No Content)

### Common Status Codes

- 200 OK, 201 Created, 204 No Content
- 400 Bad Request, 401 Unauthorized, 404 Not Found
- 500 Internal Server Error`,
        },
        {
          title: "Request and Response Objects",
          duration: 14,
          videoUrl: "https://www.youtube.com/watch?v=lsMQRaeKNDk",
          content: `## Working with Request & Response

Express provides rich request and response objects for handling HTTP communication.

\`\`\`javascript
app.post('/api/users', (req, res) => {
  const { name, email } = req.body;
  // ... create user
  res.status(201).json({ id: 1, name, email });
});
\`\`\``,
        },
      ],
    },
    {
      title: "Routing and Middleware",
      lessons: [
        {
          title: "Express Router",
          duration: 13,
          videoUrl: "https://www.youtube.com/watch?v=lsMQRaeKNDk",
          content: `## Organizing Routes

Use Express Router to organize your API endpoints into logical groups.

\`\`\`javascript
import { Router } from 'express';

const userRouter = Router();
userRouter.get('/', getUsers);
userRouter.get('/:id', getUserById);
userRouter.post('/', createUser);

app.use('/api/users', userRouter);
\`\`\``,
        },
        {
          title: "Custom Middleware",
          duration: 16,
          videoUrl: "https://www.youtube.com/watch?v=lsMQRaeKNDk",
          content: `## Middleware in Express

Middleware functions have access to the request, response, and next function in the request-response cycle.

\`\`\`javascript
function logger(req, res, next) {
  console.log(\\\`\\\${req.method} \\\${req.url}\\\`);
  next();
}

function authenticate(req, res, next) {
  const token = req.headers.authorization;
  if (!token) return res.status(401).json({ error: 'Unauthorized' });
  next();
}
\`\`\``,
        },
        {
          title: "Error Handling Middleware",
          duration: 11,
          videoUrl: "https://www.youtube.com/watch?v=lsMQRaeKNDk",
          content: `## Centralized Error Handling

Express supports error-handling middleware with four parameters.

\`\`\`javascript
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(err.status || 500).json({
    error: err.message || 'Internal Server Error'
  });
});
\`\`\``,
        },
        {
          title: "Validation with Zod",
          duration: 18,
          videoUrl: "https://www.youtube.com/watch?v=lsMQRaeKNDk",
          content: `## Request Validation

Use Zod to validate request bodies, query parameters, and URL parameters.

\`\`\`javascript
import { z } from 'zod';

const CreateUserSchema = z.object({
  name: z.string().min(1),
  email: z.string().email(),
  age: z.number().int().positive().optional()
});

app.post('/api/users', (req, res) => {
  const result = CreateUserSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json(result.error);
  // ... create user with result.data
});
\`\`\``,
        },
      ],
    },
    {
      title: "Database Integration",
      lessons: [
        {
          title: "Connecting to a Database",
          duration: 14,
          videoUrl: "https://www.youtube.com/watch?v=lsMQRaeKNDk",
          content: `## Database Setup

Learn how to connect your API to a database using an ORM.

\`\`\`javascript
import { drizzle } from 'drizzle-orm/better-sqlite3';
import Database from 'better-sqlite3';

const sqlite = new Database('app.db');
const db = drizzle(sqlite);
\`\`\``,
        },
        {
          title: "CRUD Operations",
          duration: 20,
          videoUrl: "https://www.youtube.com/watch?v=lsMQRaeKNDk",
          githubRepoUrl:
            "https://github.com/total-typescript/rest-api-crud-operations",
          content: `## Building CRUD Endpoints

Implement Create, Read, Update, Delete operations for your API resources.

\`\`\`javascript
// Create
app.post('/api/posts', async (req, res) => {
  const post = await db.insert(posts).values(req.body).returning();
  res.status(201).json(post);
});

// Read
app.get('/api/posts/:id', async (req, res) => {
  const post = await db.select().from(posts).where(eq(posts.id, req.params.id));
  if (!post) return res.status(404).json({ error: 'Not found' });
  res.json(post);
});
\`\`\``,
        },
        {
          title: "Pagination and Filtering",
          duration: 15,
          videoUrl: "https://www.youtube.com/watch?v=lsMQRaeKNDk",
          content: `## Pagination

Implement cursor-based and offset-based pagination for list endpoints.

\`\`\`javascript
app.get('/api/posts', async (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 10;
  const offset = (page - 1) * limit;

  const results = await db.select().from(posts)
    .limit(limit).offset(offset);
  res.json({ data: results, page, limit });
});
\`\`\``,
        },
        {
          title: "Transactions",
          duration: 12,
          videoUrl: "https://www.youtube.com/watch?v=lsMQRaeKNDk",
          content: `## Database Transactions

Use transactions to ensure data consistency when multiple operations must succeed or fail together.

\`\`\`javascript
await db.transaction(async (tx) => {
  const [order] = await tx.insert(orders).values({ userId, total }).returning();
  for (const item of items) {
    await tx.insert(orderItems).values({ orderId: order.id, ...item });
  }
});
\`\`\``,
        },
      ],
    },
    {
      title: "Authentication and Security",
      lessons: [
        {
          title: "JWT Authentication",
          duration: 22,
          videoUrl: "https://www.youtube.com/watch?v=lsMQRaeKNDk",
          content: `## JSON Web Tokens

Implement JWT-based authentication for your API.

\`\`\`javascript
import jwt from 'jsonwebtoken';

app.post('/api/login', async (req, res) => {
  const user = await findUser(req.body.email);
  const token = jwt.sign({ userId: user.id }, process.env.JWT_SECRET, {
    expiresIn: '7d'
  });
  res.json({ token });
});
\`\`\``,
        },
        {
          title: "Rate Limiting",
          duration: 10,
          videoUrl: "https://www.youtube.com/watch?v=lsMQRaeKNDk",
          content: `## Rate Limiting

Protect your API from abuse by limiting the number of requests per client.

\`\`\`javascript
import rateLimit from 'express-rate-limit';

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100 // limit each IP to 100 requests per window
});

app.use('/api/', limiter);
\`\`\``,
        },
        {
          title: "CORS and Security Headers",
          duration: 11,
          videoUrl: "https://www.youtube.com/watch?v=lsMQRaeKNDk",
          content: `## CORS Configuration

Configure Cross-Origin Resource Sharing for your API.

\`\`\`javascript
import cors from 'cors';
import helmet from 'helmet';

app.use(cors({ origin: 'https://yourapp.com' }));
app.use(helmet());
\`\`\``,
        },
      ],
    },
    {
      title: "Testing and Deployment",
      lessons: [
        {
          title: "Unit Testing API Routes",
          duration: 18,
          videoUrl: "https://www.youtube.com/watch?v=lsMQRaeKNDk",
          content: `## Testing with Vitest and Supertest

Write tests for your API endpoints using Vitest and Supertest.

\`\`\`javascript
import { describe, it, expect } from 'vitest';
import request from 'supertest';
import app from '../app';

describe('GET /api/users', () => {
  it('returns a list of users', async () => {
    const res = await request(app).get('/api/users');
    expect(res.status).toBe(200);
    expect(res.body).toBeInstanceOf(Array);
  });
});
\`\`\``,
        },
        {
          title: "Integration Testing",
          duration: 16,
          videoUrl: "https://www.youtube.com/watch?v=lsMQRaeKNDk",
          content: `## Integration Tests

Test complete request flows including database interactions.

\`\`\`javascript
describe('User CRUD', () => {
  it('creates and retrieves a user', async () => {
    const createRes = await request(app)
      .post('/api/users')
      .send({ name: 'Test', email: 'test@test.com' });
    expect(createRes.status).toBe(201);

    const getRes = await request(app)
      .get(\\\`/api/users/\\\${createRes.body.id}\\\`);
    expect(getRes.body.name).toBe('Test');
  });
});
\`\`\``,
        },
        {
          title: "Environment Variables and Config",
          duration: 9,
          videoUrl: "https://www.youtube.com/watch?v=lsMQRaeKNDk",
          content: `## Configuration Management

Manage environment-specific settings with environment variables.

\`\`\`javascript
const config = {
  port: process.env.PORT || 3000,
  dbUrl: process.env.DATABASE_URL || 'sqlite:app.db',
  jwtSecret: process.env.JWT_SECRET || 'dev-secret'
};
\`\`\``,
        },
        {
          title: "Deploying Your API",
          duration: 14,
          videoUrl: "https://www.youtube.com/watch?v=lsMQRaeKNDk",
          content: `## Deployment

Deploy your Node.js API to production. We'll cover various hosting options and best practices.

### Deployment Checklist

- Set NODE_ENV=production
- Use a process manager (PM2)
- Set up logging and monitoring
- Configure HTTPS
- Set up CI/CD pipeline`,
        },
        {
          title: "Course Wrap-Up",
          duration: 7,
          content: `## Congratulations!

You've completed the Building REST APIs course. You now have the skills to build, test, and deploy production-ready APIs with Node.js.

### Key Takeaways

- RESTful design principles
- Express routing and middleware
- Database integration and transactions
- Authentication and security
- Testing and deployment`,
        },
      ],
    },
  ];

  const course2LessonIds: number[] = [];

  for (let mi = 0; mi < c2Modules.length; mi++) {
    const modData = c2Modules[mi];
    const [mod] = db
      .insert(schema.modules)
      .values({
        courseId: course2.id,
        title: modData.title,
        position: mi + 1,
        createdAt: daysAgo(300 - mi),
      })
      .returning()
      .all();

    for (let li = 0; li < modData.lessons.length; li++) {
      const lessonData = modData.lessons[li];
      const [lesson] = db
        .insert(schema.lessons)
        .values({
          moduleId: mod.id,
          title: lessonData.title,
          content: lessonData.content,
          videoUrl: lessonData.videoUrl ?? null,
          githubRepoUrl:
            ("githubRepoUrl" in lessonData ? lessonData.githubRepoUrl : null) ??
            null,
          position: li + 1,
          durationMinutes: lessonData.duration,
          createdAt: daysAgo(300 - mi),
        })
        .returning()
        .all();
      course2LessonIds.push(lesson.id);
    }
  }

  console.log(
    `Created course "${course2.title}" with ${c2Modules.length} modules and ${course2LessonIds.length} lessons.`
  );

  // ─── Courses 3-5 ───

  function insertCurriculum(
    courseId: number,
    createdDaysAgo: number,
    curriculum: {
      title: string;
      lessons: { title: string; duration: number | null; summary: string }[];
    }[]
  ): number[] {
    const lessonIds: number[] = [];
    curriculum.forEach((modData, mi) => {
      const mod = db
        .insert(schema.modules)
        .values({
          courseId,
          title: modData.title,
          position: mi + 1,
          createdAt: daysAgo(createdDaysAgo),
        })
        .returning()
        .get();
      modData.lessons.forEach((lessonData, li) => {
        const lesson = db
          .insert(schema.lessons)
          .values({
            moduleId: mod.id,
            title: lessonData.title,
            content: `## ${lessonData.title}\n\n${lessonData.summary}`,
            videoUrl: "https://www.youtube.com/watch?v=lsMQRaeKNDk",
            position: li + 1,
            durationMinutes: lessonData.duration,
            createdAt: daysAgo(createdDaysAgo),
          })
          .returning()
          .get();
        lessonIds.push(lesson.id);
      });
    });
    return lessonIds;
  }

  // Sarah's second course. PPP is off, so buyers in discounted regions still pay
  // full price: country alone does not prove a discount.
  const course3 = db
    .insert(schema.courses)
    .values({
      title: "Testing JavaScript Applications",
      slug: "testing-javascript-applications",
      description:
        "Write tests you trust. Covers unit tests, module boundaries, async code, databases, React components and end-to-end tests, and how to run them all in CI.",
      salesCopy: `## Ship Without Holding Your Breath

A good test suite lets you change code on a Friday afternoon. This course teaches you to write tests that catch real bugs and survive refactoring.

## What You'll Learn

- **Unit tests** that describe behaviour instead of implementation
- **Module boundaries**, and what is worth faking
- **Database, component and end-to-end tests** that stay fast
- **CI** that tells you what broke`,
      instructorId: instructor1.id,
      categoryId: catBySlug["programming"].id,
      status: CourseStatus.Published,
      coverImageUrl: "/images/course-typescript.svg",
      price: 7900,
      pppEnabled: false,
      createdAt: daysAgo(100),
      updatedAt: daysAgo(15),
    })
    .returning()
    .get();

  const course3LessonIds = insertCurriculum(course3.id, 100, [
    {
      title: "Foundations",
      lessons: [
        {
          title: "Why Test at All?",
          duration: 6,
          summary: "What tests buy you, and what they cost.",
        },
        {
          title: "Choosing a Test Runner",
          duration: 9,
          summary: "Set up Vitest and run it in watch mode.",
        },
        {
          title: "Your First Unit Test",
          duration: 12,
          summary: "Arrange, act, assert on a pure function.",
        },
      ],
    },
    {
      title: "Working with Real Code",
      lessons: [
        {
          title: "Mocking and Module Boundaries",
          duration: 24,
          summary: "Decide what to replace, and replace it at the edge.",
        },
        {
          title: "Testing Async Code",
          duration: 14,
          summary: "Promises, timers and tests that never hang.",
        },
        {
          title: "Fakes, Stubs and Spies",
          // Nullable in the schema, so one lesson leaves it out.
          duration: null,
          summary: "Three kinds of stand-in, and when each one helps.",
        },
        {
          title: "Testing with a Database",
          duration: 17,
          summary: "A fresh in-memory database for every test.",
        },
      ],
    },
    {
      title: "Confidence at Scale",
      lessons: [
        {
          title: "Testing React Components",
          duration: 18,
          summary: "Test what the user sees, not component state.",
        },
        {
          title: "End-to-End Tests with Playwright",
          duration: 21,
          summary: "Cover the few flows that must never break.",
        },
        {
          title: "Running Tests in CI",
          duration: 10,
          summary: "Fast feedback on every pull request.",
        },
      ],
    },
  ]);

  // Published, but nobody has bought it: every sales panel is empty.
  const course4 = db
    .insert(schema.courses)
    .values({
      title: "GraphQL for REST Developers",
      slug: "graphql-for-rest-developers",
      description:
        "Already comfortable with REST? Learn where GraphQL fits, how to design a schema, and how to avoid the N+1 query trap.",
      salesCopy: `## GraphQL, From Where You Already Are

Map what you know about REST onto GraphQL, then learn the parts that have no equivalent.

- **Schema design** driven by what clients need
- **Resolvers** and the N+1 problem
- **When not to use it**`,
      instructorId: instructor2.id,
      categoryId: catBySlug["programming"].id,
      status: CourseStatus.Published,
      coverImageUrl: "/images/course-nodejs.svg",
      price: 6900,
      createdAt: daysAgo(45),
      updatedAt: daysAgo(40),
    })
    .returning()
    .get();

  insertCurriculum(course4.id, 45, [
    {
      title: "Thinking in Graphs",
      lessons: [
        {
          title: "REST and GraphQL Side by Side",
          duration: 11,
          summary: "The same feature, built both ways.",
        },
        {
          title: "Designing a Schema",
          duration: 16,
          summary: "Types, queries and mutations.",
        },
      ],
    },
    {
      title: "Building the Server",
      lessons: [
        {
          title: "Writing Resolvers",
          duration: 15,
          summary: "Connect the schema to your data.",
        },
        {
          title: "Solving N+1 with DataLoader",
          duration: 19,
          summary: "Batch and cache lookups per request.",
        },
      ],
    },
  ]);

  const course5 = db
    .insert(schema.courses)
    .values({
      title: "Containers for JavaScript Developers",
      slug: "containers-for-javascript-developers",
      description:
        "Package, run and ship Node.js applications with containers. Work in progress.",
      salesCopy: `## It Works on Every Machine

Learn enough about containers to package a Node.js app and run it anywhere.`,
      instructorId: instructor1.id,
      categoryId: catBySlug["devops"].id,
      status: CourseStatus.Draft,
      price: 5500,
      createdAt: daysAgo(11),
      updatedAt: daysAgo(2),
    })
    .returning()
    .get();

  insertCurriculum(course5.id, 11, [
    {
      title: "First Containers",
      lessons: [
        {
          title: "What Is a Container?",
          duration: 9,
          summary: "Processes, images and isolation.",
        },
        {
          title: "Writing a Dockerfile",
          duration: 14,
          summary: "Small, cacheable layers for a Node.js app.",
        },
      ],
    },
  ]);

  for (const course of [course3, course4, course5]) {
    console.log(`Created course "${course.title}" (${course.status}).`);
  }

  const catalogue = {
    typescript: { course: course1, lessonIds: course1LessonIds },
    restApis: { course: course2, lessonIds: course2LessonIds },
    testing: { course: course3, lessonIds: course3LessonIds },
  };

  // ─── Quizzes ───
  // Add quizzes to some lessons in both courses

  // Quiz 1: TypeScript Basics Quiz (attached to "Your First TypeScript Program", lesson 3 of course 1)
  const [quiz1] = db
    .insert(schema.quizzes)
    .values({
      lessonId: course1LessonIds[2], // "Your First TypeScript Program"
      title: "TypeScript Basics Quiz",
      passingScore: 0.7,
    })
    .returning()
    .all();

  const quiz1Questions = [
    {
      text: "What does TypeScript compile to?",
      type: QuestionType.MultipleChoice,
      options: [
        { text: "JavaScript", correct: true },
        { text: "WebAssembly", correct: false },
        { text: "Java bytecode", correct: false },
        { text: "Machine code", correct: false },
      ],
    },
    {
      text: "TypeScript is a superset of JavaScript.",
      type: QuestionType.TrueFalse,
      options: [
        { text: "True", correct: true },
        { text: "False", correct: false },
      ],
    },
    {
      text: "Which file configures the TypeScript compiler?",
      type: QuestionType.MultipleChoice,
      options: [
        { text: "tsconfig.json", correct: true },
        { text: "package.json", correct: false },
        { text: "typescript.config.js", correct: false },
        { text: ".tsrc", correct: false },
      ],
    },
  ];

  const quiz1OptionIds: {
    questionId: number;
    optionId: number;
    correct: boolean;
  }[] = [];

  for (let qi = 0; qi < quiz1Questions.length; qi++) {
    const q = quiz1Questions[qi];
    const [question] = db
      .insert(schema.quizQuestions)
      .values({
        quizId: quiz1.id,
        questionText: q.text,
        questionType: q.type,
        position: qi + 1,
      })
      .returning()
      .all();

    for (const opt of q.options) {
      const [option] = db
        .insert(schema.quizOptions)
        .values({
          questionId: question.id,
          optionText: opt.text,
          isCorrect: opt.correct,
        })
        .returning()
        .all();
      quiz1OptionIds.push({
        questionId: question.id,
        optionId: option.id,
        correct: opt.correct,
      });
    }
  }

  // Quiz 2: Generics Quiz (attached to "Generics Basics", lesson index 8 in course 1)
  const [quiz2] = db
    .insert(schema.quizzes)
    .values({
      lessonId: course1LessonIds[8], // "Generics Basics" (module 3, lesson 2)
      title: "Generics Knowledge Check",
      passingScore: 0.6,
    })
    .returning()
    .all();

  const quiz2Questions = [
    {
      text: "What is the primary benefit of generics?",
      type: QuestionType.MultipleChoice,
      options: [
        { text: "Code reusability with type safety", correct: true },
        { text: "Faster execution speed", correct: false },
        { text: "Smaller bundle size", correct: false },
        { text: "Better error messages", correct: false },
      ],
    },
    {
      text: "Generic type parameters can be constrained using the 'extends' keyword.",
      type: QuestionType.TrueFalse,
      options: [
        { text: "True", correct: true },
        { text: "False", correct: false },
      ],
    },
  ];

  const quiz2OptionIds: {
    questionId: number;
    optionId: number;
    correct: boolean;
  }[] = [];

  for (let qi = 0; qi < quiz2Questions.length; qi++) {
    const q = quiz2Questions[qi];
    const [question] = db
      .insert(schema.quizQuestions)
      .values({
        quizId: quiz2.id,
        questionText: q.text,
        questionType: q.type,
        position: qi + 1,
      })
      .returning()
      .all();

    for (const opt of q.options) {
      const [option] = db
        .insert(schema.quizOptions)
        .values({
          questionId: question.id,
          optionText: opt.text,
          isCorrect: opt.correct,
        })
        .returning()
        .all();
      quiz2OptionIds.push({
        questionId: question.id,
        optionId: option.id,
        correct: opt.correct,
      });
    }
  }

  // Quiz 3: REST API Basics (attached to "HTTP Methods and Status Codes", lesson index 2 in course 2)
  const [quiz3] = db
    .insert(schema.quizzes)
    .values({
      lessonId: course2LessonIds[2], // "HTTP Methods and Status Codes"
      title: "HTTP Methods Quiz",
      passingScore: 0.7,
    })
    .returning()
    .all();

  const quiz3Questions = [
    {
      text: "Which HTTP method is used to create a new resource?",
      type: QuestionType.MultipleChoice,
      options: [
        { text: "POST", correct: true },
        { text: "GET", correct: false },
        { text: "PUT", correct: false },
        { text: "PATCH", correct: false },
      ],
    },
    {
      text: "A 404 status code means the server encountered an internal error.",
      type: QuestionType.TrueFalse,
      options: [
        { text: "True", correct: false },
        { text: "False", correct: true },
      ],
    },
    {
      text: "Which status code indicates successful resource creation?",
      type: QuestionType.MultipleChoice,
      options: [
        { text: "201 Created", correct: true },
        { text: "200 OK", correct: false },
        { text: "204 No Content", correct: false },
        { text: "202 Accepted", correct: false },
      ],
    },
  ];

  const quiz3OptionIds: {
    questionId: number;
    optionId: number;
    correct: boolean;
  }[] = [];

  for (let qi = 0; qi < quiz3Questions.length; qi++) {
    const q = quiz3Questions[qi];
    const [question] = db
      .insert(schema.quizQuestions)
      .values({
        quizId: quiz3.id,
        questionText: q.text,
        questionType: q.type,
        position: qi + 1,
      })
      .returning()
      .all();

    for (const opt of q.options) {
      const [option] = db
        .insert(schema.quizOptions)
        .values({
          questionId: question.id,
          optionText: opt.text,
          isCorrect: opt.correct,
        })
        .returning()
        .all();
      quiz3OptionIds.push({
        questionId: question.id,
        optionId: option.id,
        correct: opt.correct,
      });
    }
  }

  console.log(`Created ${countRows(schema.quizzes)} quizzes.`);

  // ─── Enrollments ───
  // The original cast. Everyone else is enrolled from JOURNEYS further down.
  // - Emma: enrolled in both courses (nearly complete in course 1, mid-way in course 2)
  // - James: enrolled in course 1 only (completed)
  // - Olivia: enrolled in both courses (just started course 1, mid-way in course 2)
  // - Liam: enrolled in course 2 only (just started, abandoned)
  // - Sophia: enrolled in course 1 only (recently enrolled, barely started)

  db.insert(schema.enrollments)
    .values([
      { userId: emma.id, courseId: course1.id, enrolledAt: daysAgo(50) },
      { userId: emma.id, courseId: course2.id, enrolledAt: daysAgo(40) },
      {
        userId: james.id,
        courseId: course1.id,
        enrolledAt: daysAgo(45),
        completedAt: daysAgo(10),
      },
      { userId: olivia.id, courseId: course1.id, enrolledAt: daysAgo(35) },
      { userId: olivia.id, courseId: course2.id, enrolledAt: daysAgo(30) },
      { userId: liam.id, courseId: course2.id, enrolledAt: daysAgo(25) },
      { userId: sophia.id, courseId: course1.id, enrolledAt: daysAgo(15) },
    ])
    .run();

  // ─── Course Ratings ───
  // Star ratings from enrolled students only. Not everyone rates.

  db.insert(schema.courseRatings)
    .values([
      {
        userId: emma.id,
        courseId: course1.id,
        rating: 5,
        createdAt: daysAgo(20),
        updatedAt: daysAgo(20),
      },
      {
        userId: james.id,
        courseId: course1.id,
        rating: 5,
        createdAt: daysAgo(9),
        updatedAt: daysAgo(9),
      },
      {
        userId: olivia.id,
        courseId: course1.id,
        rating: 4,
        createdAt: daysAgo(18),
        updatedAt: daysAgo(18),
      },
      {
        userId: sophia.id,
        courseId: course1.id,
        rating: 3,
        createdAt: daysAgo(5),
        updatedAt: daysAgo(5),
      },
      {
        userId: emma.id,
        courseId: course2.id,
        rating: 4,
        createdAt: daysAgo(12),
        updatedAt: daysAgo(12),
      },
      {
        userId: liam.id,
        courseId: course2.id,
        rating: 5,
        createdAt: daysAgo(8),
        updatedAt: daysAgo(8),
      },
    ])
    .run();

  const moreRatings: [CourseKey, string, number, number][] = [
    // course, student, stars, days ago
    ["typescript", "Noah Anderson", 5, 320],
    ["typescript", "Ava Robinson", 2, 315],
    ["typescript", "Chloe Tremblay", 4, 240],
    ["typescript", "Hannah Clarke", 5, 170],
    ["typescript", "Chidi Okafor", 5, 155],
    ["typescript", "Jack Murphy", 4, 140],
    ["restApis", "Noah Anderson", 5, 235],
    ["restApis", "Lucas Reed", 4, 210],
    ["restApis", "Grace Turner", 4, 144],
    ["restApis", "Fatima Khan", 2, 130],
    ["restApis", "Neha Gupta", 3, 120],
    ["testing", "Ava Robinson", 3, 80],
    ["testing", "Klaus Weber", 5, 55],
    ["testing", "Henry Cole", 4, 28],
    ["testing", "Fatima Khan", 4, 2],
  ];
  db.insert(schema.courseRatings)
    .values(
      moreRatings.map(([key, name, rating, day]) => ({
        userId: studentNamed(name).id,
        courseId: catalogue[key].course.id,
        rating,
        createdAt: daysAgo(day),
        updatedAt: daysAgo(day),
      }))
    )
    .run();

  console.log(`Created ${countRows(schema.courseRatings)} course ratings.`);

  // ─── Lesson Comments ───
  // Covers every state the Q&A feature can be in, so the instructor queue and
  // the lesson thread both have something real to render: answered threads,
  // questions still waiting (two of them stale enough to flag), a question only
  // another student replied to (still unanswered), an edited comment, and a
  // deleted question kept as a tombstone because it has a reply.
  // Only enrolled students comment.

  function comment(values: typeof schema.comments.$inferInsert) {
    const [row] = db.insert(schema.comments).values(values).returning().all();
    return row;
  }

  // Answered: student asks, Sarah answers, student confirms.
  const c1q1 = comment({
    lessonId: course1LessonIds[2],
    userId: emma.id,
    body: "I'm getting `tsc: command not found` when I run the compile step. Did I miss an install somewhere?",
    createdAt: daysAgo(30),
  });
  comment({
    lessonId: course1LessonIds[2],
    userId: instructor1.id,
    parentId: c1q1.id,
    body: "That usually means TypeScript is installed locally but not on your PATH. Two options:\n\n```bash\nnpx tsc --version\n```\n\nor install it globally with `npm i -g typescript`. I'd stick with `npx` — it keeps the version pinned to the project.",
    createdAt: daysAgo(29),
  });
  comment({
    lessonId: course1LessonIds[2],
    userId: emma.id,
    parentId: c1q1.id,
    body: "`npx` did it. Thank you!",
    createdAt: daysAgo(29),
  });

  // Waiting, and stale enough to flag amber in the queue.
  comment({
    lessonId: course1LessonIds[7],
    userId: olivia.id,
    body: "Why does this fail to infer? I expected `T` to come out as `string`.\n\n```typescript\nfunction first<T>(items: T[]): T {\n  return items[0];\n}\n\nconst x = first([]);\n```",
    createdAt: daysAgo(6),
  });

  // Waiting, but posted today — should look calm in the queue.
  comment({
    lessonId: course1LessonIds[4],
    userId: sophia.id,
    body: "Is there a reason to prefer `interface` over `type` here, or is it purely style?",
    createdAt: daysAgo(1),
  });

  // Another student replied, but no staff has — still counts as unanswered.
  const c1q4 = comment({
    lessonId: course1LessonIds[3],
    userId: james.id,
    body: "Does strict mode change anything about how this example behaves?",
    createdAt: daysAgo(4),
  });
  comment({
    lessonId: course1LessonIds[3],
    userId: emma.id,
    parentId: c1q4.id,
    body: "I think it only affects the null checks, but I'd like a second opinion too.",
    createdAt: daysAgo(4),
  });

  // Edited by its author — renders an "(edited)" marker.
  const c1q5 = comment({
    lessonId: course1LessonIds[0],
    userId: james.id,
    body: "Coming from JavaScript, how much of this will feel familiar? (Edited to add: I've used JSDoc types before.)",
    createdAt: daysAgo(40),
    editedAt: daysAgo(39),
  });
  comment({
    lessonId: course1LessonIds[0],
    userId: instructor1.id,
    parentId: c1q5.id,
    body: "Most of it. If you've written JSDoc types you already understand the mental model — the syntax is just less noisy.",
    createdAt: daysAgo(39),
  });

  // Deleted question that keeps its reply — renders as a tombstone.
  const c1q6 = comment({
    lessonId: course1LessonIds[1],
    userId: sophia.id,
    body: "Posted this on the wrong lesson, sorry!",
    createdAt: daysAgo(12),
    deletedAt: daysAgo(12),
  });
  comment({
    lessonId: course1LessonIds[1],
    userId: instructor1.id,
    parentId: c1q6.id,
    body: "No problem at all — asked and answered over on the generics lesson.",
    createdAt: daysAgo(12),
  });

  // Course 2: waiting a long time.
  comment({
    lessonId: course2LessonIds[2],
    userId: liam.id,
    body: "When would you return a 422 instead of a 400? The distinction still isn't clicking for me.",
    createdAt: daysAgo(9),
  });

  // Course 2: answered by an admin rather than the owning instructor.
  const c2q2 = comment({
    lessonId: course2LessonIds[0],
    userId: olivia.id,
    body: "Are the example requests in this lesson hitting a real API, or is it all mocked?",
    createdAt: daysAgo(14),
  });
  comment({
    lessonId: course2LessonIds[0],
    userId: admin.id,
    parentId: c2q2.id,
    body: "All mocked — nothing leaves your machine. The repo linked on the lesson has the fixtures.",
    createdAt: daysAgo(13),
  });

  // An instructor's own top-level post never queues up as work for themselves.
  comment({
    lessonId: course2LessonIds[1],
    userId: instructor2.id,
    body: "Heads up: the status code table was updated this week to include 418. Refresh if you cached the old one.",
    createdAt: daysAgo(7),
  });

  // Course 3: one answered, one waiting.
  const c3q1 = comment({
    lessonId: course3LessonIds[3],
    userId: studentNamed("Henry Cole").id,
    body: "Should I mock my own modules, or only third-party ones?",
    createdAt: daysAgo(40),
  });
  comment({
    lessonId: course3LessonIds[3],
    userId: instructor1.id,
    parentId: c3q1.id,
    body: "Mock at the edge of what you control: network, clock, payment provider. Let your own modules run for real.",
    createdAt: daysAgo(39),
  });
  comment({
    lessonId: course3LessonIds[2],
    userId: studentNamed("Fatima Khan").id,
    body: "Is one assertion per test a rule, or just a guideline?",
    createdAt: daysAgo(2),
  });

  console.log(`Created ${countRows(schema.comments)} lesson comments.`);

  // ─── Lesson Progress ───

  // Helper to mark lessons as complete
  function markComplete(
    userId: number,
    lessonId: number,
    daysAgoCompleted: number
  ) {
    db.insert(schema.lessonProgress)
      .values({
        userId,
        lessonId,
        status: LessonProgressStatus.Completed,
        completedAt: daysAgo(daysAgoCompleted),
      })
      .run();
  }

  function markInProgress(userId: number, lessonId: number) {
    db.insert(schema.lessonProgress)
      .values({
        userId,
        lessonId,
        status: LessonProgressStatus.InProgress,
      })
      .run();
  }

  // Emma — nearly complete in course 1 (17 of 19 lessons done)
  for (let i = 0; i < 17; i++) {
    markComplete(emma.id, course1LessonIds[i], 50 - i);
  }
  markInProgress(emma.id, course1LessonIds[17]);

  // Emma — mid-way through course 2 (10 of 20 lessons done)
  for (let i = 0; i < 10; i++) {
    markComplete(emma.id, course2LessonIds[i], 40 - i);
  }
  markInProgress(emma.id, course2LessonIds[10]);

  // James — completed all of course 1
  for (let i = 0; i < course1LessonIds.length; i++) {
    markComplete(james.id, course1LessonIds[i], 45 - i);
  }

  // Olivia — just started course 1 (3 lessons done)
  for (let i = 0; i < 3; i++) {
    markComplete(olivia.id, course1LessonIds[i], 30 - i);
  }
  markInProgress(olivia.id, course1LessonIds[3]);

  // Olivia — mid-way through course 2 (8 lessons done)
  for (let i = 0; i < 8; i++) {
    markComplete(olivia.id, course2LessonIds[i], 28 - i);
  }

  // Liam — just started course 2, abandoned (2 lessons done)
  for (let i = 0; i < 2; i++) {
    markComplete(liam.id, course2LessonIds[i], 22 - i);
  }

  // Sophia — barely started course 1 (1 lesson done)
  markComplete(sophia.id, course1LessonIds[0], 12);
  markInProgress(sophia.id, course1LessonIds[1]);

  // ─── Quiz Attempts ───

  // Helper to record a quiz attempt with answers
  function recordQuizAttempt(
    userId: number,
    quiz: typeof schema.quizzes.$inferSelect,
    optionIds: { questionId: number; optionId: number; correct: boolean }[],
    selectedCorrectIndices: number[], // which questions (0-based) the student got right
    attemptDaysAgo: number
  ) {
    const totalQuestions = new Set(optionIds.map((o) => o.questionId)).size;
    const correctCount = selectedCorrectIndices.length;
    const score = correctCount / totalQuestions;

    const passed = score >= quiz.passingScore;

    const [attempt] = db
      .insert(schema.quizAttempts)
      .values({
        userId,
        quizId: quiz.id,
        score,
        passed,
        attemptedAt: daysAgo(attemptDaysAgo),
      })
      .returning()
      .all();

    // Build answer selections
    const questionIds = [...new Set(optionIds.map((o) => o.questionId))];
    for (let qi = 0; qi < questionIds.length; qi++) {
      const qId = questionIds[qi];
      const qOptions = optionIds.filter((o) => o.questionId === qId);
      let selectedOption: (typeof qOptions)[0];

      if (selectedCorrectIndices.includes(qi)) {
        // Pick correct answer
        selectedOption = qOptions.find((o) => o.correct)!;
      } else {
        // Pick wrong answer
        selectedOption = qOptions.find((o) => !o.correct)!;
      }

      db.insert(schema.quizAnswers)
        .values({
          attemptId: attempt.id,
          questionId: qId,
          selectedOptionId: selectedOption.optionId,
        })
        .run();
    }
  }

  // Emma — passed quiz 1 (3/3 correct)
  recordQuizAttempt(emma.id, quiz1, quiz1OptionIds, [0, 1, 2], 35);

  // Emma — passed quiz 2 (2/2 correct)
  recordQuizAttempt(emma.id, quiz2, quiz2OptionIds, [0, 1], 30);

  // Emma — passed quiz 3 (2/3 correct, just barely at 67% with 70% passing = fail, then retake)
  recordQuizAttempt(emma.id, quiz3, quiz3OptionIds, [0, 2], 28);
  // Retake — all correct
  recordQuizAttempt(emma.id, quiz3, quiz3OptionIds, [0, 1, 2], 27);

  // James — passed quiz 1 (3/3 correct)
  recordQuizAttempt(james.id, quiz1, quiz1OptionIds, [0, 1, 2], 40);

  // James — passed quiz 2 (2/2 correct)
  recordQuizAttempt(james.id, quiz2, quiz2OptionIds, [0, 1], 35);

  // Olivia — failed quiz 1 first attempt (1/3 correct), then passed on retry (3/3)
  recordQuizAttempt(olivia.id, quiz1, quiz1OptionIds, [0], 25);
  recordQuizAttempt(olivia.id, quiz1, quiz1OptionIds, [0, 1, 2], 24);

  // Olivia — passed quiz 3 (3/3 correct)
  recordQuizAttempt(olivia.id, quiz3, quiz3OptionIds, [0, 1, 2], 20);

  // Sophia — failed quiz 1 (1/3 correct, hasn't retaken yet)
  recordQuizAttempt(sophia.id, quiz1, quiz1OptionIds, [1], 10);

  // ─── Video Watch Events ───
  // Only the event types app/components/youtube-player.tsx sends: "play",
  // "pause", "ended", and a "progress" heartbeat every 10 seconds of playback.
  // It sends no seek event; a seek shows up as a jump in position.

  const HEARTBEAT_SECONDS = 10;

  function watch(
    userId: number,
    lessonId: number,
    fromSeconds: number,
    toSeconds: number,
    stoppedBy: "pause" | "ended",
    startDaysAgo: number
  ) {
    const event = (eventType: string, positionSeconds: number) => ({
      userId,
      lessonId,
      eventType,
      positionSeconds,
      createdAt: daysAgo(
        startDaysAgo - (positionSeconds - fromSeconds) / (24 * 60 * 60)
      ),
    });
    const events = [event("play", fromSeconds)];
    for (
      let position = fromSeconds + HEARTBEAT_SECONDS;
      position < toSeconds;
      position += HEARTBEAT_SECONDS
    ) {
      events.push(event("progress", position));
    }
    events.push(event(stoppedBy, toSeconds));
    db.insert(schema.videoWatchEvents).values(events).run();
  }

  // Emma watched course 1 lesson 1 (8 min video) over two sittings
  watch(emma.id, course1LessonIds[0], 0, 180, "pause", 50);
  watch(emma.id, course1LessonIds[0], 180, 480, "ended", 49);

  // James watched it straight through
  watch(james.id, course1LessonIds[0], 0, 480, "ended", 45);

  // Liam stopped course 2 lesson 1 part-way, went back a bit, and stopped again
  watch(liam.id, course2LessonIds[0], 0, 300, "pause", 22);
  watch(liam.id, course2LessonIds[0], 150, 360, "pause", 21);

  // ─── Purchases ───
  // Individual purchases for the original cast

  db.insert(schema.purchases)
    .values({
      userId: emma.id, // Emma — bought course 1 individually
      courseId: course1.id,
      amountPaid: 4999,
      country: "US",
      createdAt: daysAgo(50),
    })
    .run();

  db.insert(schema.purchases)
    .values({
      userId: emma.id, // Emma — bought course 2 individually
      courseId: course2.id,
      amountPaid: 5999,
      country: "US",
      createdAt: daysAgo(40),
    })
    .run();

  db.insert(schema.purchases)
    .values({
      userId: james.id, // James — bought course 1 with PPP discount (India)
      courseId: course1.id,
      amountPaid: 2500,
      country: "IN",
      createdAt: daysAgo(45),
    })
    .run();

  db.insert(schema.purchases)
    .values({
      userId: olivia.id, // Olivia — bought course 1 individually
      courseId: course1.id,
      amountPaid: 4999,
      country: "US",
      createdAt: daysAgo(35),
    })
    .run();

  db.insert(schema.purchases)
    .values({
      userId: sophia.id, // Sophia — bought course 1 individually
      courseId: course1.id,
      amountPaid: 4999,
      country: "US",
      createdAt: daysAgo(15),
    })
    .run();

  // ─── Teams, Team Members, and Coupons ───
  // One team per buyer, however many times they buy. A team purchase does not
  // enroll the buyer.

  function priceFor(
    course: typeof schema.courses.$inferSelect,
    country: string
  ) {
    return course.pppEnabled
      ? calculatePppPrice(course.price, country)
      : course.price;
  }

  function couponCode(saleId: TeamSaleId, seat: number) {
    return `TEAM-${saleId.toUpperCase()}-${seat + 1}`;
  }

  const teamIdByBuyer = new Map<string, number>();

  for (const sale of TEAM_SALES) {
    const buyer = studentNamed(sale.buyer);
    const country = countryOf(sale.buyer);
    const { course } = catalogue[sale.course];
    const createdAt = daysAgo(sale.day);

    let teamId = teamIdByBuyer.get(sale.buyer);
    if (teamId === undefined) {
      const team = db
        .insert(schema.teams)
        .values({ createdAt })
        .returning()
        .get();
      teamId = team.id;
      teamIdByBuyer.set(sale.buyer, teamId);
      db.insert(schema.teamMembers)
        .values({
          teamId,
          userId: buyer.id,
          role: TeamMemberRole.Admin,
          createdAt,
        })
        .run();
    }

    const purchase = db
      .insert(schema.purchases)
      .values({
        userId: buyer.id,
        courseId: course.id,
        amountPaid: priceFor(course, country) * sale.seats,
        country,
        createdAt,
      })
      .returning()
      .get();

    for (let seat = 0; seat < sale.seats; seat++) {
      db.insert(schema.coupons)
        .values({
          teamId,
          courseId: course.id,
          code: couponCode(sale.id, seat),
          purchaseId: purchase.id,
          createdAt,
        })
        .run();
    }
  }

  // Takes the next free seat of a named sale. The redeemer is passed in by
  // identity, and must be in the buyer's country, as in couponService.
  const seatsTaken = new Map<TeamSaleId, number>();

  function redeemSeat(
    saleId: TeamSaleId,
    userId: number,
    country: string,
    day: number
  ) {
    const sale = TEAM_SALES.find((t) => t.id === saleId)!;
    const seat = seatsTaken.get(saleId) ?? 0;
    if (seat >= sale.seats) throw new Error(`${saleId} has no free seats`);
    if (day > sale.day) throw new Error(`${saleId} seat redeemed before sale`);
    if (country !== countryOf(sale.buyer)) {
      throw new Error(`${saleId} seat redeemed from ${country}`);
    }
    seatsTaken.set(saleId, seat + 1);
    db.update(schema.coupons)
      .set({ redeemedByUserId: userId, redeemedAt: daysAgo(day) })
      .where(eq(schema.coupons.code, couponCode(saleId, seat)))
      .run();
  }

  // Both are already enrolled in course 2 in the enrollments section above.
  redeemSeat("bossy-rest", olivia.id, "US", 30);
  redeemSeat("bossy-rest", liam.id, "US", 25);

  // ─── Journeys ───
  // Everyone else: how they got in, how far they went, and what they left behind.

  const lessonsById = new Map(
    db
      .select()
      .from(schema.lessons)
      .all()
      .map((lesson) => [lesson.id, lesson])
  );

  const quizByLessonId = new Map(
    [
      { quiz: quiz1, optionIds: quiz1OptionIds },
      { quiz: quiz2, optionIds: quiz2OptionIds },
      { quiz: quiz3, optionIds: quiz3OptionIds },
    ].map((q) => [q.quiz.lessonId, q])
  );
  let quizTakers = 0;

  function takeJourney(key: CourseKey, journey: Journey) {
    const { course, lessonIds } = catalogue[key];
    const { day, reached } = journey;
    const student = studentNamed(journey.student);
    const country = countryOf(journey.student);
    if (reached > lessonIds.length) {
      throw new Error(
        `${journey.student} went past the end of ${course.title}`
      );
    }

    if (journey.seatFrom) {
      redeemSeat(journey.seatFrom, student.id, country, day);
    } else {
      db.insert(schema.purchases)
        .values({
          userId: student.id,
          courseId: course.id,
          amountPaid: priceFor(course, country),
          country,
          createdAt: daysAgo(day),
        })
        .run();
    }

    // completedAt stays null even for finishers: the app never marks it.
    db.insert(schema.enrollments)
      .values({
        userId: student.id,
        courseId: course.id,
        enrolledAt: daysAgo(day),
      })
      .run();

    // A lesson every day and a half, or faster for recent enrollments so that
    // nothing lands in the future.
    const pace = Math.min(1.5, (day * 0.9) / Math.max(reached, 1));

    for (let number = 1; number <= reached; number++) {
      if (number === journey.skipped) continue;
      const lessonId = lessonIds[number - 1];
      const doneDay = day - number * pace;
      const stoppedHere = number === reached && reached < lessonIds.length;

      if (stoppedHere) markInProgress(student.id, lessonId);
      else markComplete(student.id, lessonId, doneDay);

      // Watch events for the first lesson and the one they stopped in. Every
      // lesson would add tens of thousands of heartbeats.
      const lesson = lessonsById.get(lessonId)!;
      if (lesson.videoUrl && (number === 1 || stoppedHere)) {
        const minutes = lesson.durationMinutes ?? 10;
        const seconds = minutes * 60;
        const startDay = doneDay + minutes / (24 * 60);
        if (stoppedHere) {
          watch(student.id, lessonId, 0, seconds * 0.4, "pause", startDay);
        } else {
          watch(student.id, lessonId, 0, seconds, "ended", startDay);
        }
      }

      const lessonQuiz = quizByLessonId.get(lessonId);
      if (lessonQuiz && !stoppedHere) {
        // Two in five fail the first try, and half of those retake and pass.
        const { quiz, optionIds } = lessonQuiz;
        const pattern = quizTakers++ % 5;
        if (pattern === 1 || pattern === 3) {
          recordQuizAttempt(student.id, quiz, optionIds, [0], doneDay);
        }
        if (pattern !== 3) {
          const questionCount = new Set(optionIds.map((o) => o.questionId))
            .size;
          const allCorrect = Array.from({ length: questionCount }, (_, i) => i);
          const passedDay = doneDay - pace * 0.1;
          recordQuizAttempt(student.id, quiz, optionIds, allCorrect, passedDay);
        }
      }
    }
  }

  for (const key of Object.keys(JOURNEYS) as CourseKey[]) {
    for (const journey of JOURNEYS[key]) takeJourney(key, journey);
  }

  // ─── Summary ───
  // Every figure is read back from the database, so it cannot go stale.

  const usersWithRole = (role: UserRole) =>
    countRows(schema.users, eq(schema.users.role, role));
  const redeemed = countRows(
    schema.coupons,
    isNotNull(schema.coupons.redeemedAt)
  );

  console.log("\n✓ Seed complete!");
  console.log(
    `  Users: ${countRows(schema.users)} (${usersWithRole(UserRole.Admin)} admin, ${usersWithRole(UserRole.Instructor)} instructors, ${usersWithRole(UserRole.Student)} students)`
  );
  console.log(`  Categories: ${countRows(schema.categories)}`);
  console.log(
    `  Courses: ${countRows(schema.courses)} (${countRows(schema.lessons)} lessons)`
  );
  console.log(`  Quizzes: ${countRows(schema.quizzes)}`);
  console.log(`  Quiz attempts: ${countRows(schema.quizAttempts)}`);
  console.log(`  Enrollments: ${countRows(schema.enrollments)}`);
  console.log(`  Lesson progress: ${countRows(schema.lessonProgress)}`);
  console.log(`  Video watch events: ${countRows(schema.videoWatchEvents)}`);
  console.log(`  Course ratings: ${countRows(schema.courseRatings)}`);
  console.log(`  Lesson comments: ${countRows(schema.comments)}`);
  console.log(`  Purchases: ${countRows(schema.purchases)}`);
  console.log(`  Teams: ${countRows(schema.teams)}`);
  console.log(`  Coupons: ${countRows(schema.coupons)} (${redeemed} redeemed)`);
}

seed().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
