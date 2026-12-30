// Pure ES module: Zero-dependency SFNT / OpenType / TrueType binary GSUB inspector.

const LOOKUP_TYPE_NAMES = {
  1: "Single Substitution (单字形替换)",
  2: "Multiple Substitution (一对多拆分)",
  3: "Alternate Substitution (备选字形)",
  4: "Ligature Substitution (多字符连字替换 — Ttf.wtf 核心机制)",
  5: "Context Substitution (上下文替换)",
  6: "Chaining Context Substitution (链式上下文替换 — 高级条件重写)",
  7: "Extension Substitution (扩展偏移表)",
  8: "Reverse Chaining Context Single",
};

const LIGATURE_FEATURES = new Set(["liga", "dlig", "clig", "rlig", "calt", "hlig", "ccmp"]);

function readTag(view, offset) {
  let s = "";
  for (let i = 0; i < 4; i++) {
    s += String.fromCharCode(view.getUint8(offset + i));
  }
  return s;
}

function decodeUtf16Be(bytes) {
  let out = "";
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
  }
  return out;
}

function decodeLatin1(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function parseNameTable(view, offset, length) {
  if (length < 6 || offset + length > view.byteLength) return {};
  const count = view.getUint16(offset + 2);
  const stringOffset = view.getUint16(offset + 4);
  const names = {};
  const targetIds = { 1: "family", 2: "subfamily", 4: "fullName", 5: "version", 6: "postScriptName" };

  for (let i = 0; i < count; i++) {
    const rec = offset + 6 + i * 12;
    if (rec + 12 > offset + length) break;
    const platformId = view.getUint16(rec);
    const nameId = view.getUint16(rec + 6);
    const strLen = view.getUint16(rec + 8);
    const strOff = view.getUint16(rec + 10);
    const key = targetIds[nameId];
    if (!key) continue;

    const absStart = offset + stringOffset + strOff;
    if (absStart + strLen > view.byteLength) continue;
    const bytes = new Uint8Array(view.buffer, view.byteOffset + absStart, strLen);

    if (platformId === 3 || platformId === 0) {
      names[key] = decodeUtf16Be(bytes);
    } else if (platformId === 1 && !names[key]) {
      names[key] = decodeLatin1(bytes);
    }
  }
  return names;
}

function parseGsubTable(view, offset, length) {
  if (length < 10 || offset + length > view.byteLength) {
    return null;
  }
  const major = view.getUint16(offset);
  const minor = view.getUint16(offset + 2);
  const scriptListOff = view.getUint16(offset + 4);
  const featureListOff = view.getUint16(offset + 6);
  const lookupListOff = view.getUint16(offset + 8);

  const scripts = [];
  if (scriptListOff && offset + scriptListOff + 2 <= view.byteLength) {
    const base = offset + scriptListOff;
    const count = view.getUint16(base);
    for (let i = 0; i < count; i++) {
      const rec = base + 2 + i * 6;
      if (rec + 6 > view.byteLength) break;
      scripts.push(readTag(view, rec));
    }
  }

  const features = [];
  const featureTagSet = new Set();
  if (featureListOff && offset + featureListOff + 2 <= view.byteLength) {
    const base = offset + featureListOff;
    const count = view.getUint16(base);
    for (let i = 0; i < count; i++) {
      const rec = base + 2 + i * 6;
      if (rec + 6 > view.byteLength) break;
      const tag = readTag(view, rec);
      const featOff = view.getUint16(rec + 4);
      let lookupCount = 0;
      if (base + featOff + 4 <= view.byteLength) {
        lookupCount = view.getUint16(base + featOff + 2);
      }
      features.push({ tag, lookupCount, isLigatureRelated: LIGATURE_FEATURES.has(tag) });
      featureTagSet.add(tag);
    }
  }

  const lookupTypeCounts = {};
  let totalLookups = 0;
  if (lookupListOff && offset + lookupListOff + 2 <= view.byteLength) {
    const base = offset + lookupListOff;
    const count = view.getUint16(base);
    totalLookups = count;
    for (let i = 0; i < count; i++) {
      const ptrPos = base + 2 + i * 2;
      if (ptrPos + 2 > view.byteLength) break;
      const lOff = view.getUint16(ptrPos);
      const lAbs = base + lOff;
      if (lAbs + 6 > view.byteLength) break;
      let lookupType = view.getUint16(lAbs);
      const subtableCount = view.getUint16(lAbs + 4);

      // Resolve Extension Substitution (Type 7) if possible
      if (lookupType === 7 && subtableCount > 0 && lAbs + 8 <= view.byteLength) {
        const subOff = view.getUint16(lAbs + 6);
        const subAbs = lAbs + subOff;
        if (subAbs + 4 <= view.byteLength) {
          lookupType = view.getUint16(subAbs + 2);
        }
      }
      lookupTypeCounts[lookupType] = (lookupTypeCounts[lookupType] || 0) + 1;
    }
  }

  const hasLigatureLookup = (lookupTypeCounts[4] || 0) > 0;
  const hasChainingContext = (lookupTypeCounts[6] || 0) > 0;
  const activeLigatureFeatures = [...featureTagSet].filter((t) => LIGATURE_FEATURES.has(t));

  let assessment = "low";
  let summary = "未检测到 GSUB 连字或上下文替换规则，字形基本与码点一一对应。";
  if (hasLigatureLookup && hasChainingContext) {
    assessment = "attention";
    summary = "同时包含 Type 4 连字替换与 Type 6 链式上下文替换，具备将多字符序列视觉改写为其他字形的完整能力（常见于编程连字字体，但也正是 Ttf.wtf 类欺骗的底层机制）。";
  } else if (hasLigatureLookup || activeLigatureFeatures.length > 0) {
    assessment = "notice";
    summary = "包含连字/上下文替换特性（如 liga/calt），可把相邻字符合并为单个新字形；若字体来源不可信，应核验原始文本字节。";
  }

  return {
    version: `${major}.${minor}`,
    scripts: [...new Set(scripts)],
    features,
    activeLigatureFeatures,
    totalLookups,
    lookupTypes: Object.entries(lookupTypeCounts).map(([type, count]) => ({
      type: Number(type),
      name: LOOKUP_TYPE_NAMES[Number(type)] || `Type ${type}`,
      count,
    })),
    hasLigatureLookup,
    hasChainingContext,
    assessment,
    summary,
  };
}

export function inspectFontBuffer(buffer) {
  if (!(buffer instanceof ArrayBuffer) && !ArrayBuffer.isView(buffer)) {
    throw new Error("需要传入 ArrayBuffer 或 TypedArray");
  }
  const view = buffer instanceof ArrayBuffer
    ? new DataView(buffer)
    : new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);

  if (view.byteLength < 12) {
    throw new Error("文件过小，不是有效的 TTF/OTF 字体");
  }

  const sfntVersion = view.getUint32(0);
  let format = "Unknown";
  if (sfntVersion === 0x00010000 || sfntVersion === 0x74727565) {
    format = "TrueType (TTF)";
  } else if (sfntVersion === 0x4f54544f) {
    format = "OpenType CFF (OTF)";
  } else if (sfntVersion === 0x774f4646 || sfntVersion === 0x774f4632) {
    throw new Error("检测到 WOFF/WOFF2 压缩容器；当前版本仅直接解析未压缩的 .ttf / .otf 二进制表");
  } else {
    throw new Error(`未知字体头魔数 0x${sfntVersion.toString(16).toUpperCase()}，请上传 .ttf 或 .otf 文件`);
  }

  const numTables = view.getUint16(4);
  if (12 + numTables * 16 > view.byteLength) {
    throw new Error("SFNT 表目录超出文件长度，文件可能已损坏");
  }

  const tables = [];
  const tableMap = new Map();
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    const tag = readTag(view, rec);
    const checksum = view.getUint32(rec + 4);
    const offset = view.getUint32(rec + 8);
    const length = view.getUint32(rec + 12);
    const entry = { tag, checksum, offset, length };
    tables.push(entry);
    tableMap.set(tag, entry);
  }

  let names = {};
  if (tableMap.has("name")) {
    const t = tableMap.get("name");
    names = parseNameTable(view, t.offset, t.length);
  }

  let numGlyphs = null;
  if (tableMap.has("maxp")) {
    const t = tableMap.get("maxp");
    if (t.length >= 6 && t.offset + 6 <= view.byteLength) {
      numGlyphs = view.getUint16(t.offset + 4);
    }
  }

  let gsub = null;
  if (tableMap.has("GSUB")) {
    const t = tableMap.get("GSUB");
    gsub = parseGsubTable(view, t.offset, t.length);
  }

  return {
    format,
    byteLength: view.byteLength,
    numTables,
    numGlyphs,
    names,
    tables,
    hasGsub: gsub !== null,
    gsub,
  };
}

