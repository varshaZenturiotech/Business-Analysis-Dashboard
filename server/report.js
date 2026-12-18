import PDFDocument from 'pdfkit';

const C = { navy: '#1F3A5F', green: '#2E7D5B', red: '#C0392B', blue: '#2F5D8A', grey: '#667788', light: '#EEF3F9', text: '#222222' };
export const fmt = (n) => (n === null || n === undefined ? '-' : Number(n).toLocaleString('en-IN'));
const L = 50, W = 495; // left margin, content width (A4, 50pt margins)

const room = (doc, h) => { if (doc.y + h > doc.page.height - doc.page.margins.bottom - 10) doc.addPage(); };
// Space a block needs, so a heading is never left alone at the bottom of a page
const need = (blocks, i) => {
  const b = blocks[i];
  if (!b) return 0;
  switch (b.type) {
    case 'line': return 215;
    case 'bars': return b.rows.length * 19 + 50;
    case 'kpis': return 80;
    case 'insights': return 95;
    case 'hbars': return b.rows.length * 18 + 40;
    case 'table': return 70;
    case 'h1': return 40 + need(blocks, i + 1);
    case 'h2': return 30 + need(blocks, i + 1);
    default: return 45;
  }
};
const clip = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s));

const draw = {
  h1(doc, b, blocks, i) {
    room(doc, need(blocks, i));
    doc.moveDown(0.6).font('Helvetica-Bold').fontSize(15).fillColor(C.navy).text(b.text, L, doc.y, { width: W });
    doc.moveTo(L, doc.y + 2).lineTo(L + W, doc.y + 2).lineWidth(1).strokeColor(C.green).stroke();
    doc.y += 8;
  },
  h2(doc, b, blocks, i) {
    room(doc, need(blocks, i));
    doc.moveDown(0.4).font('Helvetica-Bold').fontSize(11.5).fillColor(C.green).text(b.text, L, doc.y, { width: W });
    doc.moveDown(0.3);
  },
  p(doc, b) {
    room(doc, 30);
    doc.font('Helvetica').fontSize(10).fillColor(C.text).text(b.text, L, doc.y, { width: W, align: 'left' });
    doc.moveDown(0.5);
  },
  note(doc, b) {
    room(doc, 30);
    const h = doc.font('Helvetica').fontSize(9.5).heightOfString(b.text, { width: W - 20 }) + 14;
    const y = doc.y;
    doc.rect(L, y, W, h).fill('#EAF4EF');
    doc.rect(L, y, 3, h).fill(C.green);
    doc.fillColor(C.text).text(b.text, L + 12, y + 7, { width: W - 20 });
    doc.y = y + h + 8;
  },
  bullets(doc, b) {
    for (const t of b.items) {
      const h = doc.font('Helvetica').fontSize(10).heightOfString(t, { width: W - 16 }) + 4;
      room(doc, h);
      const y = doc.y;
      doc.circle(L + 4, y + 5, 2).fill(C.green);
      doc.fillColor(C.text).text(t, L + 14, y, { width: W - 16 });
      doc.y += 3;
    }
    doc.moveDown(0.3);
  },
  kpis(doc, b) {
    const h = b.items.some((k) => k.sub) ? 66 : 54;
    room(doc, h + 16);
    const n = b.items.length, gap = 8, w = (W - gap * (n - 1)) / n, y = doc.y;
    b.items.forEach((k, i) => {
      const x = L + i * (w + gap);
      doc.roundedRect(x, y, w, h, 5).fill(C.light);
      doc.font('Helvetica').fontSize(8).fillColor(C.grey).text(k.label, x + 8, y + 8, { width: w - 16, lineBreak: false });
      doc.font('Helvetica-Bold').fontSize(k.value.length > 9 ? 13 : 17).fillColor(C.navy).text(k.value, x + 8, y + 24, { width: w - 16, lineBreak: false });
      if (k.sub) doc.font('Helvetica').fontSize(7.5).fillColor(k.subColor || C.grey).text(k.sub, x + 8, y + 47, { width: w - 16, lineBreak: false });
    });
    doc.y = y + h + 12;
  },
  insights(doc, b) {
    const col = { risk: C.red, opportunity: '#C77D0A', positive: C.green, info: C.blue };
    const tag = { risk: 'RISK', opportunity: 'OPPORTUNITY', positive: 'WORKING WELL', info: 'NOTE' };
    for (const it of b.items) {
      const iw = W - 26;
      const hT = doc.font('Helvetica-Bold').fontSize(10).heightOfString(it.title, { width: iw });
      const hD = doc.font('Helvetica').fontSize(9).heightOfString(it.detail, { width: iw });
      const hA = doc.font('Helvetica').fontSize(9).heightOfString(`Action: ${it.action}`, { width: iw });
      const h = 8 + 10 + hT + 3 + hD + 3 + hA + 8;
      room(doc, h + 6);
      const y = doc.y;
      doc.rect(L, y, W, h).fill('#F7F9FC');
      doc.rect(L, y, 4, h).fill(col[it.severity] || C.blue);
      doc.font('Helvetica-Bold').fontSize(7).fillColor(col[it.severity] || C.blue).text(tag[it.severity] || 'NOTE', L + 14, y + 7, { lineBreak: false });
      doc.font('Helvetica-Bold').fontSize(10).fillColor(C.text).text(it.title, L + 14, y + 18, { width: iw });
      doc.font('Helvetica').fontSize(9).fillColor('#444444').text(it.detail, L + 14, doc.y + 3, { width: iw });
      doc.font('Helvetica-Bold').fillColor(C.navy).text('Action: ', L + 14, doc.y + 3, { width: iw, continued: true }).font('Helvetica').fillColor(C.text).text(it.action);
      doc.y = y + h + 7;
    }
  },
  hbars(doc, b) {
    const rowH = 18, labelW = 150, valW = 70, plotW = W - labelW - valW;
    room(doc, b.rows.length * rowH + 40);
    doc.font('Helvetica-Bold').fontSize(10).fillColor(C.navy).text(b.title, L, doc.y, { width: W });
    doc.moveDown(0.3);
    let y = doc.y;
    const max = Math.max(...b.rows.map((r) => r.value), 1);
    for (const r of b.rows) {
      doc.font('Helvetica').fontSize(8.5).fillColor(C.text).text(clip(r.label, 28), L, y + 3, { width: labelW - 8, lineBreak: false });
      const w = (r.value / max) * plotW;
      if (w > 0) doc.rect(L + labelW, y, w, 11).fill(r.color || b.color || C.blue);
      doc.fillColor(C.grey).text(r.display ?? fmt(r.value), L + labelW + w + 4, y + 3, { lineBreak: false });
      y += rowH;
    }
    doc.y = y + 6;
  },
  bars(doc, b) {
    const rowH = 19, labelW = 165, valW = 62, plotW = W - labelW - valW;
    room(doc, b.rows.length * rowH + 50);
    doc.font('Helvetica-Bold').fontSize(11).fillColor(C.navy).text(b.title, L, doc.y, { width: W });
    doc.moveDown(0.3);
    let y = doc.y;
    doc.rect(L, y + 2, 8, 8).fill(b.aColor || C.green); doc.font('Helvetica').fontSize(8).fillColor(C.grey).text(b.aName, L + 12, y + 2, { lineBreak: false });
    doc.rect(L + 110, y + 2, 8, 8).fill(b.bColor || C.red); doc.text(b.bName, L + 122, y + 2, { lineBreak: false });
    y += 18;
    const max = Math.max(...b.rows.map((r) => r.a + r.b), 1);
    for (const r of b.rows) {
      doc.font('Helvetica').fontSize(8.5).fillColor(C.text).text(clip(r.label, 30), L, y + 3, { width: labelW - 8, lineBreak: false });
      const aw = (r.a / max) * plotW, bw = (r.b / max) * plotW;
      if (aw > 0) doc.rect(L + labelW, y, aw, 12).fill(b.aColor || C.green);
      if (bw > 0) doc.rect(L + labelW + aw, y, bw, 12).fill(b.bColor || C.red);
      doc.fillColor(C.grey).text(fmt(r.a + r.b), L + labelW + aw + bw + 4, y + 3, { lineBreak: false });
      y += rowH;
    }
    doc.y = y + 6;
  },
  line(doc, b) {
    const h = 130, x0 = L + 38, plotW = W - 48, pts = b.points;
    room(doc, h + 70);
    doc.font('Helvetica-Bold').fontSize(10).fillColor(C.navy).text(b.title, L, doc.y, { width: W });
    const base = doc.y + 10 + h;
    const top = base - h;
    const max = Math.max(...pts.map((p) => p.value), 1);
    for (let i = 0; i <= 2; i++) {
      const gy = base - (h * i) / 2;
      doc.moveTo(x0, gy).lineTo(x0 + plotW, gy).lineWidth(0.5).strokeColor('#D5DBE3').stroke();
      doc.font('Helvetica').fontSize(7.5).fillColor(C.grey).text(fmt(Math.round((max * i) / 2)), L, gy - 4, { width: 34, align: 'right', lineBreak: false });
    }
    const step = pts.length > 1 ? plotW / (pts.length - 1) : 0;
    const xy = (p, i) => [x0 + i * step, base - (p.value / max) * h];
    pts.forEach((p, i) => { const [x, y] = xy(p, i); if (i) doc.lineTo(x, y); else doc.moveTo(x, y); });
    doc.lineWidth(1.8).strokeColor(C.blue).stroke();
    if (pts.length <= 40) pts.forEach((p, i) => { const [x, y] = xy(p, i); doc.circle(x, y, 2).fill(C.blue); });
    const idx = [...new Set([0, Math.floor((pts.length - 1) / 2), pts.length - 1])];
    idx.forEach((i) => {
      const [x] = xy(pts[i], i);
      doc.font('Helvetica').fontSize(7.5).fillColor(C.grey).text(pts[i].label, x - 25, base + 5, { width: 50, align: 'center', lineBreak: false });
    });
    doc.y = base + 22;
    if (b.caption) doc.font('Helvetica-Oblique').fontSize(8).fillColor(C.grey).text(b.caption, L, doc.y, { width: W });
    doc.moveDown(0.4);
  },
  table(doc, b) {
    const rowH = 17, total = b.cols.reduce((a, c) => a + c.w, 0), sx = W / total;
    const head = () => {
      let x = L; const y = doc.y;
      doc.rect(L, y, W, rowH).fill(C.navy);
      b.cols.forEach((c) => {
        doc.font('Helvetica-Bold').fontSize(8).fillColor('#FFFFFF').text(c.label, x + 4, y + 5, { width: c.w * sx - 8, lineBreak: false });
        x += c.w * sx;
      });
      doc.y = y + rowH;
    };
    room(doc, rowH * 3);
    head();
    b.rows.forEach((r, ri) => {
      if (doc.y + rowH > doc.page.height - doc.page.margins.bottom - 10) { doc.addPage(); head(); }
      const y = doc.y; let x = L;
      if (ri % 2) doc.rect(L, y, W, rowH).fill('#F5F7FA');
      r.forEach((cell, i) => {
        const bad = b.cols[i].badIf && b.cols[i].badIf(cell);
        doc.font(bad ? 'Helvetica-Bold' : 'Helvetica').fontSize(8).fillColor(bad ? C.red : C.text)
          .text(clip(cell, Math.floor((b.cols[i].w * sx) / 4.2)), x + 4, y + 5, { width: b.cols[i].w * sx - 8, lineBreak: false });
        x += b.cols[i].w * sx;
      });
      doc.y = y + rowH;
    });
    doc.moveDown(0.6);
  },
  pagebreak(doc) { doc.addPage(); },
};

export function renderPdf(meta, blocks, out) {
  const doc = new PDFDocument({ size: 'A4', margin: 50, bufferPages: true, info: { Title: meta.title, Author: 'Business Analysis Dashboard' } });
  doc.pipe(out);
  doc.rect(0, 0, doc.page.width, 92).fill(C.navy);
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(20).text(meta.title, L, 26, { width: W });
  doc.font('Helvetica').fontSize(10).fillColor('#DCE6F2').text(meta.subtitle, L, 58, { width: W });
  doc.x = L; doc.y = 112;
  blocks.forEach((b, i) => draw[b.type](doc, b, blocks, i));

  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i);
    const mb = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(8).fillColor(C.grey)
      .text(`Confidential  |  ${meta.footer}  |  Page ${i + 1} of ${count}`, L, doc.page.height - 32, { width: W, align: 'center', lineBreak: false });
    doc.page.margins.bottom = mb;
  }
  doc.end();
}
