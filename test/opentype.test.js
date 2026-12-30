import test from "node:test";
import assert from "node:assert/strict";
import { inspectFontBuffer, buildDemoFontBuffer } from "../src/opentype.js";

test("parses synthesized demo TTF buffer with GSUB Type 4 and Type 6 lookups", () => {
  const buf = buildDemoFontBuffer();
  const report = inspectFontBuffer(buf);

  assert.equal(report.format, "TrueType (TTF)");
  assert.equal(report.numTables, 3);
  assert.equal(report.numGlyphs, 256);
  assert.equal(report.names.family, "GlyphXrayDemo");
  assert.equal(report.names.subfamily, "LigatureAudit");
  assert.equal(report.hasGsub, true);
  assert.equal(report.gsub.version, "1.0");
  assert.deepEqual(report.gsub.scripts, ["DFLT", "latn"]);
  assert.deepEqual(report.gsub.activeLigatureFeatures, ["liga", "calt"]);
  assert.equal(report.gsub.hasLigatureLookup, true);
  assert.equal(report.gsub.hasChainingContext, true);
  assert.equal(report.gsub.assessment, "attention");
});

test("rejects invalid or WOFF buffers with clear errors", () => {
  assert.throws(() => inspectFontBuffer(new ArrayBuffer(4)), /过小/);

  const woff = new Uint8Array(16);
  woff[0] = 0x77; woff[1] = 0x4f; woff[2] = 0x46; woff[3] = 0x46; // 'wOFF'
  assert.throws(() => inspectFontBuffer(woff.buffer), /WOFF/);
});
