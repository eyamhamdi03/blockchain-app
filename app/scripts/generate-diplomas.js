// Usage: npm run generate [-- --force]
import { randomBytes } from "node:crypto";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import PDFDocument from "pdfkit";

const OUT = join(import.meta.dirname, "../data/diplomas");

const GRADUATES = [
  "Alpha Testeur", "Beta Exemple", "Gamma Specimen", "Delta Fictif", "Epsilon Demo",
  "Zeta Modele", "Eta Prototype", "Theta Essai", "Iota Maquette", "Kappa Echantillon",
];

function renderDiploma(name, number) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 60 });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const line = (size, text) => doc.fontSize(size).text(text, { align: "center" }).moveDown(0.7);
    doc.fillColor("#b00020");
    line(14, "FICTITIOUS / SPECIMEN - NOT A REAL DIPLOMA");
    doc.fillColor("black");
    line(22, "Demo University");
    line(30, "Diploma in Software Engineering");
    line(14, "awarded to");
    line(26, name);
    line(14, "Class of 2026");
    line(11, `Diploma no. DEMO-2026-${number}`);
    // Random code so the hash cannot be guessed from the diploma's content
    line(9, `Unique code: ${randomBytes(16).toString("hex")}`);
    doc.end();
  });
}

await mkdir(OUT, { recursive: true });
const existing = (await readdir(OUT)).filter((f) => f.endsWith(".pdf"));
if (existing.length > 0 && !process.argv.includes("--force")) {
  console.error("Diplomas already exist. New PDFs mean new hashes and a new root.");
  console.error("Use --force to replace them, then rebuild the batch.");
  process.exit(1);
}

for (const [i, name] of GRADUATES.entries()) {
  const number = String(i + 1).padStart(2, "0");
  await writeFile(join(OUT, `diploma-${number}.pdf`), await renderDiploma(name, number));
}
console.log(`Created ${GRADUATES.length} fictitious diplomas in ${OUT}`);
