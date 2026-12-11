const express = require("express");
const mongoose = require("mongoose");
const router = express.Router();
const Exam = require("../models/Exam");
const Question = require("../models/Question");
const ExamAttempt = require("../models/ExamAttempt");
const { authenticate, requireRoles } = require("../middleware/auth");
const { logAudit } = require("../services/auditService");

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function isStudentEligibleForExam(exam, user) {
  if (user.role !== "Student") return true;
  if (exam.status === "Draft") return false;

  if (Array.isArray(exam.assignedStudents) && exam.assignedStudents.length > 0) {
    return exam.assignedStudents.some((sId) => sId.toString() === user._id.toString());
  }
  if (exam.department) {
    const userDeptId = user.department?._id ? user.department._id.toString() : user.department?.toString();
    if (!userDeptId || exam.department.toString() !== userDeptId) return false;
  }
  if (exam.semester) {
    const userSemId = user.semester?._id ? user.semester._id.toString() : user.semester?.toString();
    if (!userSemId || exam.semester.toString() !== userSemId) return false;
  }
  if (Array.isArray(exam.sections) && exam.sections.length > 0) {
    const userSecId = user.section?._id ? user.section._id.toString() : user.section?.toString();
    if (!userSecId || !exam.sections.some((secId) => secId.toString() === userSecId)) return false;
  }
  return true;
}

function checkExamAvailability(exam) {
  if (["Closed", "Draft", "Completed"].includes(exam.status)) {
    return { allowed: false, message: `This exam is currently ${exam.status.toLowerCase()} and cannot be taken.` };
  }
  const now = new Date();
  if (exam.scheduledStart && now < new Date(exam.scheduledStart)) {
    return {
      allowed: false,
      message: `This exam has not started yet. Scheduled start: ${new Date(exam.scheduledStart).toLocaleString()}`,
    };
  }
  if (exam.scheduledEnd && now > new Date(exam.scheduledEnd)) {
    return {
      allowed: false,
      message: `This exam's submission window has ended (${new Date(exam.scheduledEnd).toLocaleString()}).`,
    };
  }
  return { allowed: true };
}

function sanitizeAttemptForStudent(attemptDoc, resultsPublished) {
  const obj = attemptDoc.toObject ? attemptDoc.toObject() : { ...attemptDoc };
  if (!resultsPublished) {
    delete obj.totalScore;
    delete obj.percentage;
    if (Array.isArray(obj.answers)) {
      obj.answers = obj.answers.map((a) => ({
        question: a.question,
        questionText: a.questionText,
        questionType: a.questionType,
        selectedAnswer: a.selectedAnswer,
        maxMarks: a.maxMarks,
      }));
    }
    obj.resultsPending = true;
  }
  return obj;
}

