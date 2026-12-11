const express = require("express");
const mongoose = require("mongoose");
const XLSX = require("xlsx");
const PDFDocument = require("pdfkit");
const router = express.Router();
const Exam = require("../models/Exam");
const ExamAttempt = require("../models/ExamAttempt");
const SystemSettings = require("../models/SystemSettings");
const { authenticate, requireRoles } = require("../middleware/auth");
const { logAudit } = require("../services/auditService");
const { notifyEligibleStudents } = require("../services/notificationService");

// PATCH /api/attempts/:id/evaluate - Award or update marks for descriptive/other answers with audit trail
router.patch("/attempts/:id/evaluate", authenticate, requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const { id } = req.params;
    const { evaluations, proctorNotes } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid attempt ID" });
    }

    const attempt = await ExamAttempt.findById(id);
    if (!attempt) {
      return res.status(404).json({ message: "Attempt not found" });
    }

    if (Array.isArray(evaluations)) {
      for (const item of evaluations) {
        const ans = attempt.answers.find((a) => a.question.toString() === String(item.questionId));
        if (!ans) continue;

        const newMarks = Number(item.marksAwarded);
        if (isNaN(newMarks) || newMarks < 0 || newMarks > ans.maxMarks) {
          return res.status(400).json({
            message: `Marks for "${ans.questionText.slice(0, 30)}..." must be between 0 and ${ans.maxMarks}.`,
          });
        }

        if (ans.marksAwarded !== newMarks) {
          attempt.marksAuditTrail.push({
            question: ans.question,
            previousMarks: ans.marksAwarded,
            newMarks,
            changedBy: req.user._id,
            changedByName: req.user.name,
            reason: item.reason ? String(item.reason).trim() : "Faculty evaluation",
            changedAt: new Date(),
          });
          ans.marksAwarded = newMarks;
          ans.isCorrect = newMarks >= ans.maxMarks;
        }
        if (item.evaluatorNotes !== undefined) {
          ans.evaluatorNotes = String(item.evaluatorNotes).trim();
        }
      }
    }

    if (proctorNotes !== undefined) {
      attempt.proctorNotes = String(proctorNotes).trim();
    }

    attempt.totalScore = attempt.answers.reduce((sum, a) => sum + (a.marksAwarded || 0), 0);
    attempt.totalMaxMarks = attempt.answers.reduce((sum, a) => sum + (a.maxMarks || 0), 0);
    attempt.percentage = attempt.totalMaxMarks > 0 ? Math.round((attempt.totalScore / attempt.totalMaxMarks) * 100) : 0;
    attempt.status = "Graded";

    await attempt.save();

    await logAudit({
      req,
      action: "ATTEMPT_EVALUATED",
      targetType: "ExamAttempt",
      targetId: attempt._id,
      details: { totalScore: attempt.totalScore, totalMaxMarks: attempt.totalMaxMarks },
    });

    return res.status(200).json({
      message: "Evaluation saved successfully",
      attempt,
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to evaluate attempt" });
  }
});

// PATCH /api/exams/:examId/publish-results - Publish or unpublish results for an exam
router.patch("/exams/:examId/publish-results", authenticate, requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const { examId } = req.params;
    const { resultsPublished } = req.body;
    if (!mongoose.Types.ObjectId.isValid(examId)) {
      return res.status(400).json({ message: "Invalid exam ID" });
    }

    const exam = await Exam.findByIdAndUpdate(
      examId,
      { resultsPublished: Boolean(resultsPublished) },
      { returnDocument: "after" }
    );
    if (!exam) return res.status(404).json({ message: "Exam not found" });

    await logAudit({
      req,
      action: exam.resultsPublished ? "RESULTS_PUBLISHED" : "RESULTS_UNPUBLISHED",
      targetType: "Exam",
      targetId: exam._id,
      details: { title: exam.title },
    });

    if (exam.resultsPublished) {
      await notifyEligibleStudents(
        exam,
        `Results Published: ${exam.title}`,
        `Results for ${exam.title} (${exam.course}) have been published. View your score in My Results.`,
        "results_published"
      );
    }

    return res.status(200).json({
      message: exam.resultsPublished ? "Results published to students" : "Results hidden from students",
      exam,
    });
  } catch (error) {
    return res.status(500).json({ message: "Failed to update result publication status" });
  }
});

