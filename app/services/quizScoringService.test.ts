import { describe, it, expect, vi, beforeEach } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";

let testDb: ReturnType<typeof createTestDb>;
let base: ReturnType<typeof seedBaseData>;

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

import { computeResult, getScore } from "~/services/quizScoringService";

beforeEach(() => {
  testDb = createTestDb();
  base = seedBaseData(testDb);
});

/** A ten-question quiz, plus answers with the first `right` of them correct. */
function quizWithAnswers(passingScore: number, right: number) {
  const courseModule = testDb
    .insert(schema.modules)
    .values({ courseId: base.course.id, title: "Module", position: 1 })
    .returning()
    .get();
  const lesson = testDb
    .insert(schema.lessons)
    .values({ moduleId: courseModule.id, title: "Lesson", position: 1 })
    .returning()
    .get();
  const quiz = testDb
    .insert(schema.quizzes)
    .values({ lessonId: lesson.id, title: "Quiz", passingScore })
    .returning()
    .get();

  const selected: Record<number, number> = {};
  for (let i = 0; i < 10; i++) {
    const question = testDb
      .insert(schema.quizQuestions)
      .values({
        quizId: quiz.id,
        questionText: `Q${i}`,
        questionType: schema.QuestionType.MultipleChoice,
        position: i,
      })
      .returning()
      .get();
    const [correct, wrong] = [true, false].map((isCorrect) =>
      testDb
        .insert(schema.quizOptions)
        .values({ questionId: question.id, optionText: "o", isCorrect })
        .returning()
        .get()
    );
    selected[question.id] = i < right ? correct.id : wrong.id;
  }

  const answers = Object.entries(selected).map(([questionId, optionId]) => ({
    questionId: Number(questionId),
    selectedOptionId: optionId,
  }));
  return { quiz, selected, answers };
}

describe.each([
  [0.7, 7, true],
  [0.7, 6, false],
  [0.8, 8, true],
  [0.8, 7, false],
  [0.5, 5, true],
])(
  "a quiz passing at %d with %d of 10 right",
  (passingScore, right, passed) => {
    it(`is ${passed ? "a pass" : "a fail"}, and is stored that way`, () => {
      const { quiz, selected } = quizWithAnswers(passingScore, right);

      expect(computeResult(base.user.id, quiz.id, selected).passed).toBe(
        passed
      );
      expect(testDb.select().from(schema.quizAttempts).get()!.passed).toBe(
        passed
      );
    });

    it("is judged the same by getScore", () => {
      const { quiz, answers } = quizWithAnswers(passingScore, right);

      expect(getScore(quiz.id, answers).passed).toBe(passed);
    });
  }
);
