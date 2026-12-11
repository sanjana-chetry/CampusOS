# CampusOS Exam Engine — Complete Technical Documentation

## 1. Executive Summary

The **CampusOS Exam Engine** is a full-stack examination and question bank management module developed for the CampusOS Learning Management System (LMS). It allows faculty to create and manage exams, maintain exam-specific question banks supporting both Multiple Choice Questions (MCQ) and Descriptive questions, and utilize an **AI-driven Question Paper PDF Import** engine powered by Google Gemini to automatically extract questions and generate full exams in seconds.

---

## 2. Technology Stack

### Frontend
- **Framework:** React 19 + TypeScript
- **Build Tool:** Vite
- **Styling:** Tailwind CSS v4
- **State & Communication:** Native React Hooks (`useState`, `useEffect`, `useRef`), Fetch API, Vite Dev Server Proxy

### Backend
- **Runtime & Framework:** Node.js (v24) + Express.js (v5)
- **Database & ODM:** MongoDB (v8.3) + Mongoose (v9)
- **File Handling:** Multer (memory storage)
- **PDF Extraction:** `pdf-parse` (Uint8Array buffer parsing)
- **AI Integration:** Google Gemini API (`gemini-3.5-flash-lite`, `gemini-3.5-flash`, `gemini-3.8-flash`) + OpenAI compatibility + Smart Document Heuristic Parser fallback

---

## 3. Architecture Overview

```mermaid
graph TD
    A["Faculty User Interface (React + Vite)"] -->|"HTTP / REST API"| B["Express Backend Server (Port 5000)"]
    
    subgraph "Backend Services"
        B --> C["Exam Routes (/api/exams)"]
        B --> D["Question Routes (/api/questions)"]
        B --> E["AI Routes (/api/ai)"]
        E --> F["AI Exam Service"]
        F --> G["pdf-parse Engine"]
        F --> H["Google Gemini AI API"]
        F --> I["Smart Document Fallback Parser"]
    end
    
    subgraph "Persistence Layer"
        C --> J[("MongoDB Database")]
        D --> J
        E --> J
        F --> J
        J --> K["Exam Collection"]
        J --> L["Question Collection"]
    end
```

---

## 4. MongoDB Data Models

### 4.1. Exam Model (`backend/models/Exam.js`)
Represents an academic examination.

| Field | Type | Attributes | Description |
|---|---|---|---|
| `title` | `String` | Required, Trimmed | Title of the exam (e.g. "Data Structures Midterm 2026") |
| `description` | `String` | Optional, Trimmed | Instructions or syllabus details |
| `course` | `String` | Trimmed, Default: `"General"` | Associated course/subject code or name |
| `duration` | `Number` | Required, Min: `1`, Default: `60` | Exam duration in minutes |
| `totalMarks` | `Number` | Min: `0`, Default: `100` | Maximum possible marks for the exam |
| `status` | `String` | Enum: `['Draft', 'Published', 'Completed']`, Default: `'Draft'` | Publication status |
| `createdAt` / `updatedAt` | `Date` | Managed by Mongoose | Timestamps for record creation and updates |

### 4.2. Question Model (`backend/models/Question.js`)
Represents individual questions associated with an exam.

| Field | Type | Attributes | Description |
|---|---|---|---|
| `exam` | `ObjectId` | Required, Ref: `"Exam"` | Foreign reference to the owning Exam |
| `questionText` | `String` | Required, Trimmed | The actual question prompt |
| `questionType` | `String` | Enum: `['MCQ', 'Descriptive']`, Required | The type of question |
| `options` | `[String]` | Default: `[]` | Array of choices (required for `MCQ`, min 2; empty for `Descriptive`) |
| `correctAnswer` | `String` | Trimmed, Default: `""` | The designated correct option for `MCQ`; empty for `Descriptive` |
| `marks` | `Number` | Required, Min: `1` | Marks allocated to the question |
| `createdAt` / `updatedAt` | `Date` | Managed by Mongoose | Timestamps for record creation and updates |

### 4.3. ExamAttempt Model (`backend/models/ExamAttempt.js`)
Represents an individual student's test session submission and evaluation.

