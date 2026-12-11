const express = require("express");
const multer = require("multer");
const router = express.Router();
const aiExamService = require("../services/aiExamService");
const Exam = require("../models/Exam");
const Question = require("../models/Question");
const { authenticate, requireRoles } = require("../middleware/auth");

router.use(authenticate, requireRoles("Admin", "Teacher"));

// Configure multer for memory storage (up to 20MB)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype === "application/pdf" || file.originalname.toLowerCase().endsWith(".pdf")) {
      cb(null, true);
    } else {
      cb(new Error("Only PDF files are supported"), false);
    }
  },
});

// GET /api/ai/status - Check configured AI providers
router.get("/status", (req, res) => {
  return res.status(200).json({
    hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
    hasOpenAIKey: Boolean(process.env.OPENAI_API_KEY),
    defaultProvider: process.env.GEMINI_API_KEY
      ? "Google Gemini AI"
      : process.env.OPENAI_API_KEY
      ? "OpenAI GPT"
      : "Smart Document Parser",
  });
});

// POST /api/ai/upload-exam-pdf - Upload PDF and generate Exam + Questions
router.post("/upload-exam-pdf", upload.single("file"), async (req, res) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ message: "Please upload a valid PDF question paper file." });
    }

    const {
      apiKey,
      examTitle,
      course,
      duration,
      totalMarks,
      targetExamId,
      previewOnly,
    } = req.body;

    const result = await aiExamService.processAndCreateExamFromPdf(req.file.buffer, {
      customApiKey: apiKey ? apiKey.trim() : "",
      examTitleOverride: examTitle ? examTitle.trim() : "",
      courseOverride: course ? course.trim() : "",
      durationOverride: duration ? Number(duration) : null,
      totalMarksOverride: totalMarks ? Number(totalMarks) : null,
      targetExamId: targetExamId ? targetExamId.trim() : null,
      saveToDb: previewOnly !== "true" && previewOnly !== true,
    });

    return res.status(201).json({
      success: true,
      message: targetExamId
        ? `Successfully imported ${result.count} questions into the exam using ${result.provider}.`
        : `Successfully created exam "${result.exam.title}" with ${result.count} questions using ${result.provider}.`,
      exam: result.exam,
      questions: result.questions,
      count: result.count,
      provider: result.provider,
    });
  } catch (error) {
    return res.status(error.message.includes("PDF") || error.message.includes("No questions") ? 400 : 500).json({
      message: error.message || "Failed to process question paper with AI",
    });
  }
});

// POST /api/ai/generate-from-syllabus - Generate questions from syllabus/study material for faculty review
router.post("/generate-from-syllabus", upload.single("file"), async (req, res) => {
  try {
    const { syllabusText, course, count, difficulty, questionTypes, apiKey } = req.body;
    const result = await aiExamService.generateQuestionsFromSyllabus({
      syllabusText,
      pdfBuffer: req.file ? req.file.buffer : null,
      course: course || "General",
      count: count ? Number(count) : 10,
      difficulty: difficulty || "Mixed",
      questionTypes: questionTypes || "Mixed",
      customApiKey: apiKey ? apiKey.trim() : "",
    });
    return res.status(200).json({
      success: true,
      questions: result.questions,
      count: result.questions.length,
      provider: result.provider,
    });
  } catch (error) {
    return res.status(400).json({ message: error.message || "Failed to generate questions from syllabus" });
  }
});

// POST /api/ai/approve-questions - Faculty approves reviewed AI questions and saves to Exam or Question Bank
router.post("/approve-questions", async (req, res) => {
  try {
    const { targetExamId, saveToBank = false, course = "General", questions } = req.body;
    if (!Array.isArray(questions) || questions.length === 0) {
      return res.status(400).json({ message: "No questions provided for approval" });
    }

    let targetExam = null;
    if (targetExamId) {
      targetExam = await Exam.findById(targetExamId);
      if (!targetExam) return res.status(404).json({ message: "Target exam not found" });
    }

    const saved = [];
    for (const q of questions) {
      const qText = String(q.questionText || "").trim();
      const qType = q.questionType === "MCQ" ? "MCQ" : "Descriptive";
      if (!qText) continue;

      if (qType === "MCQ") {
        const opts = Array.isArray(q.options) ? q.options.map((o) => String(o).trim()).filter(Boolean) : [];
        const ans = String(q.correctAnswer || "").trim();
        if (opts.length < 2 || !ans || !opts.includes(ans)) {
          return res.status(400).json({
            message: `MCQ "${qText.slice(0, 40)}..." must have at least 2 options and a valid selected correct answer before saving.`,
          });
        }
        const doc = await Question.create({
          exam: targetExam ? targetExam._id : null,
          isBankQuestion: Boolean(saveToBank || !targetExam),
          course: targetExam ? targetExam.course : course,
          difficulty: ["Easy", "Medium", "Hard"].includes(q.difficulty) ? q.difficulty : "Medium",
          createdBy: req.user._id,
          questionText: qText,
          questionType: "MCQ",
          options: opts,
          correctAnswer: ans,
          marks: Number(q.marks) > 0 ? Number(q.marks) : 2,
        });
        saved.push(doc);
      } else {
        const doc = await Question.create({
          exam: targetExam ? targetExam._id : null,
          isBankQuestion: Boolean(saveToBank || !targetExam),
          course: targetExam ? targetExam.course : course,
          difficulty: ["Easy", "Medium", "Hard"].includes(q.difficulty) ? q.difficulty : "Medium",
          createdBy: req.user._id,
          questionText: qText,
          questionType: "Descriptive",
          options: [],
          correctAnswer: "",
          marks: Number(q.marks) > 0 ? Number(q.marks) : 5,
        });
        saved.push(doc);
      }
    }

    return res.status(201).json({
      message: `Approved and saved ${saved.length} question(s).`,
      questions: saved,
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to save approved questions" });
  }
});

module.exports = router;

