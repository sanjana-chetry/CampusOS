const Exam = require("../models/Exam");
const Question = require("../models/Question");

/**
 * Extract raw text from a PDF Buffer
 */
async function extractTextFromPdf(buffer) {
  try {
    const { PDFParse } = require("pdf-parse");
    const uint8Data = new Uint8Array(buffer);
    const parser = new PDFParse(uint8Data);
    await parser.load();
    const result = await parser.getText();
    return result.text || "";
  } catch (error) {
    throw new Error(`Failed to parse PDF file: ${error.message}`);
  }
}

/**
 * Clean and parse JSON text that might be wrapped in Markdown code fences
 */
function cleanAndParseJson(rawText) {
  let cleaned = rawText.trim();
  if (cleaned.startsWith("```json")) {
    cleaned = cleaned.replace(/^```json\s*/, "").replace(/```\s*$/, "");
  } else if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```\s*/, "").replace(/```\s*$/, "");
  }
  return JSON.parse(cleaned.trim());
}

/**
 * Extract Exam and Questions using Google Gemini API
 */
async function extractWithGemini(pdfText, apiKey) {
  const prompt = `You are an expert academic exam analyzer.
Analyze the following text extracted from a question paper PDF.
Extract the exam metadata and all questions (both MCQ and Descriptive).

Ensure:
1. Question types must be strictly either "MCQ" or "Descriptive".
2. For MCQ questions:
   - "options" must be an array of at least 2 distinct option strings (e.g. ["Oxygen", "Carbon", "Nitrogen", "Hydrogen"]). Do not prefix with A, B, C, D in the option string.
   - "correctAnswer" must be the exact string of the correct option. If not explicitly specified in the paper, determine the correct answer based on domain knowledge.
3. For Descriptive questions:
   - "options" must be an empty array [].
   - "correctAnswer" must be an empty string "".
4. "marks" must be a positive number for each question (infer from question paper if noted, e.g. [5M] = 5, or default to 2 for MCQ and 5 for Descriptive).
5. "duration" must be in minutes (default 60 if not specified).
6. "totalMarks" should equal the sum of marks or paper maximum marks.

Return ONLY a valid JSON object matching this schema:
{
  "title": "Exam Title",
  "course": "Course or Subject Name",
  "duration": 60,
  "totalMarks": 100,
  "description": "Any general instructions or overview",
  "questions": [
    {
      "questionText": "Question text here...",
      "questionType": "MCQ",
      "options": ["Option 1", "Option 2", "Option 3", "Option 4"],
      "correctAnswer": "Option 1",
      "marks": 2
    },
    {
      "questionText": "Explain the working principle of...",
      "questionType": "Descriptive",
      "options": [],
      "correctAnswer": "",
      "marks": 5
    }
  ]
}

Question paper text:
${pdfText.slice(0, 30000)}
`;

  // Try active Gemini models
  const models = [
    "gemini-3.5-flash-lite",
    "gemini-3.5-flash",
    "gemini-3.8-flash",
    "gemini-flash-latest",
  ];
  let lastError = null;

  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.2,
          },
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error?.message || `Gemini API returned status ${response.status}`);
      }

      const data = await response.json();
      const content = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!content) {
        throw new Error("No content received from Gemini API");
      }

      return cleanAndParseJson(content);
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError || new Error("Failed to call Gemini API");
}

/**
 * Extract Exam and Questions using OpenAI API
 */