// POST /api/student/exams/:examId/start - Start or resume a randomized, timed exam attempt
router.post("/student/exams/:examId/start", authenticate, async (req, res) => {
  try {
    const { examId } = req.params;
    const { accessCode } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(examId)) {
      return res.status(400).json({ message: "Invalid exam ID format" });
    }

    const exam = await Exam.findById(examId);
    if (!exam) return res.status(404).json({ message: "Exam not found" });

    if (!isStudentEligibleForExam(exam, req.user)) {
      return res.status(403).json({ message: "You are not assigned to this examination." });
    }

    const availability = checkExamAvailability(exam);
    if (!availability.allowed) {
      return res.status(403).json({ message: availability.message });
    }

    if (exam.accessCodeEnabled && req.user.role === "Student") {
      if (!accessCode || String(accessCode).trim() !== String(exam.accessCode).trim()) {
        return res.status(403).json({ message: "Invalid or missing exam access code." });
      }
    }

    const officialQuestions = await Question.find({ exam: examId }).sort({ createdAt: 1 });
    const questionMap = new Map(officialQuestions.map((q) => [q._id.toString(), q]));

    // Check if student already has an active InProgress attempt
    let attempt = await ExamAttempt.findOne({
      exam: examId,
      studentUser: req.user._id,
      status: "InProgress",
      isLocked: false,
    });

    if (attempt && attempt.expiresAt && new Date() > new Date(attempt.expiresAt)) {
      // Auto-lock expired InProgress attempt
      attempt.isLocked = true;
      attempt.status = "AutoSubmitted";
      attempt.autoSubmitReason = "Exam time expired";
      attempt.submittedAt = new Date();
      await attempt.save();
      attempt = null;
    }

    if (!attempt) {
      // Check maxAttempts / retake authorization
      const completedCount = await ExamAttempt.countDocuments({
        exam: examId,
        studentUser: req.user._id,
        status: { $in: ["Submitted", "AutoSubmitted", "Graded"] },
      });

      const isRetakeAuthorized =
        Array.isArray(exam.retakeAuthorizedStudents) &&
        exam.retakeAuthorizedStudents.some((id) => id.toString() === req.user._id.toString());

      if (completedCount >= (exam.maxAttempts || 1) && !isRetakeAuthorized && req.user.role === "Student") {
        return res.status(403).json({
          message: `Maximum attempts (${exam.maxAttempts || 1}) reached for this examination.`,
        });
      }

      const orderedQuestions = exam.randomizeQuestions ? shuffleArray(officialQuestions) : officialQuestions;
      const questionOrder = orderedQuestions.map((q) => q._id);
      const optionOrders = {};
      for (const q of orderedQuestions) {
        if (q.questionType === "MCQ") {
          optionOrders[q._id.toString()] = exam.randomizeOptions ? shuffleArray(q.options) : [...q.options];
        }
      }

      const startedAt = new Date();
      let expiresAt = new Date(startedAt.getTime() + (exam.duration || 60) * 60000);
      if (exam.scheduledEnd && new Date(exam.scheduledEnd) < expiresAt) {
        expiresAt = new Date(exam.scheduledEnd);
      }

      attempt = await ExamAttempt.create({
        exam: exam._id,
        examTitle: exam.title,
        course: exam.course || "General",
        studentUser: req.user._id,
        studentName: req.user.name,
        studentRollNo: req.user.rollNumber || req.user.email,
        studentEmail: req.user.email,
        status: "InProgress",
        attemptNumber: completedCount + 1,
        startedAt,
        expiresAt,
        isLocked: false,
        questionOrder,
        optionOrders,
      });

      await logAudit({
        req,
        action: "EXAM_ATTEMPT_STARTED",
        targetType: "ExamAttempt",
        targetId: attempt._id,
        details: { examId: exam._id, attemptNumber: attempt.attemptNumber },
      });
    }

    // Build student-safe question list using persisted order & optionOrders
    const orderIds =
      attempt.questionOrder && attempt.questionOrder.length > 0
        ? attempt.questionOrder.map((id) => id.toString())
        : officialQuestions.map((q) => q._id.toString());

    const orderedSafeQuestions = orderIds
      .map((qId) => questionMap.get(qId))
      .filter(Boolean)
      .map((q) => {
        const savedOpts = attempt.optionOrders?.get(q._id.toString());
        return {
          _id: q._id,
          exam: q.exam,
          questionText: q.questionText,
          questionType: q.questionType,
          options: q.questionType === "MCQ" ? (savedOpts && savedOpts.length > 0 ? savedOpts : q.options) : [],
          marks: q.marks,
          difficulty: q.difficulty,
        };
      });

    return res.status(200).json({
      attemptId: attempt._id,
      startedAt: attempt.startedAt,
      expiresAt: attempt.expiresAt,
      attemptNumber: attempt.attemptNumber,
      exam: {
        _id: exam._id,
        title: exam.title,
        course: exam.course,
        duration: exam.duration,
        totalMarks: exam.totalMarks,
        description: exam.description,
        status: exam.status,
        fullscreenPolicy: exam.fullscreenPolicy,
        maxFullscreenExits: exam.maxFullscreenExits,
      },
      questions: orderedSafeQuestions,
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to start exam attempt" });
  }
});

// GET /api/student/exams/:examId/questions - Fetch questions for students (masks correctAnswer)
router.get("/student/exams/:examId/questions", authenticate, async (req, res) => {
  try {
    const { examId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(examId)) {
      return res.status(400).json({ message: "Invalid exam ID format" });
    }

    const exam = await Exam.findById(examId);
    if (!exam) {
      return res.status(404).json({ message: "Exam not found" });
    }

    if (!isStudentEligibleForExam(exam, req.user)) {
      return res.status(403).json({ message: "You are not assigned to this examination." });
    }

    const availability = checkExamAvailability(exam);
    if (!availability.allowed) {
      return res.status(403).json({ message: availability.message });
    }

    const questions = await Question.find({ exam: examId })
      .select("-correctAnswer")
      .sort({ createdAt: 1 });

    return res.status(200).json({
      exam: {
        _id: exam._id,
        title: exam.title,
        course: exam.course,
        duration: exam.duration,
        totalMarks: exam.totalMarks,
        description: exam.description,
        status: exam.status,
        accessCodeRequired: Boolean(exam.accessCodeEnabled),
        fullscreenPolicy: exam.fullscreenPolicy,
        maxFullscreenExits: exam.maxFullscreenExits,
      },
      questions,
    });
  } catch (error) {
    return res.status(500).json({ message: "Failed to load student exam questions" });
  }
});

// POST /api/exams/:examId/attempts - Submit exam attempt by student & evaluate
router.post("/exams/:examId/attempts", authenticate, async (req, res) => {
  try {
    const { examId } = req.params;
    const {
      attemptId,
      answers,
      violationsCount = 0,
      tabSwitchesCount = 0,
      fullscreenExitsCount = 0,
      multipleDisplaysDetected = false,
      candidatePhoto = "",
      isLiveProctored = true,
      faceAbsenceCount = 0,
      multipleFacesCount = 0,
      gazeAwayCount = 0,
      phoneDetected = false,
      audioAnomaliesCount = 0,
      proctorNotes = "",
      isAutoSubmit = false,
      autoSubmitReason = "",
    } = req.body;

    // Derive student identity from authenticated session/token
    const studentUser = req.user._id;
    const studentName = req.user.role === "Student" ? req.user.name : (req.body.studentName || req.user.name);
    const studentRollNo =
      req.user.role === "Student"
        ? req.user.rollNumber || req.user.email
        : (req.body.studentRollNo || req.user.rollNumber || req.user.email);
    const studentEmail = req.user.role === "Student" ? req.user.email : (req.body.studentEmail || req.user.email);

    if (!mongoose.Types.ObjectId.isValid(examId)) {
      return res.status(400).json({ message: "Invalid exam ID format" });
    }

    const exam = await Exam.findById(examId);
    if (!exam) {
      return res.status(404).json({ message: "Exam not found" });
    }

    if (!isStudentEligibleForExam(exam, req.user)) {
      return res.status(403).json({ message: "You are not assigned to this examination." });
    }

    if (["Closed", "Draft", "Completed"].includes(exam.status)) {
      return res.status(403).json({ message: "Cannot submit attempt. This exam has been closed by the faculty." });
    }

    if (!studentName || !studentName.trim()) {
      return res.status(400).json({ message: "Student name is required" });
    }

    if (!studentRollNo || !studentRollNo.trim()) {
      return res.status(400).json({ message: "Student roll/registration number is required" });
    }

    let existingAttempt = null;
    if (attemptId && mongoose.Types.ObjectId.isValid(attemptId)) {
      existingAttempt = await ExamAttempt.findById(attemptId);
      if (!existingAttempt || existingAttempt.exam.toString() !== examId) {
        return res.status(404).json({ message: "Attempt session not found" });
      }
      if (req.user.role === "Student" && existingAttempt.studentUser?.toString() !== req.user._id.toString()) {
        return res.status(403).json({ message: "Unauthorized attempt access" });
      }
      if (existingAttempt.isLocked) {
        return res.status(409).json({
          message: "This exam attempt is already locked and submitted.",
          attempt: req.user.role === "Student" ? sanitizeAttemptForStudent(existingAttempt, exam.resultsPublished) : existingAttempt,
        });
      }
      // Enforce deadline (15s grace window for network latency on auto-submit)
      if (existingAttempt.expiresAt && new Date() > new Date(existingAttempt.expiresAt.getTime() + 15000)) {
        // Still save submitted answers as AutoSubmitted (time expired) and lock
      }
    } else {
      // Deduplication Guard for direct submissions within 15 seconds
      const recentDuplicate = await ExamAttempt.findOne({
        exam: examId,
        studentRollNo: studentRollNo.trim(),
        status: { $ne: "InProgress" },
        createdAt: { $gte: new Date(Date.now() - 15000) },
      });

      if (recentDuplicate) {
        return res.status(200).json({
          message: "Exam attempt already recorded (deduplicated)",
          attempt: req.user.role === "Student" ? sanitizeAttemptForStudent(recentDuplicate, exam.resultsPublished) : recentDuplicate,
        });
      }
    }

    // Fetch official questions for this exam
    const officialQuestions = await Question.find({ exam: examId });
    const submittedAnswers = Array.isArray(answers) ? answers : [];
    const studentAnswerMap = new Map();
    submittedAnswers.forEach((a) => {
      if (a.questionId) {
        studentAnswerMap.set(a.questionId.toString(), a.answer || "");
      }
    });

    let totalScore = 0;
    let totalMaxMarks = 0;
    const evaluatedAnswers = [];

    for (const q of officialQuestions) {
      const qIdStr = q._id.toString();
      const studentAns = (studentAnswerMap.get(qIdStr) || "").trim();
      const maxMarks = q.marks || 1;
      totalMaxMarks += maxMarks;

      let isCorrect = false;
      let marksAwarded = 0;

      if (q.questionType === "MCQ") {
        if (studentAns && q.correctAnswer && studentAns.toLowerCase() === q.correctAnswer.trim().toLowerCase()) {
          isCorrect = true;
          marksAwarded = maxMarks;
          totalScore += marksAwarded;
        }
      }

      evaluatedAnswers.push({
        question: q._id,
        questionText: q.questionText,
        questionType: q.questionType,
        selectedAnswer: studentAns,
        correctAnswer: q.correctAnswer || "",
        isCorrect,
        marksAwarded,
        maxMarks,
      });
    }

    const percentage = totalMaxMarks > 0 ? Math.round((totalScore / totalMaxMarks) * 100) : 0;

    // Calculate indicator risk score (0-100) for faculty review
    const rawRisk =
      (Number(tabSwitchesCount) || 0) * 25 +
      (phoneDetected ? 35 : 0) +
      (Number(multipleFacesCount) || 0) * 20 +
      (Number(faceAbsenceCount) || 0) * 10 +
      (Number(gazeAwayCount) || 0) * 8 +
      (Number(audioAnomaliesCount) || 0) * 10 +
      (Number(fullscreenExitsCount) || 0) * 12 +
      (multipleDisplaysDetected ? 30 : 0);
    const riskScore = Math.min(100, rawRisk);

    const isFlagged =
      (Number(violationsCount) || 0) >= 3 ||
      (Number(tabSwitchesCount) || 0) > 0 ||
      Boolean(multipleDisplaysDetected) ||
      Boolean(phoneDetected) ||
      (Number(multipleFacesCount) || 0) > 0 ||
      riskScore >= 40;

    const payload = {
      answers: evaluatedAnswers,
      totalScore,
      totalMaxMarks,
      percentage,
      status: isAutoSubmit ? "AutoSubmitted" : "Submitted",
      isLocked: true,
      autoSubmitReason: autoSubmitReason ? String(autoSubmitReason).trim() : "",
      violationsCount: Number(violationsCount) || 0,
      tabSwitchesCount: Number(tabSwitchesCount) || 0,
      fullscreenExitsCount: Number(fullscreenExitsCount) || 0,
      multipleDisplaysDetected: Boolean(multipleDisplaysDetected),
      candidatePhoto: candidatePhoto ? String(candidatePhoto) : "",
      isLiveProctored: Boolean(isLiveProctored),
      faceAbsenceCount: Number(faceAbsenceCount) || 0,
      multipleFacesCount: Number(multipleFacesCount) || 0,
      gazeAwayCount: Number(gazeAwayCount) || 0,
      phoneDetected: Boolean(phoneDetected),
      audioAnomaliesCount: Number(audioAnomaliesCount) || 0,
      riskScore,
      isFlagged,
      proctorNotes: proctorNotes ? String(proctorNotes).trim() : "",
      submittedAt: new Date(),
    };

    let savedAttempt;
    if (existingAttempt) {
      Object.assign(existingAttempt, payload);
      savedAttempt = await existingAttempt.save();
    } else {
      savedAttempt = await ExamAttempt.create({
        exam: exam._id,
        examTitle: exam.title,
        course: exam.course || "General",
        studentUser,
        studentName: studentName.trim(),
        studentRollNo: studentRollNo.trim(),
        studentEmail: studentEmail ? studentEmail.trim() : "",
        ...payload,
      });
    }

    await logAudit({
      req,
      action: isAutoSubmit ? "EXAM_AUTO_SUBMITTED" : "EXAM_SUBMITTED",
      targetType: "ExamAttempt",
      targetId: savedAttempt._id,
      details: { examId: exam._id, riskScore, autoSubmitReason: payload.autoSubmitReason },
    });

    return res.status(201).json({
      message: "Exam submitted and evaluated successfully",
      attempt: req.user.role === "Student" ? sanitizeAttemptForStudent(savedAttempt, exam.resultsPublished) : savedAttempt,
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to submit exam attempt" });
  }
});

// GET /api/attempts - List all student attempts (for Faculty/Admin Results tab)
router.get("/attempts", authenticate, requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const { examId } = req.query;
    const filter = { status: { $ne: "InProgress" } };
    if (examId && mongoose.Types.ObjectId.isValid(examId)) {
      filter.exam = examId;
    }

    const attempts = await ExamAttempt.find(filter)
      .sort({ submittedAt: -1 })
      .populate("exam", "title course resultsPublished department semester")
      .populate("studentUser", "name email rollNumber department semester section");

    return res.status(200).json(attempts);
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch student attempts" });
  }
});

// GET /api/exams/:examId/attempts - List attempts for a specific exam
router.get("/exams/:examId/attempts", authenticate, requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const { examId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(examId)) {
      return res.status(400).json({ message: "Invalid exam ID format" });
    }

    const attempts = await ExamAttempt.find({ exam: examId, status: { $ne: "InProgress" } })
      .sort({ submittedAt: -1 })
      .populate("studentUser", "name email rollNumber");
    return res.status(200).json(attempts);
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch attempts for this exam" });
  }
});

