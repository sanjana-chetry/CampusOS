const express = require("express");
const mongoose = require("mongoose");
const router = express.Router();
const Question = require("../models/Question");
const Exam = require("../models/Exam");
const { authenticate, requireRoles } = require("../middleware/auth");

// POST /api/exams/:examId/questions - Create a question associated with an exam
router.post("/exams/:examId/questions", authenticate, requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const { examId } = req.params;
    const { questionText, questionType, options, correctAnswer, marks, difficulty, topic, tags, saveToBank } = req.body;

    // Validate Exam ID format
    if (!mongoose.Types.ObjectId.isValid(examId)) {
      return res.status(400).json({ message: "Invalid exam ID format" });
    }

    // Verify associated exam exists
    const exam = await Exam.findById(examId);
    if (!exam) {
      return res.status(404).json({ message: "Exam not found" });
    }

    // Validate questionText
    if (!questionText || typeof questionText !== "string" || !questionText.trim()) {
      return res.status(400).json({ message: "Question text is required" });
    }

    // Validate questionType
    if (!["MCQ", "Descriptive"].includes(questionType)) {
      return res.status(400).json({ message: "Question type must be either MCQ or Descriptive" });
    }

    // Validate marks
    const numericMarks = Number(marks);
    if (marks === undefined || marks === null || isNaN(numericMarks) || numericMarks <= 0) {
      return res.status(400).json({ message: "Marks must be a positive number" });
    }

    let cleanOptions = [];
    let cleanCorrectAnswer = "";

    if (questionType === "MCQ") {
      if (!Array.isArray(options) || options.filter((opt) => typeof opt === "string" && opt.trim()).length < 2) {
        return res.status(400).json({ message: "MCQ questions must include at least two options" });
      }

      cleanOptions = options.map((opt) => String(opt).trim()).filter((opt) => opt.length > 0);

      if (!correctAnswer || typeof correctAnswer !== "string" || !correctAnswer.trim()) {
        return res.status(400).json({ message: "Correct answer is required for MCQ questions" });
      }

      cleanCorrectAnswer = correctAnswer.trim();

      if (!cleanOptions.includes(cleanCorrectAnswer)) {
        return res.status(400).json({ message: "Correct answer must match one of the provided options" });
      }
    } else {
      // Descriptive question: options and correct answer are not required
      cleanOptions = [];
      cleanCorrectAnswer = "";
    }

    const newQuestion = new Question({
      exam: examId,
      isBankQuestion: Boolean(saveToBank),
      course: exam.course || "General",
      topic: topic ? String(topic).trim() : "",
      difficulty: ["Easy", "Medium", "Hard"].includes(difficulty) ? difficulty : "Medium",
      tags: Array.isArray(tags) ? tags : [],
      createdBy: req.user._id,
      questionText: questionText.trim(),
      questionType,
      options: cleanOptions,
      correctAnswer: cleanCorrectAnswer,
      marks: numericMarks,
    });

    const savedQuestion = await newQuestion.save();

    if (saveToBank) {
      await Question.create({
        exam: null,
        isBankQuestion: true,
        course: exam.course || "General",
        topic: topic ? String(topic).trim() : "",
        difficulty: ["Easy", "Medium", "Hard"].includes(difficulty) ? difficulty : "Medium",
        tags: Array.isArray(tags) ? tags : [],
        createdBy: req.user._id,
        questionText: questionText.trim(),
        questionType,
        options: cleanOptions,
        correctAnswer: cleanCorrectAnswer,
        marks: numericMarks,
      });
    }

    return res.status(201).json({
      message: "Question created successfully",
      question: savedQuestion,
    });
  } catch (error) {
    return res.status(500).json({ message: "An unexpected error occurred while creating the question" });
  }
});

// GET /api/exams/:examId/questions - Get all questions for an exam
router.get("/exams/:examId/questions", authenticate, requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const { examId } = req.params;

    // Validate Exam ID format
    if (!mongoose.Types.ObjectId.isValid(examId)) {
      return res.status(400).json({ message: "Invalid exam ID format" });
    }

    // Verify associated exam exists
    const exam = await Exam.findById(examId);
    if (!exam) {
      return res.status(404).json({ message: "Exam not found" });
    }

    const questions = await Question.find({ exam: examId }).sort({ createdAt: 1 });
    return res.status(200).json(questions);
  } catch (error) {
    return res.status(500).json({ message: "An unexpected error occurred while fetching questions" });
  }
});

