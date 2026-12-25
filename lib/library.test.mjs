// Run: node lib/library.test.mjs
import assert from "node:assert/strict";
import { diffTrees, listFolders, placeFiles, repeatedUploads, similarSubjects, suggestFolder, FOLDER_MIME } from "./library.ts";

const dir = (id, name, ...children) => ({ id, name, mimeType: FOLDER_MIME, children });
const pdf = (id, name) => ({ id, name, mimeType: "application/pdf", children: [] });
const tree = [
  dir("y1", "1 Year",
    dir("c", "C - Cycle", dir("esc", "ESC", dir("escC", "C Programming (22ES14A)"))),
    dir("p", "P - Cycle", dir("phy", "Physics (22PHY22C)", dir("phyN", "Notes")))),
  dir("y2", "2 Year",
    dir("s3c", "3-Sem-CSE",
      dir("os", "OS (CS235AI)", dir("osPrev", "Previous Notes"), dir("osN", "notes"), dir("osQ", "Question papers"), pdf("f1", "b.pdf"))),
    dir("s4c", "4-Sem-CSE", dir("uC", "UHV (HS248AT)")),
    dir("s4e", "4-Sem-ECE", dir("uE", "UHV"))),
];
const folders = listFolders(tree);
const guess = (semester, branch, subject, subjectCode, docType = "Notes") =>
  suggestFolder(folders, { semester, branch, subject, subjectCode, docType })?.id ?? null;

assert.equal(guess("3", "CSE", "Operating Systems", "CS235AI"), "osN");
assert.equal(guess("3", "CSE", "OS", "wrong", "QP"), "osQ");
assert.equal(guess("3", "CSE", "OS", "CS235AI", "Lab"), "os"); // no lab folder
assert.equal(guess("4", "ECE", "UHV", "HS248AT"), "uE"); // stays in own branch
assert.equal(guess("2", "CSE", "C", "22ES14A"), "escC"); // shared elective
assert.equal(guess("2", "CSE", "Physics", "NA"), "phyN");
assert.equal(guess("7", "CSE", "Mystery", "XX999ZZ"), null);

const next = placeFiles(tree, "osN", [pdf("f1", "b.pdf"), pdf("f2", "a.pdf")]);
const find = (ns, id) => ns.flatMap((n) => (n.id === id ? [n] : find(n.children, id)));
assert.deepEqual(find(next, "osN")[0].children.map((n) => n.id), ["f2", "f1"]);
assert.equal(find(next, "f1").length, 1, "moved, not duplicated");
assert.deepEqual(placeFiles(next, "osN", [pdf("f1", "b.pdf"), pdf("f2", "a.pdf")]), next, "retry is a no-op");
assert.throws(() => placeFiles(tree, "nope", [pdf("f3", "x")]));
assert.deepEqual(diffTrees(tree, tree), []);
const kinds = (a, b) => diffTrees(a, b).map((c) => `${c.kind}:${c.path.split(" / ").pop()}`).sort();
assert.deepEqual(kinds(tree, next), ["added:a.pdf", "moved:b.pdf"]);
assert.deepEqual(kinds(next, tree), ["moved:b.pdf", "removed:a.pdf"]);
assert.deepEqual(kinds([pdf("x", "old")], [pdf("x", "new")]), ["renamed:new"]);
assert.deepEqual(kinds([dir("x", "ESC")], [{ ...dir("x", "ESC"), choose: true }]), ["changed:ESC"]);
assert.deepEqual(listFolders([{ ...dir("s", "ESC"), link: "esc" }]), [], "shortcuts are not upload destinations");

const sem = listFolders([dir("y", "3 Year", dir("s5", "5-Sem-CSE",
  dir("db", "DBMS", dir("dbn", "Notes")), dir("toc", "TOC"), dir("vapt", "VAPT (CYX55TBD)"),
  { ...dir("el", "ELECTIVE", dir("qc", "QUANTUM COMPUTING")), choose: true }))]);
const similar = (name, code = "") =>
  similarSubjects(sem, sem.find((f) => f.id === "s5"), name, code).map((f) => f.id);
assert.deepEqual(similar("Database Management Systems"), ["db"]);
assert.deepEqual(similar("Theory of Computation"), ["toc"]);
assert.deepEqual(similar("QuantumComputingEssentials"), ["qc"], "looks inside elective groups");
assert.deepEqual(similar("Pentesting", "cyx55tbd"), ["vapt"]);
assert.deepEqual(similar("Notes on Compilers"), []);

const sent = (_id, uploadedAt, extra = {}) =>
  ({ _id, uploadedAt, contributorEmail: "a@x", subjectCode: "CS1", docType: "Notes", fileName: "u1.pdf", status: "pending", ...extra });
const repeats = (...c) => [...repeatedUploads(c)];
assert.deepEqual(repeats(sent("late", "2026-12-25"), sent("first", "2026-12-24")), ["late"]);
assert.deepEqual(repeats(sent("p", "2026-12-24"), sent("ok", "2026-12-25", { status: "approved" })), ["p"]);
assert.deepEqual(repeats(sent("no", "2026-12-24", { status: "rejected" }), sent("again", "2026-12-25")), []);
assert.deepEqual(repeats(sent("m", "2026-12-24", { subjectCode: "NA", subject: "Maths" }), sent("n", "2026-12-25", { subjectCode: "NA", subject: "TOC" })), []);
assert.deepEqual(repeats(sent("a", "2026-12-24"), sent("b", "2026-12-25", { contributorEmail: "b@x" }), sent("c", "2026-12-25", { docType: "QP" })), []);
console.log("ok");