| Field | Type | Attributes | Description |
|---|---|---|---|
| `_id` | `ObjectId` | Auto-generated | Unique identifier for the submission |
| `exam` | `ObjectId` | Required, Ref: `"Exam"` | Reference to the exam taken |
| `examTitle` | `String` | Required | Snapshot of exam title |
| `course` | `String` | Default: `"General"` | Subject or course name |
| `studentName` | `String` | Required, Trimmed | Full name of the candidate |
| `studentRollNo` | `String` | Required, Trimmed | Candidate's roll / registration number |
| `studentEmail` | `String` | Trimmed | Candidate's email address |
| `answers` | `[Object]` | Embedded array | Array of answers: question ref, questionText, questionType, selectedAnswer, correctAnswer, isCorrect, marksAwarded, maxMarks |
| `totalScore` | `Number` | Default: 0 | Auto-evaluated score earned from correct MCQs |
| `totalMaxMarks` | `Number` | Default: 0 | Sum of maximum marks for all questions in the exam |
| `percentage` | `Number` | Calculated | Percentage score achieved |
| `status` | `String` | Enum: `['Submitted', 'Graded']` | Evaluation status |
| `submittedAt` | `Date` | Default: `Date.now` | Precise submission timestamp |

---

## 5. Comprehensive API Endpoint Reference

All endpoints are prefixed with `/api`.

### 5.1. Exam Management Endpoints

#### `POST /api/exams`
Creates a new examination record.
- **Request Body (JSON):**
  ```json
  {
    "title": "Computer Networks Final",
    "course": "CS401",
    "duration": 90,
    "totalMarks": 100,
    "description": "Comprehensive final examination covering OSI and TCP/IP models."
  }
  ```
- **Responses:**
  - `201 Created`: Returns `{ message: "Exam created successfully", exam: { ... } }`
  - `400 Bad Request`: If `title` is missing or validation fails.

#### `GET /api/exams`
Lists all exams, ordered newest first (`createdAt: -1`).
- **Responses:**
  - `200 OK`: Array of exam objects `[ { ... }, ... ]`

#### `GET /api/exams/:id`
Retrieves a single exam by its MongoDB ObjectId.
- **Responses:**
  - `200 OK`: Exam object.
  - `400 Bad Request`: Invalid ObjectId format.
  - `404 Not Found`: Exam not found.

#### `PATCH /api/exams/:id/status`
Updates an exam's status between **Live** (open for student attempts) and **Closed** (submissions locked).
- **Request Body (JSON):**
  ```json
  {
    "status": "Live" // Allowed: "Draft", "Live", "Closed", "Published", "Completed"
  }
  ```
- **Responses:**
  - `200 OK`: Returns `{ message: "Exam status successfully updated to Live", exam: { ... } }`
  - `400 Bad Request`: Invalid status value or malformed ObjectId.
  - `404 Not Found`: Exam not found.

#### `PATCH /api/exams/:id`
Updates general exam parameters (title, description, course, duration, totalMarks, status).
- **Responses:**
  - `200 OK`: Updated exam record.
  - `400 Bad Request`: Validation failure.
  - `404 Not Found`: Exam not found.

#### `DELETE /api/exams/:id`
Deletes an exam and performs **cascade deletion** on all questions associated with that exam.
- **Responses:**
  - `200 OK`: `{ message: "Exam and associated questions deleted successfully" }`
  - `400 Bad Request`: Invalid ObjectId format.
  - `404 Not Found`: Exam not found.

---

### 5.2. Question Bank Endpoints

#### `POST /api/exams/:examId/questions`
Creates a question associated with `:examId`.
- **Validation Rules:**
  - Verifies that `:examId` is a valid ObjectId and the target Exam exists in MongoDB.
  - `questionText` must be a non-empty string.
  - `questionType` must be either `"MCQ"` or `"Descriptive"`.
  - `marks` must be a positive number (`>= 1`).
  - **MCQ Specific Rules:**
    - Must provide `options` array with at least 2 non-empty options.
    - Must provide `correctAnswer` that matches one of the options.
  - **Descriptive Specific Rules:**
    - `options` is automatically sanitized to `[]`.
    - `correctAnswer` is automatically sanitized to `""`.
- **Request Body (MCQ Example):**
  ```json
  {
    "questionText": "What is the default port for HTTP?",
    "questionType": "MCQ",
    "options": ["21", "22", "80", "443"],
    "correctAnswer": "80",
    "marks": 2
  }
  ```
- **Responses:**
  - `201 Created`: `{ message: "Question created successfully", question: { ... } }`
  - `400 Bad Request`: Validation failure (missing text, missing options, answer mismatch).
  - `404 Not Found`: Exam `:examId` does not exist.

#### `GET /api/exams/:examId/questions`
Fetches all questions belonging to a specific exam.
- **Responses:**
  - `200 OK`: Array of question objects.
  - `400 Bad Request`: Invalid exam ID.
  - `404 Not Found`: Exam not found.