// GET /api/analytics/performance - Class & Exam Performance Analytics
router.get("/analytics/performance", authenticate, requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const { examId, department, semester, section } = req.query;
    const settings = await SystemSettings.findOne({ key: "global" });
    const passThreshold = settings ? settings.passPercentage : 40;

    const attemptFilter = { status: { $ne: "InProgress" } };
    if (examId && mongoose.Types.ObjectId.isValid(examId)) {
      attemptFilter.exam = examId;
    }

    let attempts = await ExamAttempt.find(attemptFilter)
      .populate("exam", "title course department semester sections")
      .populate("studentUser", "department semester section");

    if (department && mongoose.Types.ObjectId.isValid(department)) {
      attempts = attempts.filter(
        (a) =>
          a.studentUser?.department?.toString() === department ||
          a.exam?.department?.toString() === department
      );
    }
    if (semester && mongoose.Types.ObjectId.isValid(semester)) {
      attempts = attempts.filter(
        (a) =>
          a.studentUser?.semester?.toString() === semester ||
          a.exam?.semester?.toString() === semester
      );
    }
    if (section && mongoose.Types.ObjectId.isValid(section)) {
      attempts = attempts.filter((a) => a.studentUser?.section?.toString() === section);
    }

    const totalAttempts = attempts.length;
    if (totalAttempts === 0) {
      return res.status(200).json({
        totalAttempts: 0,
        averageMarks: 0,
        averagePercentage: 0,
        highestMarks: 0,
        lowestMarks: 0,
        passPercentage: 0,
        flaggedCount: 0,
        passThreshold,
        examBreakdown: [],
      });
    }

    const scores = attempts.map((a) => a.totalScore || 0);
    const percentages = attempts.map((a) => a.percentage || 0);
    const passedCount = percentages.filter((p) => p >= passThreshold).length;
    const flaggedCount = attempts.filter((a) => a.isFlagged).length;

    const avgMarks = Math.round((scores.reduce((s, v) => s + v, 0) / totalAttempts) * 100) / 100;
    const avgPct = Math.round((percentages.reduce((s, v) => s + v, 0) / totalAttempts) * 100) / 100;

    const byExam = new Map();
    for (const a of attempts) {
      const eId = a.exam?._id ? a.exam._id.toString() : String(a.exam);
      if (!byExam.has(eId)) {
        byExam.set(eId, { examId: eId, examTitle: a.examTitle, course: a.course, attempts: [] });
      }
      byExam.get(eId).attempts.push(a);
    }

    const examBreakdown = Array.from(byExam.values()).map((grp) => {
      const n = grp.attempts.length;
      const grpAvgPct = Math.round(grp.attempts.reduce((s, a) => s + (a.percentage || 0), 0) / n);
      const grpPass = Math.round((grp.attempts.filter((a) => (a.percentage || 0) >= passThreshold).length / n) * 100);
      return {
        examId: grp.examId,
        examTitle: grp.examTitle,
        course: grp.course,
        attemptsCount: n,
        averagePercentage: grpAvgPct,
        passPercentage: grpPass,
        flaggedCount: grp.attempts.filter((a) => a.isFlagged).length,
      };
    });

    return res.status(200).json({
      totalAttempts,
      averageMarks: avgMarks,
      averagePercentage: avgPct,
      highestMarks: Math.max(...scores),
      lowestMarks: Math.min(...scores),
      passPercentage: Math.round((passedCount / totalAttempts) * 100),
      flaggedCount,
      passThreshold,
      examBreakdown,
    });
  } catch (error) {
    return res.status(500).json({ message: "Failed to compute performance analytics" });
  }
});

// GET /api/results/export/excel - Export results as Excel (.xlsx)
router.get("/results/export/excel", authenticate, requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const { examId } = req.query;
    const filter = { status: { $ne: "InProgress" } };
    if (examId && mongoose.Types.ObjectId.isValid(examId)) filter.exam = examId;

    const attempts = await ExamAttempt.find(filter).sort({ submittedAt: -1 });
    const rows = attempts.map((a) => ({
      "Roll Number": a.studentRollNo,
      "Student Name": a.studentName,
      Email: a.studentEmail || "",
      Examination: a.examTitle,
      Course: a.course,
      "Score": a.totalScore,
      "Max Marks": a.totalMaxMarks,
      "Percentage (%)": a.percentage,
      Status: a.status,
      "Risk Score": a.riskScore || 0,
      Flagged: a.isFlagged ? "Yes" : "No",
      "Submitted At": a.submittedAt ? new Date(a.submittedAt).toISOString() : "",
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Exam Results");
    const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", 'attachment; filename="campusos_exam_results.xlsx"');
    return res.send(buffer);
  } catch (error) {
    return res.status(500).json({ message: "Failed to export Excel results" });
  }
});

// GET /api/results/export/pdf - Export results as PDF
router.get("/results/export/pdf", authenticate, requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const { examId } = req.query;
    const filter = { status: { $ne: "InProgress" } };
    if (examId && mongoose.Types.ObjectId.isValid(examId)) filter.exam = examId;

    const attempts = await ExamAttempt.find(filter).sort({ submittedAt: -1 });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", 'attachment; filename="campusos_exam_results.pdf"');

    const doc = new PDFDocument({ margin: 40, size: "A4" });
    doc.pipe(res);

    doc.fontSize(18).text("CampusOS Exam Engine - Results Report", { align: "left" });
    doc.fontSize(10).fillColor("#555555").text(`Generated on: ${new Date().toLocaleString()} | Total Submissions: ${attempts.length}`);
    doc.moveDown(1);

    doc.fontSize(10).fillColor("#000000");
    attempts.forEach((a, index) => {
      doc
        .font("Helvetica-Bold")
        .text(`${index + 1}. ${a.studentName} (${a.studentRollNo}) - ${a.examTitle}`);
      doc
        .font("Helvetica")
        .text(
          `   Score: ${a.totalScore}/${a.totalMaxMarks} (${a.percentage}%) | Status: ${a.status} | Risk Score: ${a.riskScore || 0} | Flagged: ${a.isFlagged ? "Yes" : "No"}`
        );
      doc.moveDown(0.4);
    });

    doc.end();
  } catch (error) {
    return res.status(500).json({ message: "Failed to export PDF results" });
  }
});

module.exports = router;
