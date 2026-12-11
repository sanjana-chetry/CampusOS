# CampusOS Exam Engine

An AI-powered college examination management and online proctoring platform built with **React**, **TypeScript**, **Tailwind CSS**, **Node.js**, **Express**, and **MongoDB**.

---

## Key Features

### 1. Role-Based Access Control (RBAC) & Authentication
- **Admin:** Create, activate/deactivate, and manage Teacher/Student/Admin accounts; manage Schools, Departments, Semesters, and Sections; bulk-import students via Excel/CSV with duplicate and format validation; configure system settings; inspect audit logs; export JSON database backups.
- **Teacher / Faculty:** Create, schedule, publish, and manage examinations; build and reuse a Question Bank; generate/extract questions from PDFs (including scanned PDF OCR) or syllabus material with mandatory faculty review; evaluate descriptive answers with a marks audit trail; view performance analytics and proctoring reports; export results to Excel and PDF.
- **Student:** Log in using college email or roll number; view available, upcoming, and completed examinations assigned to their class; take proctored exams with server-enforced timers and randomized question/option orders; view personal examination history and published results; manage profile and password.

### 2. Examination Lifecycle & Security
- Lifecycle states: `Draft`, `Scheduled`, `Published`, `Live`, `Completed`, `Closed`.
- Class assignment by Department, Semester, Section, or specific student groups.
- Optional exam access codes, per-attempt randomized question and MCQ option order, max attempts, and faculty-authorized retakes.
- Server-derived student identity from JWT sessions and automatic masking of `correctAnswer` and unpublished results.

### 3. AI Question Generation & In-Browser Proctoring
- **AI Question Paper Generator:** Extracts questions from PDFs (with Gemini Vision OCR fallback for scanned PDFs) and generates questions from syllabus/study material with difficulty tagging (`Easy`, `Medium`, `Hard`). Requires faculty review and verification of MCQ answers before saving.
- **Live Proctoring:**
  - Face absence, multiple-face detection, and landmark-based gaze estimation via `@tensorflow-models/blazeface`.
  - Multi-frame temporal confirmation for mobile phone detection with low-light frame preprocessing via `@tensorflow-models/coco-ssd`, plus a custom YOLO training and evaluation pipeline in [`ml/phone_detector/`](ml/phone_detector/README.md).
  - Spectral speech-vs-noise audio monitoring via Web Audio API.
  - Immediate auto-submission on genuine `document.hidden` tab-switch events, confirmed multi-frame phone detection, timer expiry, and configurable fullscreen exit policies.
  - Proctoring incident logging and risk-score summaries framed as indicators for faculty review.

---

## Project Structure

```text
├── backend/
│   ├── middleware/        # JWT authentication & role authorization
│   ├── models/            # Mongoose schemas (User, Exam, Question, ExamAttempt, etc.)
│   ├── routes/            # Express API routes (auth, admin, academic, exams, ai, results, proctoring)
│   ├── services/          # AI PDF/syllabus extraction, audit logging, notifications
│   ├── server.js          # Express application entry point
│   ├── test_api.js        # Automated API & RBAC integration test suite
│   └── .env.example       # Environment variable template
├── frontend/
│   ├── src/
│   │   ├── components/    # AuthView, AdminDashboard, FacultyDashboard, StudentDashboard
│   │   ├── proctoring/    # Gaze estimation, low-light preprocessing, temporal phone & audio classifiers
│   │   ├── api.ts         # Authenticated API client
│   │   ├── types.ts       # Shared TypeScript interfaces
│   │   └── App.tsx        # Root shell, header, and profile modal
│   └── package.json
└── ml/
    └── phone_detector/    # Custom YOLO training, low-light augmentation, and evaluation scripts
```

---

## Getting Started

### Prerequisites
- **Node.js** (v18+ recommended)
- **MongoDB** running locally (default: `mongodb://127.0.0.1:27017/campusos_exam_demo`) or a MongoDB Atlas URI
- **Python 3.10+** (optional, for running the custom YOLO training pipeline in `ml/phone_detector/`)

### 1. Backend Setup
```bash
cd backend
npm install
cp .env.example .env
```

Configure `backend/.env`:
```env
PORT=5000
MONGO_URI=mongodb://127.0.0.1:27017/campusos_exam_demo
JWT_SECRET=your-strong-random-secret
JWT_EXPIRES_IN=12h
GEMINI_API_KEY=your-gemini-api-key-optional
OPENAI_API_KEY=your-openai-api-key-optional
```

Start the backend server:
```bash
npm start
```

### 2. Frontend Setup
```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173/` in your browser. On first launch with an empty database, the login screen will prompt you to create the initial **Administrator** account.

---

## Testing & Verification

Run the backend API & RBAC test suite (requires MongoDB running locally):
```bash
cd backend
npm test
```

Build the frontend for production:
```bash
cd frontend
npm run build
```

---

## Custom YOLO Phone Detection Pipeline

The [`ml/phone_detector/`](ml/phone_detector/README.md) directory provides scripts for low-light augmentation (`augment_lowlight.py`), Ultralytics YOLO training and ONNX export (`train.py`), and evaluation (`evaluate.py` reporting precision, recall, F1-score, mAP, and confusion matrix). Supply your labeled dataset (including hard negatives such as calculators, remotes, and power banks) under `ml/phone_detector/dataset/` before running training.