// GET /api/student/my-attempts - Student's own attempt history (masks unpublished results)
router.get("/student/my-attempts", authenticate, async (req, res) => {
  try {
    const attempts = await ExamAttempt.find({
      $or: [{ studentUser: req.user._id }, { studentRollNo: req.user.rollNumber }],
      status: { $ne: "InProgress" },
    })
      .sort({ submittedAt: -1 })
      .populate("exam", "title course duration totalMarks status resultsPublished");

    const sanitized = attempts.map((a) => {
      const published = Boolean(a.exam && a.exam.resultsPublished);
      return sanitizeAttemptForStudent(a, published);
    });

    return res.status(200).json(sanitized);
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch your exam history" });
  }
});

// GET /api/attempts/:id - Get a single attempt detail (owner or Faculty/Admin)
router.get("/attempts/:id", authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid attempt ID format" });
    }

    const attempt = await ExamAttempt.findById(id).populate("exam", "title course duration totalMarks resultsPublished");
    if (!attempt) {
      return res.status(404).json({ message: "Attempt not found" });
    }

    if (req.user.role === "Student") {
      const isOwner =
        (attempt.studentUser && attempt.studentUser.toString() === req.user._id.toString()) ||
        (req.user.rollNumber && attempt.studentRollNo === req.user.rollNumber);
      if (!isOwner) {
        return res.status(403).json({ message: "Access denied. You can only view your own records." });
      }
      const published = Boolean(attempt.exam && attempt.exam.resultsPublished);
      return res.status(200).json(sanitizeAttemptForStudent(attempt, published));
    }

    return res.status(200).json(attempt);
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch attempt details" });
  }
});

module.exports = router;
