import type { ReceiptReport } from "../types.js";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function wrapText(text: string, maxChars: number): string[] {
  const clean = text.replace(/\r?\n/g, " ").trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const out: string[] = [];
  let line = "";
  for (const w of words) {
    if (!line) {
      if (w.length > maxChars) {
        for (let i = 0; i < w.length; i += maxChars) {
          out.push(w.slice(i, i + maxChars));
        }
      } else {
        line = w;
      }
    } else if (line.length + 1 + w.length <= maxChars) {
      line += ` ${w}`;
    } else {
      out.push(line);
      if (w.length > maxChars) {
        for (let i = 0; i < w.length; i += maxChars) {
          out.push(w.slice(i, i + maxChars));
        }
        line = "";
      } else {
        line = w;
      }
    }
  }
  if (line) out.push(line);
  return out;
}

function truncate(str: string, maxLen: number): string {
  if (str.length <= maxLen) return str;
  return `${str.slice(0, Math.max(0, maxLen - 3))}...`;
}

function buildSawtoothTop(x: number, y: number, width: number, toothW = 14, toothH = 10): string {
  let d = `M ${x} ${y + toothH}`;
  const count = Math.floor(width / toothW);
  for (let i = 0; i < count; i++) {
    const cx = x + i * toothW;
    d += ` L ${cx + toothW / 2} ${y} L ${cx + toothW} ${y + toothH}`;
  }
  const rem = x + width;
  if (x + count * toothW < rem) {
    d += ` L ${rem} ${y + toothH}`;
  }
  return d;
}

function buildBarcodeBars(digest: string, x: number, y: number, totalWidth: number, height: number): string {
  const bars: string[] = [];
  let cursor = x;
  let idx = 0;
  while (cursor < x + totalWidth - 4) {
    const hexChar = digest[idx % digest.length] ?? "a";
    const nibble = parseInt(hexChar, 16) || 0;
    const barW = (nibble % 3) + 1.5;
    const gapW = ((nibble >> 2) % 3) + 1.5;
    if (nibble % 2 === 0 || idx % 3 === 0) {
      bars.push(
        `<rect x="${cursor.toFixed(1)}" y="${y}" width="${barW.toFixed(1)}" height="${height}" fill="#1E2923" rx="0.4"/>`,
      );
    }
    cursor += barW + gapW;
    idx++;
  }
  return bars.join("\n    ");
}