// GET /api/questions - List all questions across all exams (useful for global count/overview)
router.get("/questions", authenticate, requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const questions = await Question.find().populate("exam", "title course").sort({ createdAt: -1 });
    return res.status(200).json(questions);
  } catch (error) {
    return res.status(500).json({ message: "An unexpected error occurred while fetching all questions" });
  }
});

// GET /api/questions/:id - Get a single question by ID
router.get("/questions/:id", authenticate, requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid question ID format" });
    }

    const question = await Question.findById(id).populate("exam", "title course");
    if (!question) {
      return res.status(404).json({ message: "Question not found" });
    }

    return res.status(200).json(question);
  } catch (error) {
    return res.status(500).json({ message: "An unexpected error occurred while fetching the question" });
  }
});

// PATCH /api/questions/:id - Update an existing question
router.patch("/questions/:id", authenticate, requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid question ID format" });
    }

    const existingQuestion = await Question.findById(id);
    if (!existingQuestion) {
      return res.status(404).json({ message: "Question not found" });
    }

    const { questionText, questionType, options, correctAnswer, marks, exam } = req.body;

    // If changing exam association, verify new exam exists
    if (exam) {
      if (!mongoose.Types.ObjectId.isValid(exam)) {
        return res.status(400).json({ message: "Invalid exam ID format" });
      }
      const examExists = await Exam.findById(exam);
      if (!examExists) {
        return res.status(404).json({ message: "Associated exam not found" });
      }
      existingQuestion.exam = exam;
    }

    // Determine the target type (updated or current)
    const targetType = questionType || existingQuestion.questionType;
    if (questionType && !["MCQ", "Descriptive"].includes(questionType)) {
      return res.status(400).json({ message: "Question type must be either MCQ or Descriptive" });
    }

    // Validate questionText if supplied
    if (questionText !== undefined) {
      if (typeof questionText !== "string" || !questionText.trim()) {
        return res.status(400).json({ message: "Question text cannot be empty" });
      }
      existingQuestion.questionText = questionText.trim();
    }

    // Validate marks if supplied
    if (marks !== undefined) {
      const numericMarks = Number(marks);
      if (isNaN(numericMarks) || numericMarks <= 0) {
        return res.status(400).json({ message: "Marks must be a positive number" });
      }
      existingQuestion.marks = numericMarks;
    }

    // Validate options and correctAnswer according to targetType
    if (targetType === "MCQ") {
      const incomingOptions = options !== undefined ? options : existingQuestion.options;
      const incomingAnswer = correctAnswer !== undefined ? correctAnswer : existingQuestion.correctAnswer;

      if (!Array.isArray(incomingOptions) || incomingOptions.filter((opt) => typeof opt === "string" && opt.trim()).length < 2) {
        return res.status(400).json({ message: "MCQ questions must include at least two options" });
      }

      const cleanOptions = incomingOptions.map((opt) => String(opt).trim()).filter((opt) => opt.length > 0);

      if (!incomingAnswer || typeof incomingAnswer !== "string" || !incomingAnswer.trim()) {
        return res.status(400).json({ message: "Correct answer is required for MCQ questions" });
      }

      const cleanAnswer = incomingAnswer.trim();

      if (!cleanOptions.includes(cleanAnswer)) {
        return res.status(400).json({ message: "Correct answer must match one of the provided options" });
      }

      existingQuestion.questionType = "MCQ";
      existingQuestion.options = cleanOptions;
      existingQuestion.correctAnswer = cleanAnswer;
    } else {
      // Descriptive
      existingQuestion.questionType = "Descriptive";
      existingQuestion.options = [];
      existingQuestion.correctAnswer = "";
    }

    const updatedQuestion = await existingQuestion.save();

    return res.status(200).json({
      message: "Question updated successfully",
      question: updatedQuestion,
    });
  } catch (error) {
    return res.status(500).json({ message: "An unexpected error occurred while updating the question" });
  }
});