// Build a minimal, spec-valid SFNT/TTF binary in memory for zero-setup demo & tests.
export function buildDemoFontBuffer() {
  const writeTag = (arr, off, tag) => {
    for (let i = 0; i < 4; i++) arr[off + i] = tag.charCodeAt(i);
  };
  const u16 = (view, off, val) => view.setUint16(off, val, false);
  const u32 = (view, off, val) => view.setUint32(off, val, false);

  // 1. maxp table (6 bytes)
  const maxp = new Uint8Array(6);
  const maxpV = new DataView(maxp.buffer);
  u32(maxpV, 0, 0x00005000);
  u16(maxpV, 4, 256);

  // 2. name table with Family & Subfamily (UTF-16BE)
  const str1 = "GlyphXrayDemo";
  const str2 = "LigatureAudit";
  const encUtf16 = (s) => {
    const b = new Uint8Array(s.length * 2);
    for (let i = 0; i < s.length; i++) {
      b[i * 2] = (s.charCodeAt(i) >> 8) & 0xff;
      b[i * 2 + 1] = s.charCodeAt(i) & 0xff;
    }
    return b;
  };
  const b1 = encUtf16(str1);
  const b2 = encUtf16(str2);
  const nameHeaderLen = 6 + 2 * 12;
  const nameBuf = new Uint8Array(nameHeaderLen + b1.length + b2.length);
  const nameV = new DataView(nameBuf.buffer);
  u16(nameV, 0, 0);
  u16(nameV, 2, 2);
  u16(nameV, 4, nameHeaderLen);
  // Record 0: Family (nameId 1)
  u16(nameV, 6, 3); u16(nameV, 8, 1); u16(nameV, 10, 0x0409); u16(nameV, 12, 1); u16(nameV, 14, b1.length); u16(nameV, 16, 0);
  // Record 1: Subfamily (nameId 2)
  u16(nameV, 18, 3); u16(nameV, 20, 1); u16(nameV, 22, 0x0409); u16(nameV, 24, 2); u16(nameV, 26, b2.length); u16(nameV, 28, b1.length);
  nameBuf.set(b1, nameHeaderLen);
  nameBuf.set(b2, nameHeaderLen + b1.length);

  // 3. GSUB 1.0 table: DFLT + latn scripts, liga + calt features, LookupType 4 + LookupType 6
  const gsubBuf = new Uint8Array(80);
  const gsubV = new DataView(gsubBuf.buffer);
  u16(gsubV, 0, 1); u16(gsubV, 2, 0); // version 1.0
  const scriptOff = 10;
  const featureOff = 26;
  const lookupOff = 54;
  u16(gsubV, 4, scriptOff);
  u16(gsubV, 6, featureOff);
  u16(gsubV, 8, lookupOff);

  // ScriptList @ 10 (2 scripts: DFLT, latn)
  u16(gsubV, scriptOff, 2);
  writeTag(gsubBuf, scriptOff + 2, "DFLT"); u16(gsubV, scriptOff + 6, 14);
  writeTag(gsubBuf, scriptOff + 8, "latn"); u16(gsubV, scriptOff + 12, 14);

  // FeatureList @ 26 (2 features: liga, calt)
  u16(gsubV, featureOff, 2);
  writeTag(gsubBuf, featureOff + 2, "liga"); u16(gsubV, featureOff + 6, 14);
  writeTag(gsubBuf, featureOff + 8, "calt"); u16(gsubV, featureOff + 12, 20);
  // FeatureTable 0 @ featureOff + 14
  u16(gsubV, featureOff + 14, 0); u16(gsubV, featureOff + 16, 1); u16(gsubV, featureOff + 18, 0);
  // FeatureTable 1 @ featureOff + 20
  u16(gsubV, featureOff + 20, 0); u16(gsubV, featureOff + 22, 1); u16(gsubV, featureOff + 24, 1);

  // LookupList @ 54 (2 lookups: Type 4 Ligature, Type 6 Chaining Context)
  u16(gsubV, lookupOff, 2);
  u16(gsubV, lookupOff + 2, 6);  // lookup 0 at +6
  u16(gsubV, lookupOff + 4, 14); // lookup 1 at +14
  // Lookup 0: Type 4
  u16(gsubV, lookupOff + 6, 4); u16(gsubV, lookupOff + 8, 0); u16(gsubV, lookupOff + 10, 1); u16(gsubV, lookupOff + 12, 0);
  // Lookup 1: Type 6
  u16(gsubV, lookupOff + 14, 6); u16(gsubV, lookupOff + 16, 0); u16(gsubV, lookupOff + 18, 1); u16(gsubV, lookupOff + 20, 0);

  const rawTables = [
    { tag: "GSUB", data: gsubBuf },
    { tag: "maxp", data: maxp },
    { tag: "name", data: nameBuf },
  ];

  const headerSize = 12 + rawTables.length * 16;
  const paddedSize = (n) => (n + 3) & ~3;
  let totalSize = headerSize;
  for (const t of rawTables) totalSize += paddedSize(t.data.length);

  const out = new Uint8Array(totalSize);
  const outV = new DataView(out.buffer);
  u32(outV, 0, 0x00010000); // TrueType
  u16(outV, 4, rawTables.length);
  u16(outV, 6, 32);
  u16(outV, 8, 1);
  u16(outV, 10, 16);

  let cursor = headerSize;
  rawTables.forEach((t, idx) => {
    const rec = 12 + idx * 16;
    writeTag(out, rec, t.tag);
    u32(outV, rec + 4, 0);
    u32(outV, rec + 8, cursor);
    u32(outV, rec + 12, t.data.length);
    out.set(t.data, cursor);
    cursor += paddedSize(t.data.length);
  });

  return out.buffer;
}