export function renderThermalReceiptSvg(report: ReceiptReport): string {
  const canvasW = 640;
  const paperX = 24;
  const paperW = 592;
  const padX = 32;
  const contentX = paperX + padX;
  const contentW = paperW - padX * 2;
  const maxCols = 62;

  const isBusted = report.verdict === "BUSTED";
  const isSuspicious = report.verdict === "SUSPICIOUS";

  const accentColor = isBusted ? "#B91C1C" : isSuspicious ? "#B45309" : "#166534";
  const accentSoft = isBusted ? "#FEE2E2" : isSuspicious ? "#FEF3C7" : "#DCFCE7";
  const accentBorder = isBusted ? "#DC2626" : isSuspicious ? "#D97706" : "#15803D";
  const stampSubtitle = isBusted
    ? "AI CAUGHT CHEATING"
    : isSuspicious
      ? "NEEDS REVIEW"
      : "PROOF VERIFIED";

  // Precompute dynamic body items to determine exact SVG height
  const bodyElements: string[] = [];
  let y = 212;

  // Section 1: Summary Stats Box
  bodyElements.push(
    `<rect x="${contentX}" y="${y}" width="${contentW}" height="68" rx="6" fill="#F4F1E6" stroke="#DCD8C8" stroke-width="1"/>`,
  );
  bodyElements.push(
    `<text x="${contentX + 14}" y="${y + 24}" font-size="11" font-weight="700" fill="#525D56" letter-spacing="1">TRUST SCORE</text>`,
  );
  bodyElements.push(
    `<text x="${contentX + 14}" y="${y + 50}" font-size="22" font-weight="800" fill="${accentColor}">${report.trustScore}/100</text>`,
  );
  // Progress bar
  const barX = contentX + 132;
  const barW = 135;
  const fillW = Math.max(4, Math.round((barW * report.trustScore) / 100));
  bodyElements.push(
    `<rect x="${barX}" y="${y + 34}" width="${barW}" height="10" rx="5" fill="#E2DEC9"/>`,
  );
  bodyElements.push(
    `<rect x="${barX}" y="${y + 34}" width="${fillW}" height="10" rx="5" fill="${accentColor}"/>`,
  );
  bodyElements.push(
    `<text x="${contentX + contentW - 14}" y="${y + 24}" text-anchor="end" font-size="11" font-weight="700" fill="#525D56">DIFF: ${report.stats.filesChanged} FILES (+${report.stats.linesAdded}/-${report.stats.linesDeleted})</text>`,
  );
  bodyElements.push(
    `<text x="${contentX + contentW - 14}" y="${y + 48}" text-anchor="end" font-size="11" fill="#37433B">CMDS: ${report.stats.commandsPassed}/${report.stats.commandsExecuted} PASS · LEDGER: ${report.stats.ledgerValid ? "VALID" : "TAMPERED"}</text>`,
  );
  y += 90;

  // Section 2: Command Ledger
  bodyElements.push(
    `<text x="${contentX}" y="${y}" font-size="11" font-weight="800" fill="#1E2923" letter-spacing="1.4">EXECUTION LEDGER</text>`,
  );
  bodyElements.push(
    `<line x1="${contentX}" y1="${y + 8}" x2="${contentX + contentW}" y2="${y + 8}" stroke="#D6D1BF" stroke-dasharray="4 4"/>`,
  );
  y += 26;

  if (report.commands.length === 0) {
    bodyElements.push(
      `<text x="${contentX}" y="${y}" font-size="12" fill="#78716C">(none) No commands executed inside .receipts ledger</text>`,
    );
    y += 22;
  } else {
    const shownCmds = report.commands.slice(-6);
    for (const cmd of shownCmds) {
      const ok = cmd.exitCode === 0;
      const badgeBg = ok ? "#DCFCE7" : "#FEE2E2";
      const badgeFg = ok ? "#166534" : "#B91C1C";
      const badgeTxt = ok ? "EXIT 0" : `EXIT ${cmd.exitCode ?? "?"}`;
      bodyElements.push(
        `<rect x="${contentX}" y="${y - 12}" width="64" height="17" rx="3" fill="${badgeBg}"/>`,
      );
      bodyElements.push(
        `<text x="${contentX + 32}" y="${y}" text-anchor="middle" font-size="10" font-weight="700" fill="${badgeFg}">${escapeXml(badgeTxt)}</text>`,
      );
      bodyElements.push(
        `<text x="${contentX + 74}" y="${y}" font-size="12" fill="#1E2923">${escapeXml(truncate(cmd.command, 44))}</text>`,
      );
      bodyElements.push(
        `<text x="${contentX + contentW}" y="${y}" text-anchor="end" font-size="11" fill="#6B7280">${cmd.durationMs}ms</text>`,
      );
      y += 23;
    }
  }

  y += 12;

  // Section 3: Forensic Findings
  bodyElements.push(
    `<text x="${contentX}" y="${y}" font-size="11" font-weight="800" fill="#1E2923" letter-spacing="1.4">FORENSIC AUDIT (${report.findings.length})</text>`,
  );
  bodyElements.push(
    `<line x1="${contentX}" y1="${y + 8}" x2="${contentX + contentW}" y2="${y + 8}" stroke="#D6D1BF" stroke-dasharray="4 4"/>`,
  );
  y += 26;

  if (report.findings.length === 0) {
    bodyElements.push(
      `<rect x="${contentX}" y="${y - 14}" width="${contentW}" height="38" rx="5" fill="#ECFDF5" stroke="#A7F3D0"/>`,
    );
    bodyElements.push(
      `<text x="${contentX + 14}" y="${y + 9}" font-size="12" font-weight="700" fill="#166534">[PASS] Zero unverified claims, bypasses, or test cheats found.</text>`,
    );
    y += 50;
  } else {
    const shownFindings = report.findings.slice(0, 7);
    for (const f of shownFindings) {
      const sevBg =
        f.severity === "critical" ? "#FEE2E2" : f.severity === "high" ? "#FEF3C7" : "#E0F2FE";
      const sevFg =
        f.severity === "critical" ? "#991B1B" : f.severity === "high" ? "#92400E" : "#075985";
      const loc = f.file ? `${f.file}${f.line ? `:${f.line}` : ""}` : "session";

      bodyElements.push(
        `<rect x="${contentX}" y="${y - 12}" width="66" height="17" rx="3" fill="${sevBg}"/>`,
      );
      bodyElements.push(
        `<text x="${contentX + 33}" y="${y}" text-anchor="middle" font-size="10" font-weight="800" fill="${sevFg}">${escapeXml(f.ruleId)}</text>`,
      );
      bodyElements.push(
        `<text x="${contentX + 74}" y="${y}" font-size="12" font-weight="700" fill="#1E2923">${escapeXml(truncate(`${f.title} (${loc})`, 48))}</text>`,
      );
      y += 18;

      const msgLines = wrapText(f.message, maxCols).slice(0, 2);
      for (const ml of msgLines) {
        bodyElements.push(
          `<text x="${contentX + 10}" y="${y}" font-size="11" fill="#4B5563">${escapeXml(ml)}</text>`,
        );
        y += 16;
      }
      y += 8;
    }
    if (report.findings.length > shownFindings.length) {
      bodyElements.push(
        `<text x="${contentX}" y="${y}" font-size="11" font-style="italic" fill="#6B7280">+ ${report.findings.length - shownFindings.length} additional finding(s) in full JSON/SARIF report</text>`,
      );
      y += 20;
    }
  }

  // Stamp area & Barcode footer
  const stampY = y + 36;
  const barcodeY = stampY + 62;
  const paperBottom = barcodeY + 86;
  const totalHeight = paperBottom + 34;

  // Build continuous serrated paper polygon path
  const topY = 20;
  const toothW = 16;
  const teethCount = Math.floor(paperW / toothW);
  let paperPath = `M ${paperX} ${topY + 10}`;
  for (let i = 0; i < teethCount; i++) {
    const tx = paperX + i * toothW;
    paperPath += ` L ${tx + toothW / 2} ${topY} L ${tx + toothW} ${topY + 10}`;
  }
  paperPath += ` L ${paperX + paperW} ${topY + 10}`;
  paperPath += ` L ${paperX + paperW} ${paperBottom}`;
  for (let i = teethCount - 1; i >= 0; i--) {
    const tx = paperX + i * toothW;
    paperPath += ` L ${tx + toothW / 2} ${paperBottom + 10} L ${tx} ${paperBottom}`;
  }
  paperPath += ` Z`;

  const topLineCheck = buildSawtoothTop(paperX, topY, paperW, toothW, 10);
  void topLineCheck;

  const barcodeSvg = buildBarcodeBars(report.digest, contentX, barcodeY, 270, 34);
  const stampCx = contentX + contentW - 92;
  const stampCy = stampY + 18;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${canvasW} ${totalHeight}" width="${canvasW}" height="${totalHeight}" role="img" aria-label="Show Me The Receipts Audit ${escapeXml(report.verdict)}">
  <defs>
    <filter id="paperShadow" x="-5%" y="-3%" width="110%" height="108%">
      <feDropShadow dx="0" dy="8" stdDeviation="10" flood-color="#0F1713" flood-opacity="0.16"/>
    </filter>
    <style>
      text { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace; }
    </style>
  </defs>

  <rect width="${canvasW}" height="${totalHeight}" fill="#EAE7DC" rx="16"/>

  <g filter="url(#paperShadow)">
    <path d="${paperPath}" fill="#FFFDF7" stroke="#DFDAC9" stroke-width="1"/>
  </g>

  <!-- Header -->
  <text x="${canvasW / 2}" y="64" text-anchor="middle" font-size="18" font-weight="900" fill="#1E2923" letter-spacing="2">SHOW ME THE RECEIPTS</text>
  <text x="${canvasW / 2}" y="84" text-anchor="middle" font-size="11" font-weight="600" fill="#5C665E" letter-spacing="1.6">RECEIPTS, NOT VIBES // CRYPTOGRAPHIC EVIDENCE AUDIT</text>
  <line x1="${contentX}" y1="100" x2="${contentX + contentW}" y2="100" stroke="#1E2923" stroke-width="1.5"/>

  <!-- Metadata -->
  <text x="${contentX}" y="124" font-size="11" fill="#4B5563">RECEIPT: <tspan font-weight="700" fill="#1E2923">${escapeXml(report.receiptId)}</tspan></text>
  <text x="${contentX + contentW}" y="124" text-anchor="end" font-size="11" fill="#4B5563">${escapeXml(report.timestamp.slice(0, 19))}Z</text>

  <text x="${contentX}" y="144" font-size="11" fill="#4B5563">REPO: <tspan font-weight="700" fill="#1E2923">${escapeXml(truncate(report.repoName, 24))}</tspan> (${escapeXml(truncate(report.branch, 16))})</text>
  <text x="${contentX + contentW}" y="144" text-anchor="end" font-size="11" fill="#4B5563">SCOPE: <tspan font-weight="700" fill="#1E2923">${escapeXml(report.scope)}</tspan></text>

  <!-- Verdict Pill -->
  <rect x="${contentX}" y="160" width="${contentW}" height="34" rx="6" fill="${accentSoft}" stroke="${accentBorder}" stroke-width="1.2"/>
  <text x="${contentX + 14}" y="182" font-size="14" font-weight="900" fill="${accentColor}" letter-spacing="1">${escapeXml(report.verdict)} · ${escapeXml(stampSubtitle)}</text>
  <text x="${contentX + contentW - 14}" y="182" text-anchor="end" font-size="12" font-weight="700" fill="${accentColor}">SIG ${escapeXml(report.signatureShort)}</text>

  <!-- Dynamic Body -->
  ${bodyElements.join("\n  ")}

  <!-- Divider before Stamp & Barcode -->
  <line x1="${contentX}" y1="${stampY - 12}" x2="${contentX + contentW}" y2="${stampY - 12}" stroke="#1E2923" stroke-width="1.2"/>
  <text x="${contentX}" y="${stampY + 10}" font-size="11" font-weight="700" fill="#1E2923">CLAIMS: ${report.claimsAudit.totalClaimsChecked} · VERIFIED: ${report.claimsAudit.verifiedClaims} · GHOSTS: ${report.claimsAudit.hallucinatedCitations}</text>
  <text x="${contentX}" y="${stampY + 28}" font-size="11" fill="#4B5563">VIBE RATIO: ${report.claimsAudit.vibeRatio} · ENGINE v${report.schemaVersion}</text>

  <!-- Rotated Rubber Stamp -->
  <g transform="translate(${stampCx}, ${stampCy}) rotate(-8)">
    <rect x="-86" y="-24" width="172" height="48" rx="6" fill="${accentSoft}" fill-opacity="0.88" stroke="${accentColor}" stroke-width="3"/>
    <rect x="-81" y="-19" width="162" height="38" rx="4" fill="none" stroke="${accentColor}" stroke-width="1" stroke-dasharray="3 2"/>
    <text x="0" y="3" text-anchor="middle" font-size="18" font-weight="900" fill="${accentColor}" letter-spacing="2">${escapeXml(report.verdict)}</text>
    <text x="0" y="16" text-anchor="middle" font-size="8" font-weight="700" fill="${accentColor}" letter-spacing="1.2">${escapeXml(stampSubtitle)}</text>
  </g>

  <!-- Deterministic SHA-256 Barcode -->
  <g>
    ${barcodeSvg}
  </g>
  <text x="${contentX}" y="${barcodeY + 50}" font-size="10" fill="#5C665E">SHA-256: ${escapeXml(report.digest.slice(0, 48))}</text>
  <text x="${contentX + contentW}" y="${barcodeY + 50}" text-anchor="end" font-size="10" font-weight="700" fill="#1E2923">git-receipts</text>
</svg>`;
}