// GET /api/question-bank - List reusable Question Bank questions
router.get("/question-bank", authenticate, requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const { course, difficulty, questionType, search } = req.query;
    const filter = { isBankQuestion: true };
    if (course && course.trim()) filter.course = new RegExp(course.trim(), "i");
    if (difficulty && ["Easy", "Medium", "Hard"].includes(difficulty)) filter.difficulty = difficulty;
    if (questionType && ["MCQ", "Descriptive"].includes(questionType)) filter.questionType = questionType;
    if (search && search.trim()) filter.questionText = new RegExp(search.trim(), "i");

    const bankQuestions = await Question.find(filter).sort({ createdAt: -1 });
    return res.status(200).json(bankQuestions);
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch question bank" });
  }
});

// POST /api/question-bank - Create a standalone reusable bank question
router.post("/question-bank", authenticate, requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const { questionText, questionType, options, correctAnswer, marks, course, topic, difficulty, tags } = req.body;
    if (!questionText || !questionText.trim()) return res.status(400).json({ message: "Question text is required" });
    if (!["MCQ", "Descriptive"].includes(questionType)) return res.status(400).json({ message: "Invalid question type" });
    const numericMarks = Number(marks);
    if (!numericMarks || numericMarks <= 0) return res.status(400).json({ message: "Marks must be a positive number" });

    let cleanOptions = [];
    let cleanCorrectAnswer = "";
    if (questionType === "MCQ") {
      if (!Array.isArray(options) || options.filter((o) => String(o).trim()).length < 2) {
        return res.status(400).json({ message: "MCQ must have at least 2 options" });
      }
      cleanOptions = options.map((o) => String(o).trim()).filter(Boolean);
      cleanCorrectAnswer = String(correctAnswer || "").trim();
      if (!cleanCorrectAnswer || !cleanOptions.includes(cleanCorrectAnswer)) {
        return res.status(400).json({ message: "Correct answer must match one of the options" });
      }
    }

    const q = await Question.create({
      exam: null,
      isBankQuestion: true,
      course: course ? course.trim() : "General",
      topic: topic ? topic.trim() : "",
      difficulty: ["Easy", "Medium", "Hard"].includes(difficulty) ? difficulty : "Medium",
      tags: Array.isArray(tags) ? tags : [],
      createdBy: req.user._id,
      questionText: questionText.trim(),
      questionType,
      options: cleanOptions,
      correctAnswer: cleanCorrectAnswer,
      marks: numericMarks,
    });

    return res.status(201).json({ message: "Question added to bank", question: q });
  } catch (error) {
    return res.status(500).json({ message: "Failed to add question to bank" });
  }
});

// POST /api/exams/:examId/import-from-bank - Clone bank questions into an exam
router.post("/exams/:examId/import-from-bank", authenticate, requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const { examId } = req.params;
    const { questionIds } = req.body;
    if (!mongoose.Types.ObjectId.isValid(examId)) return res.status(400).json({ message: "Invalid exam ID" });
    if (!Array.isArray(questionIds) || questionIds.length === 0) {
      return res.status(400).json({ message: "Select at least one question to import" });
    }

    const exam = await Exam.findById(examId);
    if (!exam) return res.status(404).json({ message: "Exam not found" });

    const bankQuestions = await Question.find({ _id: { $in: questionIds } });
    const created = [];
    for (const bq of bankQuestions) {
      const cloned = await Question.create({
        exam: examId,
        isBankQuestion: false,
        course: bq.course || exam.course,
        topic: bq.topic,
        difficulty: bq.difficulty,
        tags: bq.tags,
        createdBy: req.user._id,
        questionText: bq.questionText,
        questionType: bq.questionType,
        options: bq.options,
        correctAnswer: bq.correctAnswer,
        marks: bq.marks,
      });
      created.push(cloned);
    }

    return res.status(201).json({ message: `Imported ${created.length} questions into exam`, questions: created });
  } catch (error) {
    return res.status(500).json({ message: "Failed to import questions from bank" });
  }
});

// DELETE /api/questions/:id - Delete a question
router.delete("/questions/:id", authenticate, requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid question ID format" });
    }

    const deletedQuestion = await Question.findByIdAndDelete(id);
    if (!deletedQuestion) {
      return res.status(404).json({ message: "Question not found" });
    }

    return res.status(200).json({ message: "Question deleted successfully" });
  } catch (error) {
    return res.status(500).json({ message: "An unexpected error occurred while deleting the question" });
  }
});

module.exports = router;

