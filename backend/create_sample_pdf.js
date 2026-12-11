const fs = require("fs");
const path = require("path");

// Creates a valid minimal PDF 1.4 file containing sample exam text
function createSamplePdf(outputPath) {
  const content = [
    "BT",
    "/F1 12 Tf",
    "50 720 Td",
    "(MIDTERM EXAMINATION 2026) Tj",
    "0 -20 Td",
    "(Subject: Computer Science 101) Tj",
    "0 -20 Td",
    "(Duration: 60 Minutes   Max Marks: 100) Tj",
    "0 -30 Td",
    "(1. What is the time complexity of searching an element in a balanced binary search tree?) Tj",
    "0 -15 Td",
    "(A. O(1)) Tj",
    "0 -15 Td",
    "(B. O(log n)) Tj",
    "0 -15 Td",
    "(C. O(n)) Tj",
    "0 -15 Td",
    "(D. O(n^2)) Tj",
    "0 -30 Td",
    "(2. Which data structure uses LIFO (Last In First Out) order?) Tj",
    "0 -15 Td",
    "(A. Queue) Tj",
    "0 -15 Td",
    "(B. Stack) Tj",
    "0 -15 Td",
    "(C. Array) Tj",
    "0 -15 Td",
    "(D. Tree) Tj",
    "0 -30 Td",
    "(3. Explain the four pillars of Object-Oriented Programming with practical examples. [10 Marks]) Tj",
    "0 -30 Td",
    "(4. Describe the difference between process and thread in operating systems. [5 Marks]) Tj",
    "ET",
  ].join("\n");

  const streamContent = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;

  const pdf = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj
4 0 obj ${streamContent} endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
xref
0 6
0000000000 65535 f 
0000000010 00000 n 
0000000060 00000 n 
0000000115 00000 n 
0000000245 00000 n 
0000000350 00000 n 
trailer << /Size 6 /Root 1 0 R >>
startxref
450
%%EOF`;

  fs.writeFileSync(outputPath, pdf, "latin1");
  console.log(`Sample PDF written to ${outputPath}`);
}

createSamplePdf(path.join(__dirname, "sample_exam.pdf"));