#### `GET /api/questions`
Lists all questions across all exams with populated exam title and course. Used for global counters and analytics.
- **Responses:**
  - `200 OK`: Array of question objects.

#### `GET /api/questions/:id`
Fetches a single question by ID.
- **Responses:**
  - `200 OK`: Question object.
  - `404 Not Found`: Question not found.

#### `PATCH /api/questions/:id`
Updates fields of an existing question (`questionText`, `questionType`, `options`, `correctAnswer`, `marks`, or `exam`).
- **Behavior:**
  - If question type transitions from `MCQ` to `Descriptive`, options and correct answers are automatically cleared.
  - If updated to `MCQ`, option count and answer matching constraints are strictly enforced.
- **Responses:**
  - `200 OK`: `{ message: "Question updated successfully", question: { ... } }`
  - `400 Bad Request`: Validation failure.
  - `404 Not Found`: Question not found.

#### `DELETE /api/questions/:id`
Deletes a specific question by ID.
- **Responses:**
  - `200 OK`: `{ message: "Question deleted successfully" }`
  - `404 Not Found`: Question not found.

### 5.3. Student Exam Taking & Evaluation Endpoints

#### `GET /api/student/exams/:examId/questions`
Retrieves questions for candidate examination.
- **Security:** Excludes `correctAnswer` (`.select("-correctAnswer")`) so answers cannot be inspected in client browser tools.
- **Access Control:** Returns `403 Forbidden` if the exam has been marked `Closed` by faculty.
- **Responses:**
  - `200 OK`: `{ exam: { ... }, questions: [ ... ] }`
  - `403 Forbidden`: If exam is closed.

#### `POST /api/exams/:examId/attempts`
Submits a student's completed exam answers.
- **Auto-Evaluation:** Automatically scores MCQs by comparing `selectedAnswer` with `correctAnswer` in MongoDB and computes `totalScore`, `totalMaxMarks`, and `percentage`.
- **Access Control:** Returns `403 Forbidden` if the exam has been marked `Closed` by faculty.
- **Request Body (JSON):**
  ```json
  {
    "studentName": "Alex Johnson",
    "studentRollNo": "CS2026-042",
    "studentEmail": "alex@campus.edu",
    "answers": [
      { "questionId": "672f...", "answer": "B. Stack" },
      { "questionId": "672f...", "answer": "Object-oriented programming..." }
    ]
  }
  ```
- **Responses:**
  - `201 Created`: `{ message: "Exam submitted and evaluated successfully", attempt: { ... } }`
  - `403 Forbidden`: If exam is closed.

#### `GET /api/attempts`
Retrieves student submissions across all exams (used in the Faculty Results tab). Supports `?examId=` query filter.
- **Responses:**
  - `200 OK`: Array of student attempt objects.

#### `GET /api/attempts/:id`
Retrieves full answer sheet details for a specific student attempt.
- **Responses:**
  - `200 OK`: Attempt object with populated exam details and answer-by-answer breakdown.

---

### 5.4. AI Question Paper Processing Endpoints

#### `POST /api/ai/upload-exam-pdf`
Uploads a question paper PDF document, analyzes it with AI, and automatically generates the exam and its question bank.
- **Content-Type:** `multipart/form-data`
- **Parameters:**
  - `file` *(Required)*: PDF file binary.
  - `apiKey` *(Optional)*: Faculty-provided Gemini or OpenAI API key.
  - `examTitle` *(Optional)*: Title override (auto-detected if blank).
  - `course` *(Optional)*: Course/subject override.
  - `duration` *(Optional)*: Duration in minutes.
  - `totalMarks` *(Optional)*: Max marks override.
  - `targetExamId` *(Optional)*: If provided, appends extracted questions to an existing exam instead of creating a new one.
  - `previewOnly` *(Optional)*: If `true`, returns parsed data without persisting to the database.
- **Responses:**
  - `201 Created`:
    ```json
    {
      "success": true,
      "message": "Successfully created exam \"Operating Systems Midterm\" with 8 questions using Google Gemini AI.",
      "exam": {
        "_id": "672f4e8b3a01...",
        "title": "Operating Systems Midterm",
        "course": "CS301",
        "duration": 90,
        "totalMarks": 50,
        "status": "Draft"
      },
      "questions": [
        {
          "_id": "672f4e8b3a02...",
          "exam": "672f4e8b3a01...",
          "questionText": "Which algorithm is non-preemptive?",
          "questionType": "MCQ",
          "options": ["Round Robin", "First Come First Served", "SRTF", "Priority"],
          "correctAnswer": "First Come First Served",
          "marks": 2
        }
      ],
      "count": 8,
      "provider": "Google Gemini AI"
    }
    ```
  - `400 Bad Request`: File missing, non-PDF file, or unreadable document.

