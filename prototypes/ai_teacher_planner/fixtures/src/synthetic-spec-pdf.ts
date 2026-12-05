/**
 * PDFs written by hand, with no library. Every word is INVENTED: this is not an exam
 * board's specification. A real PDF is just numbered objects, a cross-reference table
 * of their byte offsets, and a trailer; plain ASCII text is all these files carry.
 */

const escapeText = (line: string) =>
  line.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

/** One page's content stream: each line moved down the page, in the order given. */
function contentStream(lines: readonly string[]): string {
  const body = lines
    .map((line, i) => `${i === 0 ? "" : "0 -18 Td "}(${escapeText(line)}) Tj`)
    .join("\n");
  return lines.length === 0 ? "" : `BT /F1 12 Tf 56 760 Td\n${body}\nET`;
}

/** A PDF with one page per entry; an empty page has no text layer at all. */
export function pdfWithPages(
  pages: readonly (readonly string[])[],
): Uint8Array {
  // Objects: 1 catalog, 2 page tree, 3 font, then a page and a content stream per page.
  const pageObj = (n: number) => 4 + n * 2;
  const bodies: string[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, n) => `${pageObj(n)} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  pages.forEach((lines, n) => {
    const stream = contentStream(lines);
    bodies.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageObj(n) + 1} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    );
  });

  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  bodies.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefAt = out.length;
  out += `xref\n0 ${bodies.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets)
    out += `${String(offset).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${bodies.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  // plain ASCII, so one byte per character (the domain package has no TextEncoder)
  return Uint8Array.from(out, (c) => c.charCodeAt(0) & 0xff);
}

/** The lines of the two synthetic specification pages. */
export const specPages: readonly (readonly string[])[] = [
  [
    "Invented Board Economics Specification",
    "Unit 1 Markets and prices",
    "1.1 Demand and the demand curve",
    "1.2 Supply and the supply curve",
    "1.3 Price and equilibrium",
    "Unit 2 Firms and costs",
  ],
  [
    "1.4 Elasticity of demand (higher level only)",
    "2.1 Short run and long run costs",
  ],
];

/** Two pages. Unit 1 is in scope; point 1.4 is higher level only; Unit 2 is out of scope. */
export function syntheticSpecPdf(): Uint8Array {
  return pdfWithPages(specPages);
}

/**
 * The pages of the synthetic specification as the pack names them: spec point n of the
 * synthetic pack is on page 10 + n, so Unit 1 (in scope) is pages 11 to 16 and Unit 2 (out of
 * scope) pages 17 and 18. Page 1 is a title; pages 2 to 10 have no text. Every word is invented.
 * Page 13 asks students to apply a model (for the `applies-models` reason); page 14 lists four
 * things (for `broad-content`).
 */
export const unitPages: readonly (readonly string[])[] = [
  ["Invented Board Economics Specification", "Contents"],
  ...Array.from({ length: 9 }, () => []),
  [
    "Unit 1 Markets",
    "1.1 Invented point 1",
    "Students should be able to describe how an invented demand schedule is drawn.",
  ],
  [
    "1.2 Invented point 2",
    "Students should be able to explain shifts of an invented supply schedule.",
  ],
  [
    "1.3 Invented point 3",
    "Students should be able to apply the invented pricing model to a business case",
    "and analyse the outcome using the invented equilibrium matrix.",
  ],
  [
    "1.4 Invented point 4",
    "Students should be able to explain invented price controls, invented taxes,",
    "invented subsidies and invented price floors.",
  ],
  [
    "1.5 Invented point 5",
    "Students should be able to describe invented market structures.",
  ],
  [
    "1.6 Invented point 6 (higher level only)",
    "Students should be able to calculate an invented elasticity.",
  ],
  [
    "Unit 2 Firms",
    "2.7 Invented point 7",
    "Students should be able to describe invented short run costs.",
  ],
  [
    "2.8 Invented point 8",
    "Students should be able to describe invented long run costs.",
  ],
];

/** Eighteen pages, with the synthetic pack's spec points on the pages it names (see `unitPages`). */
export function syntheticUnitPdf(): Uint8Array {
  return pdfWithPages(unitPages);
}

/** One page with no text layer, like a scan. */
export function syntheticScannedPdf(): Uint8Array {
  return pdfWithPages([[]]);
}
