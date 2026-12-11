export type Role = "Admin" | "Teacher" | "Student";

export interface Department {
  _id: string;
  name: string;
  code: string;
  description?: string;
}

export interface Semester {
  _id: string;
  name: string;
  number: number;
  department?: Department | string | null;
}

export interface Section {
  _id: string;
  name: string;
  department: Department | string;
  semester: Semester | string;
}

export interface User {
  _id: string;
  name: string;
  email: string;
  role: Role;
  isActive: boolean;
  rollNumber?: string;
  employeeId?: string;
  school?: string;
  department?: Department | null;
  semester?: Semester | null;
  section?: Section | null;
  phone?: string;
  profilePhoto?: string;
  lastLoginAt?: string;
  createdAt?: string;
}

export interface Exam {
  _id: string;
  title: string;
  description?: string;
  course?: string;
  duration: number;
  totalMarks: number;
  status: "Draft" | "Scheduled" | "Published" | "Live" | "Completed" | "Closed";
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
  department?: Department | string | null;
  semester?: Semester | string | null;
  sections?: (Section | string)[];
  randomizeQuestions?: boolean;
  randomizeOptions?: boolean;
  accessCodeEnabled?: boolean;
  accessCodeRequired?: boolean;
  accessCode?: string;
  maxAttempts?: number;
  retakeAuthorized?: boolean;
  fullscreenPolicy?: "warn" | "auto_submit_on_exit" | "strike_limit";
  maxFullscreenExits?: number;
  resultsPublished?: boolean;
  createdAt?: string;
}

export interface Question {
  _id?: string;
  exam?: string | { _id: string; title: string; course?: string } | null;
  isBankQuestion?: boolean;
  course?: string;
  topic?: string;
  difficulty?: "Easy" | "Medium" | "Hard";
  tags?: string[];
  questionText: string;
  questionType: "MCQ" | "Descriptive";
  options: string[];
  correctAnswer?: string;
  marks: number;
  needsReview?: boolean;
  validationWarnings?: string[];
}

export interface AttemptAnswer {
  question: string;
  questionText: string;
  questionType: "MCQ" | "Descriptive";
  selectedAnswer: string;
  correctAnswer?: string;
  isCorrect?: boolean;
  marksAwarded?: number;
  maxMarks: number;
  evaluatorNotes?: string;
}

export interface MarksAuditEntry {
  question: string;
  previousMarks: number;
  newMarks: number;
  changedByName: string;
  reason: string;
  changedAt: string;
}

export interface ExamAttempt {
  _id: string;
  exam: string | { _id: string; title: string; course?: string; resultsPublished?: boolean };
  examTitle: string;
  course: string;
  studentUser?: string | User;
  studentName: string;
  studentRollNo: string;
  studentEmail?: string;
  answers: AttemptAnswer[];
  totalScore?: number;
  totalMaxMarks: number;
  percentage?: number;
  resultsPending?: boolean;
  status: string;
  attemptNumber?: number;
  isLocked?: boolean;
  autoSubmitReason?: string;
  violationsCount?: number;
  tabSwitchesCount?: number;
  fullscreenExitsCount?: number;
  multipleDisplaysDetected?: boolean;
  candidatePhoto?: string;
  isLiveProctored?: boolean;
  faceAbsenceCount?: number;
  multipleFacesCount?: number;
  gazeAwayCount?: number;
  phoneDetected?: boolean;
  audioAnomaliesCount?: number;
  riskScore?: number;
  isFlagged?: boolean;
  proctorNotes?: string;
  marksAuditTrail?: MarksAuditEntry[];
  submittedAt: string;
}

export interface ProctoringIncident {
  _id: string;
  attempt?: string | null;
  exam: string | { _id: string; title: string; course?: string };
  studentUser?: string | { _id: string; name: string; rollNumber?: string; email?: string };
  studentName: string;
  studentRollNo: string;
  incidentType: string;
  severity: "low" | "medium" | "high" | "critical";
  description: string;
  evidenceSnapshot?: string;
  triggeredAutoSubmit: boolean;
  reviewDecision: "pending" | "cleared" | "warning_issued" | "confirmed_violation";
  reviewNotes?: string;
  occurredAt: string;
}

export interface NotificationItem {
  _id: string;
  title: string;
  message: string;
  type: string;
  isRead: boolean;
  createdAt: string;
}

export interface AuditLog {
  _id: string;
  actorName: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  details: Record<string, unknown>;
  ipAddress: string;
  createdAt: string;
}

export interface SystemSettings {
  collegeName: string;
  allowStudentSelfRegistration: boolean;
  defaultFullscreenPolicy: "warn" | "auto_submit_on_exit" | "strike_limit";
  defaultMaxFullscreenExits: number;
  passPercentage: number;
  emailNotificationsEnabled: boolean;
  proctoringEnabledByDefault: boolean;
}

export interface PerformanceAnalytics {
  totalAttempts: number;
  averageMarks: number;
  averagePercentage: number;
  highestMarks: number;
  lowestMarks: number;
  passPercentage: number;
  flaggedCount: number;
  passThreshold: number;
  examBreakdown: {
    examId: string;
    examTitle: string;
    course: string;
    attemptsCount: number;
    averagePercentage: number;
    passPercentage: number;
    flaggedCount: number;
  }[];
}
