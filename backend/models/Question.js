const mongoose = require("mongoose");

const questionSchema = new mongoose.Schema(
  {
    exam: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Exam",
      default: null,
    },
    isBankQuestion: {
      type: Boolean,
      default: false,
    },
    course: {
      type: String,
      trim: true,
      default: "General",
    },
    topic: {
      type: String,
      trim: true,
      default: "",
    },
    difficulty: {
      type: String,
      enum: ["Easy", "Medium", "Hard"],
      default: "Medium",
    },
    tags: {
      type: [String],
      default: [],
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    questionText: {
      type: String,
      required: [true, "Question text is required"],
      trim: true,
    },
    questionType: {
      type: String,
      required: [true, "Question type is required"],
      enum: {
        values: ["MCQ", "Descriptive"],
        message: "Question type must be either MCQ or Descriptive",
      },
    },
    options: {
      type: [String],
      default: [],
    },
    correctAnswer: {
      type: String,
      trim: true,
      default: "",
    },
    marks: {
      type: Number,
      required: [true, "Marks are required"],
      min: [1, "Marks must be at least 1"],
    },
  },
  { timestamps: true }
);

questionSchema.index({ exam: 1 });
questionSchema.index({ isBankQuestion: 1, course: 1, difficulty: 1 });

module.exports = mongoose.model("Question", questionSchema);