async function extractWithOpenAI(pdfText, apiKey) {
  const prompt = `You are an expert academic exam analyzer.
Analyze the following text extracted from a question paper PDF.
Extract the exam metadata and all questions (MCQ and Descriptive).

Rules:
- "questionType" must be "MCQ" or "Descriptive".
- For MCQ: "options" must have at least 2 options, "correctAnswer" must match one option.
- For Descriptive: "options" is [], "correctAnswer" is "".
- "marks" is a positive number.

Return ONLY a valid JSON object matching:
{
  "title": "string",
  "course": "string",
  "duration": number,
  "totalMarks": number,
  "description": "string",
  "questions": [
    {
      "questionText": "string",
      "questionType": "MCQ" | "Descriptive",
      "options": ["string"],
      "correctAnswer": "string",
      "marks": number
    }
  ]
}

Question paper text:
${pdfText.slice(0, 30000)}
`;

  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      messages: [
        { role: "system", content: "You output valid JSON conforming strictly to the requested schema." },
        { role: "user", content: prompt },
      ],
      response_format: { type: "json_object" },
      temperature: 0.2,
    }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error?.message || `OpenAI API returned status ${response.status}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error("No response from OpenAI");

  return cleanAndParseJson(content);
}

/**
 * Smart Local Heuristic Parser
 * Parses question papers when no external AI API key is configured or offline
 */
function extractWithHeuristics(pdfText, defaultTitle = "Extracted Exam") {
  const lines = pdfText
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  // Extract title and course from header
  let title = defaultTitle;
  let course = "General";
  let duration = 60;
  let totalMarks = 100;

  for (let i = 0; i < Math.min(lines.length, 10); i++) {
    const line = lines[i];
    if (/examination|exam|midterm|final|quiz|test/i.test(line) && line.length < 80) {
      title = line.replace(/[:\-]/g, " ").trim();
    }
    if (/subject|course|paper/i.test(line)) {
      const parts = line.split(/[:\-]/);
      if (parts[1]) course = parts[1].trim();
    }
    if (/time|duration/i.test(line)) {
      const match = line.match(/(\d+)\s*(?:hrs|hour|mins|minutes)/i);
      if (match) {
        const val = parseInt(match[1]);
        duration = /hour|hr/i.test(line) ? val * 60 : val;
      }
    }
    if (/max(?:imum)?\s*marks|total\s*marks/i.test(line)) {
      const match = line.match(/(\d+)/);
      if (match) totalMarks = parseInt(match[1]);
    }
  }

  // Regex to split questions by leading question indicators like:
  // "1.", "Q1.", "Question 1:", "1)", etc.
  const questionPattern = /(?:^|\n)(?:Q(?:uestion)?\s*\.?\s*(\d+)[\.:\)]|(\d+)[\.:\)])\s+/gi;
  const questions = [];

  const matches = [];
  let m;
  while ((m = questionPattern.exec(pdfText)) !== null) {
    matches.push({
      index: m.index,
      num: m[1] || m[2],
      fullMatch: m[0],
    });
  }

  if (matches.length > 0) {
    for (let i = 0; i < matches.length; i++) {
      const start = matches[i].index + matches[i].fullMatch.length;
      const end = i + 1 < matches.length ? matches[i + 1].index : pdfText.length;
      const qBlock = pdfText.slice(start, end).trim();

      // Look for MCQ options like (A), (B), (C), (D) or A., B., C., D. or A), B)
      const optionMatches = [];
      const optRegex = /(?:^|\n)\s*(?:\(?([A-Da-d])\)|\b([A-Da-d])[\.\)])\s+([^\n]+)/g;
      let optMatch;
      while ((optMatch = optRegex.exec(qBlock)) !== null) {
        optionMatches.push(optMatch[3].trim());
      }

      // Check marks in block like [5 marks] or (10 M) or [2]
      let qMarks = 2;
      const marksMatch = qBlock.match(/\[\s*(\d+)\s*(?:marks?|m)?\s*\]|\(\s*(\d+)\s*(?:marks?|m)?\s*\)/i);
      if (marksMatch) {
        qMarks = parseInt(marksMatch[1] || marksMatch[2]);
      }

      // Clean question text (remove options from text if MCQ)
      let qText = qBlock;
      if (optionMatches.length >= 2) {
        const firstOptIndex = qBlock.search(/(?:^|\n)\s*(?:\(?[A-Da-d]\)|\b[A-Da-d][\.\)])\s+/);
        if (firstOptIndex > 0) {
          qText = qBlock.slice(0, firstOptIndex).trim();
        }
      }

      // Remove marks suffix, page numbers and footer notes from question text
      qText = qText
        .replace(/\[\s*\d+\s*(?:marks?|m)?\s*\]|\(\s*\d+\s*(?:marks?|m)?\s*\)/gi, "")
        .replace(/--\s*\d+\s*of\s*\d+\s*--/gi, "")
        .replace(/Page\s*\d+(?:\s*of\s*\d+)?/gi, "")
        .trim();

      if (qText.length > 3) {
        if (optionMatches.length >= 2) {
          // Check for explicit answer marker like "Answer: B" or "Ans: C"
          let detectedAnswer = "";
          const ansMarker = qBlock.match(/(?:Answer|Ans|Correct)\s*[:\-]\s*\(?([A-Da-d])\)?/i);
          if (ansMarker) {
            const idx = ansMarker[1].toUpperCase().charCodeAt(0) - 65;
            if (idx >= 0 && idx < optionMatches.length) {
              detectedAnswer = optionMatches[idx];
            }
          }
          questions.push({
            questionText: qText,
            questionType: "MCQ",
            options: optionMatches,
            correctAnswer: detectedAnswer, // Never assume first option is correct
            difficulty: "Medium",
            marks: qMarks || 2,
          });
        } else {
          questions.push({
            questionText: qText,
            questionType: "Descriptive",
            options: [],
            correctAnswer: "",
            difficulty: "Medium",
            marks: qMarks || 5,
          });
        }
      }
    }
  }

  // Fallback: If no numbered questions detected, split by double newlines
  if (questions.length === 0) {
    const paragraphs = pdfText
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter((p) => p.length > 15);

    paragraphs.slice(1, 10).forEach((p, idx) => {
      questions.push({
        questionText: p.slice(0, 300),
        questionType: "Descriptive",
        options: [],
        correctAnswer: "",
        marks: 5,
      });
    });
  }

  return {
    title,
    course,
    duration: duration || 60,
    totalMarks: totalMarks || 100,
    description: "Extracted automatically from question paper document.",
    questions,
  };
}

/**
 * OCR + Extraction for Scanned PDFs using Gemini Multimodal
 */
async function extractScannedPdfWithGemini(pdfBuffer, apiKey) {
  const base64Pdf = pdfBuffer.toString("base64");
  const prompt = `Perform OCR on this scanned question paper PDF and extract all questions (MCQ and Descriptive) with difficulty ("Easy", "Medium", "Hard").
