const mongoose = require("mongoose");

const proctoringIncidentSchema = new mongoose.Schema(
  {
    attempt: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ExamAttempt",
      default: null,
    },
    exam: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Exam",
      required: true,
    },
    studentUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    studentName: { type: String, default: "" },
    studentRollNo: { type: String, default: "" },
    incidentType: {
      type: String,
      enum: [
        "tab_hidden",
        "mobile_phone",
        "multiple_faces",
        "face_absence",
        "gaze_away",
        "audio_speech",
        "fullscreen_exit",
        "multiple_displays",
        "auto_submit",
      ],
      required: true,
    },
    severity: {
      type: String,
      enum: ["low", "medium", "high", "critical"],
      default: "medium",
    },
    description: {
      type: String,
      required: true,
    },
    evidenceSnapshot: {
      type: String,
      default: "",
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    triggeredAutoSubmit: {
      type: Boolean,
      default: false,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    reviewDecision: {
      type: String,
      enum: ["pending", "cleared", "warning_issued", "confirmed_violation"],
      default: "pending",
    },
    reviewNotes: {
      type: String,
      default: "",
    },
    occurredAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

proctoringIncidentSchema.index({ exam: 1, studentUser: 1, occurredAt: -1 });
proctoringIncidentSchema.index({ attempt: 1 });

module.exports = mongoose.model("ProctoringIncident", proctoringIncidentSchema);
