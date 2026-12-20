// Small, dependency-free, text-only PDF renderer for English ATS resumes.
// Fails on unsupported characters instead of silently corrupting a candidate's name or facts.
export function renderCareerPdf(text: string): Buffer {
  const normalized = text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2022/g, "-")
    .replace(/\u00a0/g, " ")
    .replace(/\r/g, "");
  if (/[^\x20-\x7e\n\t\xa0-\xff]/.test(normalized))
    throw new Error(
      "PDF renderer supports Latin-script resume text only; edit unsupported characters or use an external reviewed PDF.",
    );
  const lines: string[] = [];
  for (const row of normalized.split("\n")) {
    let remaining = row.replace(/\t/g, "    ");
    while (remaining.length > 78) {
      let split = remaining.lastIndexOf(" ", 78);
      if (split < 1) split = 78;
      lines.push(remaining.slice(0, split));
      remaining = remaining.slice(split).trimStart();
    }
    lines.push(remaining);
  }
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += 49) pages.push(lines.slice(i, i + 49));
  if (!pages.length) pages.push([""]);
  const objects: string[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>",
  ];
  const escape = (s: string) => s.replace(/[\\()]/g, "\\$&");
  pages.forEach((page, i) => {
    const content = `BT\n/F1 10 Tf\n14 TL\n48 792 Td\n${page.map((line, j) => `${j ? "T*\n" : ""}(${escape(line)}) Tj`).join("\n")}\nET\n`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
      `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}endstream`,
    );
  });
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((obj, i) => {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((x) => `${String(x).padStart(10, "0")} 00000 n \n`)
    .join(
      "",
    )}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}
