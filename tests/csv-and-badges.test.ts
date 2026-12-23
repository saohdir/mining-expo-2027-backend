import {test} from "node:test";
import assert from "node:assert/strict";
import {parseCsv} from "../src/lib/csv";

test("CSV parser handles quotes, embedded commas/newlines, CRLF and BOM", () => {
  assert.deepEqual(parseCsv('﻿a,b\r\n"x, y","he said ""hi"""\r\n"multi\nline",z\n'), [["a", "b"], ["x, y", 'he said "hi"'], ["multi\nline", "z"]]);
  assert.deepEqual(parseCsv("a,b\n\n,\n"), [["a", "b"]], "blank rows dropped");
});

test("badge PDF: one A6 page per badge; non-WinAnsi names never break printing", async () => {
  const {badgesPdf} = await import("../src/lib/badges");
  const {PDFDocument} = await import("pdf-lib");
  const bytes = await badgesPdf("IMDX 2027", [
    {name: "Siti Nurhaliza Binti Abdullah Very Long Name For Testing", organization: "PT Tambang Nusantara", jobTitle: "Director", category: "DELEGATE"},
    {name: "王小明 Đặng Thị", organization: "", jobTitle: "", category: "VISITOR"}]);
  const doc = await PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(), 2);
  assert.ok(Math.abs(doc.getPage(0).getWidth() - 297.64) < 0.1, "A6 width");
});
