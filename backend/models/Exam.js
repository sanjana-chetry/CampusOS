const mongoose = require("mongoose");

const examSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, "Exam title is required"],
      trim: true,
    },
    description: {
      type: String,
      trim: true,
      default: "",
    },
    course: {
      type: String,
      trim: true,
      default: "General",
    },
    duration: {
      type: Number,
      required: [true, "Duration in minutes is required"],
      min: [1, "Duration must be at least 1 minute"],
      default: 60,
    },
    totalMarks: {
      type: Number,
      default: 100,
      min: [0, "Total marks cannot be negative"],
    },
    status: {
      type: String,
      enum: ["Draft", "Scheduled", "Published", "Live", "Completed", "Closed"],
      default: "Draft",
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    // Scheduling
    scheduledStart: {
      type: Date,
      default: null,
    },
    scheduledEnd: {
      type: Date,
      default: null,
    },
    // Class assignment (null/empty = open to all)
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Department",
      default: null,
    },
    semester: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Semester",
      default: null,
    },
    sections: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Section",
      },
    ],
    assignedStudents: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],
    // Security & Randomization
    randomizeQuestions: {
      type: Boolean,
      default: false,
    },
    randomizeOptions: {
      type: Boolean,
      default: false,
    },
    accessCodeEnabled: {
      type: Boolean,
      default: false,
    },
    accessCode: {
      type: String,
      trim: true,
      default: "",
    },
    // Retake Management
    maxAttempts: {
      type: Number,
      default: 1,
      min: [1, "Max attempts must be at least 1"],
    },
    retakeAuthorizedStudents: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],
    // Proctoring & Result Publication Policy
    fullscreenPolicy: {
      type: String,
      enum: ["warn", "auto_submit_on_exit", "strike_limit"],
      default: "warn",
    },
    maxFullscreenExits: {
      type: Number,
      default: 3,
      min: 1,
      max: 10,
    },
    resultsPublished: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

examSchema.index({ status: 1, scheduledStart: 1, scheduledEnd: 1 });
examSchema.index({ department: 1, semester: 1 });

module.exports = mongoose.model("Exam", examSchema);
