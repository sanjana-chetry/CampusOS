const mongoose = require("mongoose");

const systemSettingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      unique: true,
      default: "global",
    },
    collegeName: {
      type: String,
      default: "CampusOS University",
      trim: true,
    },
    allowStudentSelfRegistration: {
      type: Boolean,
      default: false,
    },
    defaultFullscreenPolicy: {
      type: String,
      enum: ["warn", "auto_submit_on_exit", "strike_limit"],
      default: "warn",
    },
    defaultMaxFullscreenExits: {
      type: Number,
      default: 3,
      min: 1,
      max: 10,
    },
    passPercentage: {
      type: Number,
      default: 40,
      min: 1,
      max: 100,
    },
    emailNotificationsEnabled: {
      type: Boolean,
      default: false,
    },
    proctoringEnabledByDefault: {
      type: Boolean,
      default: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("SystemSettings", systemSettingsSchema);
