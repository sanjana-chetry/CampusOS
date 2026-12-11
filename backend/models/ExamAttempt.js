const mongoose = require("mongoose");

const answerSchema = new mongoose.Schema(
  {
    question: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Question",
      required: true,
    },
    questionText: {
      type: String,
      required: true,
    },
    questionType: {
      type: String,
      enum: ["MCQ", "Descriptive"],
      required: true,
    },
    selectedAnswer: {
      type: String,
      default: "",
    },
    correctAnswer: {
      type: String,
      default: "",
    },
    isCorrect: {
      type: Boolean,
      default: false,
    },
    marksAwarded: {
      type: Number,
      default: 0,
    },
    maxMarks: {
      type: Number,
      required: true,
    },
    evaluatorNotes: {
      type: String,
      default: "",
    },
  },
  { _id: false }
);

const marksAuditSchema = new mongoose.Schema(
  {
    question: { type: mongoose.Schema.Types.ObjectId, ref: "Question" },
    previousMarks: { type: Number, required: true },
    newMarks: { type: Number, required: true },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    changedByName: { type: String, default: "" },
    reason: { type: String, default: "" },
    changedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const examAttemptSchema = new mongoose.Schema(
  {
    exam: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Exam",
      required: [true, "Exam reference is required"],
    },
    examTitle: {
      type: String,
      required: true,
    },
    course: {
      type: String,
      default: "General",
    },
    studentUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    studentName: {
      type: String,
      required: [true, "Student name is required"],
      trim: true,
    },
    studentRollNo: {
      type: String,
      required: [true, "Student Roll / Registration number is required"],
      trim: true,
    },
    studentEmail: {
      type: String,
      trim: true,
      default: "",
    },
    answers: [answerSchema],
    totalScore: {
      type: Number,
      default: 0,
    },
    totalMaxMarks: {
      type: Number,
      default: 0,
    },
    percentage: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: ["InProgress", "Submitted", "AutoSubmitted", "Graded"],
      default: "Submitted",
    },
    attemptNumber: {
      type: Number,
      default: 1,
    },
    startedAt: {
      type: Date,
      default: Date.now,
    },
    expiresAt: {
      type: Date,
      default: null,
    },
    isLocked: {
      type: Boolean,
      default: false,
    },
    autoSubmitReason: {
      type: String,
      default: "",
    },
    questionOrder: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Question",
      },
    ],
    optionOrders: {
      type: Map,
      of: [String],
      default: {},
    },
    marksAuditTrail: [marksAuditSchema],
    riskScore: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    gazeAwayCount: {
      type: Number,
      default: 0,
    },
    violationsCount: {
      type: Number,
      default: 0,
    },
    tabSwitchesCount: {
      type: Number,
      default: 0,
    },
    fullscreenExitsCount: {
      type: Number,
      default: 0,
    },
    multipleDisplaysDetected: {
      type: Boolean,
      default: false,
    },
    candidatePhoto: {
      type: String,
      default: "",
    },
    isLiveProctored: {
      type: Boolean,
      default: true,
    },
    faceAbsenceCount: {
      type: Number,
      default: 0,
    },
    multipleFacesCount: {
      type: Number,
      default: 0,
    },
    phoneDetected: {
      type: Boolean,
      default: false,
    },
    audioAnomaliesCount: {
      type: Number,
      default: 0,
    },
    isFlagged: {
      type: Boolean,
      default: false,
    },
    proctorNotes: {
      type: String,
      default: "",
    },
    submittedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("ExamAttempt", examAttemptSchema);