#### `GET /api/ai/status`
Checks the active AI configuration on the server.
- **Responses:**
  - `200 OK`:
    ```json
    {
      "hasGeminiKey": true,
      "hasOpenAIKey": false,
      "defaultProvider": "Google Gemini AI"
    }
    ```

---

## 6. Frontend Features & User Experience

The frontend is implemented in `frontend/src/App.tsx` and features three primary tabs:

### 6.1. Dashboard Tab
- **Real-time Stat Cards:** Displays live counts of Total Exams, Question Bank items, and Active Proctoring sessions.
- **Quick Action Launcher:** One-click shortcuts to launch **"AI Exam from PDF"**, **"Create Exam Manually"**, or **"Manage Question Bank"**.
- **Existing Exams Overview:** Quick table of recent exams with an **"Open Questions"** shortcut.

### 6.2. Exams Tab
- **AI Exam Generator (Upload PDF):**
  - Prominent indigo card with a drag-and-drop / file selector zone.
  - Shows selected file name and size with a one-click remove option.
  - Collapsible **"Optional Settings"** section allowing faculty to specify a title override, course code, or enter an ad-hoc Gemini API key.
  - Animated spinner feedback during AI processing (`Extracting & Creating Exam...`).
  - Automatically redirects faculty to the Question Bank upon completion.
- **Manual Exam Creator:** Form to configure Exam Title, Subject, Duration, Total Marks, and Instructions.
- **Exams Table:** Displays all created exams, duration, marks, status badge (`Draft`), and actions (`Manage Questions`, `Delete`).

### 6.3. Question Bank Tab
- **Target Exam Selector:** Dropdown displaying exams with duration, max marks, and active question count.
- **AI Import Button:** Modal allowing faculty to upload a PDF and append questions directly into the currently selected exam.
- **Dual-Mode Question Editor:**
  - Handles both **Creation** and **In-Place Editing**.
  - **Dynamic MCQ Builder:** Allows adding and deleting options (min 2), custom option text, and selecting the correct answer using inline radio buttons or an explicit dropdown selector.
  - **Descriptive Indicator:** Automatically hides option controls and explains grading behavior for descriptive questions.
- **Question Cards:**
  - Visual badges for Question Type (`MCQ` in purple, `Descriptive` in amber) and Marks.
  - Formatted option list with correct answer highlighted with a green border, checkmark, and badge.
  - Quick **Edit** and **Delete** actions.

---

## 7. Verification & Automated Testing

The project includes an end-to-end automated test suite in `backend/test_api.js`.

### Running Tests
```bash
cd backend
npm test
```

### Coverage (40/40 Passing Tests)
1. `POST /api/exams` — Exam creation and schema validation.
2. `GET /api/exams` — List retrieval and order.
3. `POST /api/exams/:examId/questions` (MCQ) — Options storage and answer matching.
4. `POST /api/exams/:examId/questions` (Descriptive) — Option suppression and text storage.
5. Error cases: Invalid exam ID format (`400`), non-existent exam ID (`404`), empty text (`400`), negative/zero marks (`400`), invalid type (`400`).
6. MCQ edge cases: Fewer than 2 options (`400`), missing correct answer (`400`), correct answer mismatch (`400`).
7. `GET /api/exams/:examId/questions` — Correct question filtering by exam reference.
8. `PATCH /api/questions/:id` — Updating question text, marks, and options.
9. `DELETE /api/questions/:id` — Single question deletion and 404 verification.
10. `GET /api/ai/status` — Status reporting.
11. `POST /api/ai/upload-exam-pdf` (no file) — `400 Bad Request`.
12. `POST /api/ai/upload-exam-pdf` (sample PDF) — Full PDF parsing, AI extraction, and MongoDB creation verification.
13. Frontend TypeScript build validation: `tsc -b && vite build` (zero compiler or bundling errors).

---

## 8. Configuration Guide

To configure the environment variables, copy `.env.example` to `.env`:

```env
PORT=5000
MONGO_URI=mongodb://127.0.0.1:27017/campusos_exam_demo

# Optional: Google Gemini API key for advanced AI question extraction
# Obtain key at https://aistudio.google.com/
GEMINI_API_KEY=your_gemini_api_key_here

# Optional: OpenAI API key (alternative provider)
OPENAI_API_KEY=
```

