const express = require("express");
const mongoose = require("mongoose");
const router = express.Router();
const ProctoringIncident = require("../models/ProctoringIncident");
const Notification = require("../models/Notification");
const Exam = require("../models/Exam");
const ExamAttempt = require("../models/ExamAttempt");
const { authenticate, requireRoles } = require("../middleware/auth");
const { notifyFacultyOfIncident } = require("../services/notificationService");
const { logAudit } = require("../services/auditService");

// POST /api/proctoring/incidents - Log a real-time proctoring incident during an exam
router.post("/proctoring/incidents", authenticate, async (req, res) => {
  try {
    const {
      examId,
      attemptId,
      incidentType,
      severity = "medium",
      description,
      evidenceSnapshot = "",
      metadata = {},
      triggeredAutoSubmit = false,
    } = req.body;

    if (!examId || !mongoose.Types.ObjectId.isValid(examId)) {
      return res.status(400).json({ message: "Valid examId is required" });
    }

    const exam = await Exam.findById(examId);
    if (!exam) return res.status(404).json({ message: "Exam not found" });

    const incident = await ProctoringIncident.create({
      attempt: attemptId && mongoose.Types.ObjectId.isValid(attemptId) ? attemptId : null,
      exam: exam._id,
      studentUser: req.user._id,
      studentName: req.user.name,
      studentRollNo: req.user.rollNumber || req.user.email,
      incidentType,
      severity,
      description: description || `Proctoring event: ${incidentType}`,
      evidenceSnapshot: evidenceSnapshot ? String(evidenceSnapshot).slice(0, 250000) : "",
      metadata,
      triggeredAutoSubmit: Boolean(triggeredAutoSubmit),
      occurredAt: new Date(),
    });

    if (["high", "critical"].includes(severity) || triggeredAutoSubmit) {
      await notifyFacultyOfIncident(exam, incident);
    }

    return res.status(201).json({ message: "Incident recorded", incident });
  } catch (error) {
    return res.status(400).json({ message: error.message || "Failed to record incident" });
  }
});

// GET /api/proctoring/incidents - List incidents (Teacher/Admin)
router.get("/proctoring/incidents", authenticate, requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const { examId, incidentType, reviewDecision } = req.query;
    const filter = {};
    if (examId && mongoose.Types.ObjectId.isValid(examId)) filter.exam = examId;
    if (incidentType) filter.incidentType = incidentType;
    if (reviewDecision) filter.reviewDecision = reviewDecision;

    const incidents = await ProctoringIncident.find(filter)
      .populate("exam", "title course")
      .populate("studentUser", "name rollNumber email")
      .sort({ occurredAt: -1 })
      .limit(300);

    return res.status(200).json(incidents);
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch proctoring incidents" });
  }
});

// GET /api/proctoring/summary/:attemptId - Detailed AI Proctoring Analysis for an attempt
router.get("/proctoring/summary/:attemptId", authenticate, requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const { attemptId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(attemptId)) {
      return res.status(400).json({ message: "Invalid attempt ID" });
    }

    const attempt = await ExamAttempt.findById(attemptId).populate("exam", "title course");
    if (!attempt) return res.status(404).json({ message: "Attempt not found" });

    const incidents = await ProctoringIncident.find({
      $or: [
        { attempt: attempt._id },
        { exam: attempt.exam?._id || attempt.exam, studentUser: attempt.studentUser },
      ],
    }).sort({ occurredAt: 1 });

    const countsByType = {};
    incidents.forEach((inc) => {
      countsByType[inc.incidentType] = (countsByType[inc.incidentType] || 0) + 1;
    });

    const summary = {
      attemptId: attempt._id,
      studentName: attempt.studentName,
      studentRollNo: attempt.studentRollNo,
      examTitle: attempt.examTitle,
      riskScore: attempt.riskScore || 0,
      riskLevel:
        (attempt.riskScore || 0) >= 70 ? "High" : (attempt.riskScore || 0) >= 35 ? "Moderate" : "Low",
      disclaimer:
        "AI-generated risk scores and automated submissions are indicators for faculty review, not proof of cheating.",
      telemetry: {
        tabSwitchesCount: attempt.tabSwitchesCount || 0,
        fullscreenExitsCount: attempt.fullscreenExitsCount || 0,
        faceAbsenceCount: attempt.faceAbsenceCount || 0,
        multipleFacesCount: attempt.multipleFacesCount || 0,
        gazeAwayCount: attempt.gazeAwayCount || 0,
        phoneDetected: Boolean(attempt.phoneDetected),
        audioAnomaliesCount: attempt.audioAnomaliesCount || 0,
        multipleDisplaysDetected: Boolean(attempt.multipleDisplaysDetected),
      },
      countsByType,
      incidents,
    };

    return res.status(200).json(summary);
  } catch (error) {
    return res.status(500).json({ message: "Failed to build proctoring summary" });
  }
});

// PATCH /api/proctoring/incidents/:id/review - Faculty review of an incident
router.patch("/proctoring/incidents/:id/review", authenticate, requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const { id } = req.params;
    const { reviewDecision, reviewNotes } = req.body;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid incident ID" });
    }
    if (!["pending", "cleared", "warning_issued", "confirmed_violation"].includes(reviewDecision)) {
      return res.status(400).json({ message: "Invalid review decision" });
    }

    const incident = await ProctoringIncident.findByIdAndUpdate(
      id,
      {
        reviewDecision,
        reviewNotes: reviewNotes ? String(reviewNotes).trim() : "",
        reviewedBy: req.user._id,
      },
      { returnDocument: "after" }
    );
    if (!incident) return res.status(404).json({ message: "Incident not found" });

    await logAudit({
      req,
      action: "PROCTORING_INCIDENT_REVIEWED",
      targetType: "ProctoringIncident",
      targetId: incident._id,
      details: { reviewDecision },
    });

    return res.status(200).json({ message: "Incident review saved", incident });
  } catch (error) {
    return res.status(500).json({ message: "Failed to update incident review" });
  }
});

// GET /api/notifications - Get authenticated user's notifications
router.get("/notifications", authenticate, async (req, res) => {
  try {
    const notifications = await Notification.find({ recipient: req.user._id })
      .sort({ createdAt: -1 })
      .limit(50);
    const unreadCount = await Notification.countDocuments({ recipient: req.user._id, isRead: false });
    return res.status(200).json({ unreadCount, notifications });
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch notifications" });
  }
});

// PATCH /api/notifications/:id/read - Mark single notification read
router.patch("/notifications/:id/read", authenticate, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid notification ID" });
    }
    await Notification.findOneAndUpdate(
      { _id: req.params.id, recipient: req.user._id },
      { isRead: true }
    );
    return res.status(200).json({ message: "Notification marked as read" });
  } catch (error) {
    return res.status(500).json({ message: "Failed to mark notification as read" });
  }
});

// PATCH /api/notifications/read-all - Mark all notifications read
router.patch("/notifications/read-all", authenticate, async (req, res) => {
  try {
    await Notification.updateMany({ recipient: req.user._id, isRead: false }, { isRead: true });
    return res.status(200).json({ message: "All notifications marked as read" });
  } catch (error) {
    return res.status(500).json({ message: "Failed to mark all notifications as read" });
  }
});

module.exports = router;