For MCQs, only set "correctAnswer" if you are certain or it is marked; otherwise set "correctAnswer": "".
Return ONLY valid JSON:
{
  "title": "Exam Title",
  "course": "Course Name",
  "duration": 60,
  "totalMarks": 100,
  "description": "Instructions",
  "questions": [
    { "questionText": "...", "questionType": "MCQ", "options": ["..."], "correctAnswer": "", "difficulty": "Medium", "marks": 2 }
  ]
}`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${apiKey}`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            { inlineData: { mimeType: "application/pdf", data: base64Pdf } },
          ],
        },
      ],
      generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
    }),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error?.message || `Gemini OCR failed with status ${response.status}`);
  }

  const data = await response.json();
  const content = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!content) throw new Error("No OCR content received from Gemini");
  return cleanAndParseJson(content);
}

/**
 * Generate structured questions from Syllabus / Study Material
 */
async function generateQuestionsFromSyllabus({
  syllabusText = "",
  pdfBuffer = null,
  course = "General",
  count = 10,
  difficulty = "Mixed",
  questionTypes = "Mixed",
  customApiKey = "",
}) {
  let sourceText = (syllabusText || "").trim();
  if (pdfBuffer) {
    const extracted = await extractTextFromPdf(pdfBuffer).catch(() => "");
    sourceText = `${sourceText}\n${extracted}`.trim();
  }
  if (!sourceText || sourceText.length < 15) {
    throw new Error("Please provide syllabus text or a readable study material PDF.");
  }

  const geminiKey = customApiKey || process.env.GEMINI_API_KEY;
  const openAiKey = customApiKey?.startsWith("sk-") ? customApiKey : process.env.OPENAI_API_KEY;

  if (geminiKey && !geminiKey.startsWith("sk-")) {
    const prompt = `You are an expert college professor creating an examination for "${course}".
Based strictly on the syllabus/study material below, generate ${count} high-quality questions.
Target difficulty: ${difficulty}. Question types: ${questionTypes}.
Classify each question's difficulty as "Easy", "Medium", or "Hard".
For MCQ questions, provide 4 distinct options and the exact correctAnswer string.
For Descriptive questions, set options to [] and correctAnswer to "".
Return ONLY JSON:
{
  "questions": [
    { "questionText": "...", "questionType": "MCQ", "options": ["A","B","C","D"], "correctAnswer": "A", "difficulty": "Medium", "marks": 2 }
  ]
}
Material:
${sourceText.slice(0, 25000)}`;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${geminiKey}`;
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.4 },
      }),
    });
    if (response.ok) {
      const data = await response.json();
      const content = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (content) {
        const parsed = cleanAndParseJson(content);
        return {
          questions: validateAndSanitizeQuestions(parsed.questions || []),
          provider: "Google Gemini AI",
        };
      }
    }
  } else if (openAiKey) {
    const parsed = await extractWithOpenAI(
      `Generate ${count} (${difficulty}, ${questionTypes}) questions for ${course} from this syllabus:\n${sourceText}`,
      openAiKey
    );
    return {
      questions: validateAndSanitizeQuestions(parsed.questions || []),
      provider: "OpenAI GPT",
    };
  }

  // Deterministic topic-based fallback when no external AI key is configured
  const sentences = sourceText
    .split(/[\n\.;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 20)
    .slice(0, Math.min(Number(count) || 5, 15));

  const generated = sentences.map((topic, idx) => ({
    questionText: `Explain the key concepts, principles, and applications of: "${topic.slice(0, 140)}".`,
    questionType: "Descriptive",
    options: [],
    correctAnswer: "",
    difficulty: idx % 3 === 0 ? "Easy" : idx % 3 === 1 ? "Medium" : "Hard",
    marks: 5,
    needsReview: true,
    validationWarnings: ["Generated via local syllabus parser — review before publishing."],
  }));

  return {
    questions: generated,
    provider: "Local Syllabus Parser (Configure GEMINI_API_KEY for full AI generation)",
  };
}

function validateAndSanitizeQuestions(rawQuestions) {
  return (rawQuestions || [])
    .map((q) => {
      const qText = (q.questionText || "").trim();
      const qType = q.questionType === "MCQ" ? "MCQ" : "Descriptive";
      const qMarks = Number(q.marks) > 0 ? Number(q.marks) : qType === "MCQ" ? 2 : 5;
      const difficulty = ["Easy", "Medium", "Hard"].includes(q.difficulty) ? q.difficulty : "Medium";

      if (!qText) return null;

      if (qType === "MCQ") {
        const rawOptions = Array.isArray(q.options) ? q.options : [];
        const cleanOpts = rawOptions.map((o) => String(o).trim()).filter((o) => o.length > 0);

        if (cleanOpts.length < 2) {
          return {
            questionText: qText,
            questionType: "Descriptive",
            options: [],
            correctAnswer: "",
            difficulty,
            marks: qMarks,
            needsReview: true,
            validationWarnings: ["Converted to Descriptive because fewer than 2 options were found."],
          };
        }

        const ans = (q.correctAnswer || "").trim();
        const hasValidAnswer = Boolean(ans && cleanOpts.includes(ans));
        return {
          questionText: qText,
          questionType: "MCQ",
          options: cleanOpts,
          correctAnswer: hasValidAnswer ? ans : "",
          difficulty,
          marks: qMarks,
          needsReview: !hasValidAnswer,
          validationWarnings: hasValidAnswer
            ? []
            : ["No verified correct answer found — faculty must select the correct option before saving."],
        };
      }

      return {
        questionText: qText,
        questionType: "Descriptive",
        options: [],
        correctAnswer: "",
        difficulty,
        marks: qMarks,
        needsReview: false,
        validationWarnings: [],
      };
    })
    .filter(Boolean);
}

/**
 * Main Pipeline: Processes uploaded PDF and creates/returns Exam and Questions
 */
async function processAndCreateExamFromPdf(pdfBuffer, options = {}) {
  const {
    customApiKey = "",
    examTitleOverride = "",
    courseOverride = "",
    durationOverride = null,
    totalMarksOverride = null,
    targetExamId = null,
    saveToDb = true,
  } = options;

  const geminiKey = customApiKey || process.env.GEMINI_API_KEY;
  const openAiKey = customApiKey?.startsWith("sk-") ? customApiKey : process.env.OPENAI_API_KEY;

  // 1. Extract raw text from PDF (with OCR fallback for scanned PDFs when Gemini key is available)
  let pdfText = await extractTextFromPdf(pdfBuffer).catch(() => "");
  let extractedData = null;
  let providerUsed = "heuristic-parser";

  if (!pdfText || pdfText.trim().length < 20) {
    if (geminiKey && !geminiKey.startsWith("sk-")) {
      extractedData = await extractScannedPdfWithGemini(pdfBuffer, geminiKey);
      providerUsed = "Google Gemini Vision OCR";
    } else {
      throw new Error(
        "The uploaded PDF appears to be a scanned image-only PDF. Please configure GEMINI_API_KEY to enable OCR extraction."
      );
    }
  } else if (geminiKey && !geminiKey.startsWith("sk-")) {
    try {
      extractedData = await extractWithGemini(pdfText, geminiKey);
      providerUsed = "Google Gemini AI";
    } catch (err) {
      console.warn("Gemini extraction failed, falling back to heuristic parser:", err.message);
      extractedData = extractWithHeuristics(pdfText, examTitleOverride || "AI Exam");
      providerUsed = `Local Parser (Gemini Error: ${err.message})`;
    }
  } else if (openAiKey) {
    try {
      extractedData = await extractWithOpenAI(pdfText, openAiKey);
      providerUsed = "OpenAI GPT";
    } catch (err) {
      console.warn("OpenAI extraction failed, falling back to heuristic parser:", err.message);
      extractedData = extractWithHeuristics(pdfText, examTitleOverride || "AI Exam");
      providerUsed = `Local Parser (OpenAI Error: ${err.message})`;
    }
  } else {
    extractedData = extractWithHeuristics(pdfText, examTitleOverride || "AI Extracted Exam");
    providerUsed = "Smart Document Parser (Add GEMINI_API_KEY for Advanced AI)";
  }

  // 3. Apply Overrides
  if (examTitleOverride) extractedData.title = examTitleOverride.trim();
  if (courseOverride) extractedData.course = courseOverride.trim();
  if (durationOverride) extractedData.duration = Number(durationOverride);
  if (totalMarksOverride) extractedData.totalMarks = Number(totalMarksOverride);

  // 4. Sanitize and Validate Questions (never assume first option is correct)
  const sanitizedQuestions = validateAndSanitizeQuestions(extractedData.questions || []);

  if (sanitizedQuestions.length === 0) {
    throw new Error("No questions could be extracted from the document. Please verify the PDF format.");
  }

  // 5. Save to MongoDB if requested (skip MCQs that still lack a verified correctAnswer)
  let savedExam = null;
  let savedQuestions = [];

  if (saveToDb) {
    if (targetExamId) {
      savedExam = await Exam.findById(targetExamId);
      if (!savedExam) throw new Error("Target exam not found");
    } else {
      const totalMarksCalculated = sanitizedQuestions.reduce((sum, q) => sum + q.marks, 0);
      savedExam = new Exam({
        title: extractedData.title || "AI Generated Exam",
        course: extractedData.course || "General",
        duration: extractedData.duration || 60,
        totalMarks: extractedData.totalMarks || Math.max(totalMarksCalculated, 100),
        description: extractedData.description || `Generated from PDF question paper (${sanitizedQuestions.length} questions).`,
        status: "Draft",
      });
      await savedExam.save();
    }

    for (const q of sanitizedQuestions) {
      if (q.questionType === "MCQ" && (!q.correctAnswer || !q.options.includes(q.correctAnswer))) {
        continue; // Do not persist unverified MCQ without a valid answer
      }
      const newQ = new Question({
        exam: savedExam._id,
        course: savedExam.course || "General",
        difficulty: q.difficulty || "Medium",
        questionText: q.questionText,
        questionType: q.questionType,
        options: q.options,
        correctAnswer: q.correctAnswer,
        marks: q.marks,
      });
      const saved = await newQ.save();
      savedQuestions.push(saved);
    }
  }

  return {
    exam: savedExam || {
      title: extractedData.title,
      course: extractedData.course,
      duration: extractedData.duration,
      totalMarks: extractedData.totalMarks,
      description: extractedData.description,
    },
    questions: savedQuestions.length > 0 ? savedQuestions : sanitizedQuestions,
    count: savedQuestions.length > 0 ? savedQuestions.length : sanitizedQuestions.length,
    provider: providerUsed,
    rawTextLength: pdfText.length,
  };
}

module.exports = {
  extractTextFromPdf,
  processAndCreateExamFromPdf,
  generateQuestionsFromSyllabus,
  validateAndSanitizeQuestions,
};
