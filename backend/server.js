const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
require("dotenv").config();

const authRoutes = require("./routes/authRoutes");
const adminRoutes = require("./routes/adminRoutes");
const academicRoutes = require("./routes/academicRoutes");
const studentMgmtRoutes = require("./routes/studentMgmtRoutes");
const resultsRoutes = require("./routes/resultsRoutes");
const proctoringRoutes = require("./routes/proctoringRoutes");
const examRoutes = require("./routes/examRoutes");
const questionRoutes = require("./routes/questionRoutes");
const aiRoutes = require("./routes/aiRoutes");
const attemptRoutes = require("./routes/attemptRoutes");

const app = express();

app.use(cors());
app.use(express.json({ limit: "10mb" }));

let dbConnectPromise = null;

function connectToDatabase() {
  if (mongoose.connection.readyState === 1) {
    return Promise.resolve(mongoose.connection);
  }
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    return Promise.reject(new Error("MONGO_URI environment variable is not set."));
  }
  if (!dbConnectPromise) {
    dbConnectPromise = mongoose
      .connect(mongoUri, { serverSelectionTimeoutMS: 5000 })
      .then((conn) => conn)
      .catch((error) => {
        dbConnectPromise = null;
        throw error;
      });
  }
  return dbConnectPromise;
}

app.get(["/", "/api", "/api/health"], (req, res) => {
  res.json({
    message: "CampusOS Exam Engine API is running",
    database: mongoose.connection.readyState === 1 ? "connected" : "disconnected",
  });
});

// Ensure MongoDB is connected before handling API requests (needed for serverless runtimes)
app.use("/api", async (req, res, next) => {
  try {
    await connectToDatabase();
    next();
  } catch (error) {
    console.error("MongoDB connection failed:", error.message);
    res.status(503).json({
      message: "Database unavailable. Please check MONGO_URI configuration.",
    });
  }
});

// API Routes
const routeModules = [
  ["/api/auth", authRoutes],
  ["/api/admin", adminRoutes],
  ["/api/academic", academicRoutes],
  ["/api/students", studentMgmtRoutes],
  ["/api/ai", aiRoutes],
  ["/api", resultsRoutes],
  ["/api", proctoringRoutes],
  ["/api", attemptRoutes],
  ["/api", questionRoutes],
  ["/api/exams", examRoutes],
];

for (const [mountPath, mod] of routeModules) {
  const handler = typeof mod === "function" ? mod : mod && mod.default;
  if (typeof handler !== "function") {
    console.error(`[Routes] Invalid handler for ${mountPath}: typeof=${typeof mod}, keys=${mod ? Object.keys(mod).join(",") : "none"}`);
    continue;
  }
  app.use(mountPath, handler);
}

if (require.main === module) {
  mongoose
    .connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/campusos_exam_demo")
    .then(() => {
      console.log("MongoDB connected");

      const PORT = process.env.PORT || 5000;
      app.listen(PORT, () => {
        console.log(`Server running on port ${PORT}`);
      });
    })
    .catch((error) => {
      console.error("MongoDB connection failed:", error.message);
    });
}

module.exports = app;