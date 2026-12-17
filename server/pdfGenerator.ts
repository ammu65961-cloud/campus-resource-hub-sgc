/**
 * Generates a valid, standards-compliant PDF 1.4 document buffer in pure TypeScript
 * so seeded academic resources can be genuinely previewed in-browser and downloaded.
 */

function escapePdfText(input: string): string {
  return input
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function wrapLines(text: string, maxChars: number): string[] {
  const result: string[] = [];
  for (const paragraph of text.split('\n')) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      result.push('');
      continue;
    }
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (candidate.length <= maxChars) {
        current = candidate;
      } else {
        if (current) result.push(current);
        current = word;
      }
    }
    if (current) result.push(current);
  }
  return result;
}

export interface PdfDocumentInput {
  collegeName: string;
  department: string;
  semester: string;
  subjectCode: string;
  subjectName: string;
  category: string;
  title: string;
  author: string;
  sections: Array<{ heading: string; body: string }>;
}

export function generateAcademicPdf(doc: PdfDocumentInput): Buffer {
  const commands: string[] = [];

  // Navy header bar
  commands.push('0.059 0.141 0.259 rg');
  commands.push('48 730 516 64 re f');

  // Header text (white)
  commands.push('1 1 1 rg');
  commands.push('BT /F2 10 Tf 64 774 Td (' + escapePdfText(doc.collegeName.toUpperCase()) + ') Tj ET');
  commands.push(
    'BT /F2 15 Tf 64 752 Td (' +
      escapePdfText(`${doc.subjectCode} - ${doc.subjectName}`.slice(0, 58)) +
      ') Tj ET'
  );
  commands.push(
    'BT /F1 9 Tf 64 738 Td (' +
      escapePdfText(`${doc.department} | ${doc.semester} | ${doc.category}`) +
      ') Tj ET'
  );

  // Document title
  commands.push('0.059 0.090 0.165 rg');
  let y = 702;
  const titleLines = wrapLines(doc.title, 56);
  for (const line of titleLines) {
    commands.push(`BT /F2 16 Tf 48 ${y} Td (${escapePdfText(line)}) Tj ET`);
    y -= 22;
  }

  // Author & rule
  commands.push('0.278 0.333 0.412 rg');
  commands.push(
    `BT /F1 10 Tf 48 ${y - 2} Td (${escapePdfText(`Prepared by: ${doc.author}  |  Campus Resource Hub Approved Edition`)}) Tj ET`
  );
  y -= 18;
  commands.push('0.886 0.910 0.941 RG 1 w 48 ' + y + ' m 564 ' + y + ' l S');
  y -= 24;

  // Body sections
  for (const section of doc.sections) {
    if (y < 95) break;
    commands.push('0.059 0.141 0.259 rg');
    commands.push(`BT /F2 12 Tf 48 ${y} Td (${escapePdfText(section.heading)}) Tj ET`);
    y -= 18;

    commands.push('0.118 0.161 0.231 rg');
    const bodyLines = wrapLines(section.body, 82);
    for (const line of bodyLines) {
      if (y < 76) break;
      if (line === '') {
        y -= 8;
        continue;
      }
      commands.push(`BT /F1 10 Tf 48 ${y} Td (${escapePdfText(line)}) Tj ET`);
      y -= 15;
    }
    y -= 12;
  }

  // Footer
  commands.push('0.886 0.910 0.941 RG 0.75 w 48 56 m 564 56 l S');
  commands.push('0.392 0.455 0.545 rg');
  commands.push(
    `BT /F1 8 Tf 48 42 Td (${escapePdfText(`${doc.collegeName} - Centralised Academic Resource Hub | For Academic Use Only`)}) Tj ET`
  );
  commands.push('BT /F1 8 Tf 525 42 Td (Page 1 of 1) Tj ET');

  const streamContent = commands.join('\n');
  const streamLength = Buffer.byteLength(streamContent, 'utf8');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    `6 0 obj\n<< /Length ${streamLength} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }

  const xrefStart = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}
