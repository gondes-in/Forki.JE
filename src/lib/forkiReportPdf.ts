import { jsPDF } from 'jspdf';
import type { ForkiMember } from '../types';
import {
  extractKecamatan,
  getForkiStatusInfo,
  memberHasAnyPhoto,
} from './forkiMemberUtils';
import {
  buildForkiRecapSummary,
  escapeReportText,
  formatIndonesianReportDate,
  sortMembersForReport,
} from './forkiReportSummary';

export interface ForkiRecapPdfOptions {
  members: ForkiMember[];
  filterLabel: string;
  includeBreakdown: boolean;
  includeSignatures: boolean;
  chairmanName?: string;
  secretaryName?: string;
}

function truncatePdfText(doc: jsPDF, text: string, maxWidthMm: number): string {
  const clean = String(text || '-').replace(/\s+/g, ' ').trim();
  if (!clean) return '-';
  if (doc.getTextWidth(clean) <= maxWidthMm) return clean;
  let cut = clean;
  while (cut.length > 1 && doc.getTextWidth(`${cut}…`) > maxWidthMm) {
    cut = cut.slice(0, -1);
  }
  return `${cut}…`;
}

/**
 * Generates and downloads a compact A4 Landscape archival PDF report
 * of Forki.JE members for board/administrator records.
 */
export function downloadForkiRecapPdf(options: ForkiRecapPdfOptions): void {
  const sorted = sortMembersForReport(options.members);
  const summary = buildForkiRecapSummary(sorted);
  const reportDate = formatIndonesianReportDate(new Date());

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const PAGE_W = 297;
  const PAGE_H = 210;
  const MX = 12;
  const CW = PAGE_W - MX * 2; // 273 mm
  const BOTTOM_LIMIT = PAGE_H - 15;

  let y = 12;

  // Header Banner
  doc.setFillColor(30, 58, 95);
  doc.roundedRect(MX, y, CW, 20, 2, 2, 'F');
  doc.setFillColor(125, 6, 6);
  doc.roundedRect(MX, y + 18, CW, 2, 0.8, 0.8, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(255, 255, 255);
  doc.text('LAPORAN REKAPITULASI DATA ANGGOTA FORKI.JE', MX + 6, y + 8.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(226, 232, 240);
  doc.text(
    `FORKI Kabupaten Jepara  •  Cakupan: ${options.filterLabel}`,
    MX + 6,
    y + 14.2
  );
  doc.text(`Tanggal Cetak: ${reportDate}`, PAGE_W - MX - 6, y + 11.2, { align: 'right' });

  y += 25;

  // Compact KPI Summary Row
  const kpis = [
    { label: 'Total Anggota', value: String(summary.total), sub: `${summary.active} aktif · ${summary.inactive} nonaktif` },
    { label: 'Jumlah Perguruan', value: String(summary.perguruanRows.length), sub: 'perguruan terdaftar' },
    { label: 'Asal Kecamatan', value: String(summary.kecamatanRows.length), sub: 'wilayah kecamatan' },
    { label: 'Kelengkapan Foto', value: `${summary.withPhoto}/${summary.total}`, sub: `${summary.photoPct}% berfoto` },
  ];
  const gap = 3;
  const kpiW = (CW - gap * 3) / 4;
  kpis.forEach((k, idx) => {
    const x = MX + idx * (kpiW + gap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, y, kpiW, 14, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(k.label.toUpperCase(), x + 3.5, y + 4.3);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(idx === 1 ? 125 : 15, idx === 1 ? 6 : 23, idx === 1 ? 6 : 42);
    doc.text(k.value, x + 3.5, y + 9.4);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(100, 116, 139);
    doc.text(k.sub, x + 3.5, y + 12.6);
  });

  y += 18;

  // Optional Breakdown Tables (Perguruan & Kecamatan side by side)
  if (options.includeBreakdown && (summary.perguruanRows.length > 0 || summary.kecamatanRows.length > 0)) {
    const halfW = (CW - 4) / 2;
    const drawMiniBreakdown = (
      x: number,
      title: string,
      rows: typeof summary.perguruanRows
    ): number => {
      let cy = y;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(30, 58, 95);
      doc.text(title, x, cy);
      cy += 2;

      // header
      doc.setFillColor(241, 245, 249);
      doc.setDrawColor(203, 213, 225);
      doc.rect(x, cy, halfW, 5.2, 'FD');
      doc.setFontSize(6.5);
      doc.setTextColor(51, 65, 85);
      doc.text('NAMA', x + 2, cy + 3.5);
      doc.text('JUMLAH', x + halfW - 32, cy + 3.5, { align: 'right' });
      doc.text('AKTIF', x + halfW - 18, cy + 3.5, { align: 'right' });
      doc.text('FOTO', x + halfW - 2.5, cy + 3.5, { align: 'right' });
      cy += 5.2;

      doc.setFont('helvetica', 'normal');
      const maxShown = Math.min(rows.length, 10);
      for (let i = 0; i < maxShown; i += 1) {
        const r = rows[i];
        doc.setFillColor(i % 2 === 0 ? 255 : 248, i % 2 === 0 ? 255 : 250, i % 2 === 0 ? 255 : 252);
        doc.rect(x, cy, halfW, 4.6, 'FD');
        doc.setTextColor(30, 41, 59);
        doc.text(truncatePdfText(doc, r.label, halfW - 42), x + 2, cy + 3.2);
        doc.text(String(r.total), x + halfW - 32, cy + 3.2, { align: 'right' });
        doc.text(String(r.active), x + halfW - 18, cy + 3.2, { align: 'right' });
        doc.text(String(r.withPhoto), x + halfW - 2.5, cy + 3.2, { align: 'right' });
        cy += 4.6;
      }
      if (rows.length > maxShown) {
        doc.setFontSize(6.2);
        doc.setTextColor(100, 116, 139);
        doc.text(`+ ${rows.length - maxShown} lainnya`, x + 2, cy + 3);
        cy += 4;
      }
      return cy;
    };

    const pEnd = drawMiniBreakdown(MX, 'Ringkasan per Perguruan', summary.perguruanRows);
    const kEnd = drawMiniBreakdown(MX + halfW + 4, 'Ringkasan per Kecamatan / Daerah', summary.kecamatanRows);
    y = Math.max(pEnd, kEnd) + 5;
  }

  // Main Compact Member Table Columns (total = 273 mm)
  const cols: Array<{ key: string; label: string; width: number; align?: 'left' | 'center' }> = [
    { key: 'no', label: 'NO', width: 10, align: 'center' },
    { key: 'id', label: 'NO. REGESTRASI', width: 29 },
    { key: 'name', label: 'NAMA ATLET', width: 52 },
    { key: 'ttl', label: 'TEMPAT, TGL LAHIR', width: 42 },
    { key: 'address', label: 'ALAMAT', width: 46 },
    { key: 'kec', label: 'KECAMATAN', width: 29 },
    { key: 'perg', label: 'PERGURUAN', width: 26 },
    { key: 'foto', label: 'FOTO', width: 11, align: 'center' },
    { key: 'status', label: 'STATUS', width: 28, align: 'center' },
  ];

  const drawMainTableHeader = () => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.4);
    doc.setFillColor(30, 58, 95);
    doc.setDrawColor(30, 58, 95);
    doc.rect(MX, y, CW, 6.2, 'FD');
    doc.setTextColor(255, 255, 255);
    let cx = MX;
    for (const c of cols) {
      if (c.align === 'center') {
        doc.text(c.label, cx + c.width / 2, y + 4.1, { align: 'center' });
      } else {
        doc.text(c.label, cx + 1.8, y + 4.1);
      }
      cx += c.width;
    }
    y += 6.2;
  };

  if (y + 18 > BOTTOM_LIMIT) {
    doc.addPage();
    y = 14;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(30, 58, 95);
  doc.text(`Daftar Anggota (${sorted.length} atlet)`, MX, y);
  y += 2;

  drawMainTableHeader();

  const rowH = 5.2;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.3);

  sorted.forEach((m, idx) => {
    if (y + rowH > BOTTOM_LIMIT) {
      doc.addPage();
      y = 14;
      drawMainTableHeader();
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.3);
    }

    const bg = idx % 2 === 0 ? 255 : 248;
    doc.setFillColor(bg, bg === 255 ? 255 : 250, bg === 255 ? 255 : 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.rect(MX, y, CW, rowH, 'FD');

    const statusInfo = getForkiStatusInfo(m);
    const values: Record<string, string> = {
      no: String(m.noUrut > 0 ? m.noUrut : idx + 1),
      id: m.memberId || '-',
      name: m.name || '-',
      ttl: m.ttl || '-',
      address: m.address || '-',
      kec: extractKecamatan(m.address),
      perg: m.perguruan || '-',
      foto: memberHasAnyPhoto(m) ? 'Ada' : '-',
      status: statusInfo.effectiveStatus === 'aktif' ? 'Aktif' : statusInfo.isExpired ? 'Kadaluarsa' : 'Tidak Aktif',
    };

    let cx = MX;
    for (const c of cols) {
      if (c.key === 'id') {
        doc.setFont('courier', 'bold');
        doc.setTextColor(125, 6, 6);
      } else if (c.key === 'name') {
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
      } else {
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(51, 65, 85);
      }
      const txt = truncatePdfText(doc, values[c.key], c.width - 3);
      if (c.align === 'center') {
        doc.text(txt, cx + c.width / 2, y + 3.55, { align: 'center' });
      } else {
        doc.text(txt, cx + 1.8, y + 3.55);
      }
      cx += c.width;
    }

    y += rowH;
  });

  // Optional signature block for board archive
  if (options.includeSignatures) {
    if (y + 34 > BOTTOM_LIMIT) {
      doc.addPage();
      y = 20;
    } else {
      y += 8;
    }

    const leftCenter = MX + 58;
    const rightCenter = PAGE_W - MX - 58;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text('Mengetahui,', leftCenter, y, { align: 'center' });
    doc.text(`Jepara, ${reportDate}`, rightCenter, y, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.text('Ketua FORKI Kabupaten Jepara', leftCenter, y + 4.5, { align: 'center' });
    doc.text('Sekretaris / Admin Pendataan', rightCenter, y + 4.5, { align: 'center' });

    const sigLineY = y + 23;
    doc.setDrawColor(100, 116, 139);
    doc.setLineWidth(0.35);
    doc.line(leftCenter - 32, sigLineY, leftCenter + 32, sigLineY);
    doc.line(rightCenter - 32, sigLineY, rightCenter + 32, sigLineY);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(
      options.chairmanName?.trim() || '______________________________',
      leftCenter,
      sigLineY + 4.2,
      { align: 'center' }
    );
    doc.text(
      options.secretaryName?.trim() || '______________________________',
      rightCenter,
      sigLineY + 4.2,
      { align: 'center' }
    );
  }

  // Page Footers
  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(MX, PAGE_H - 10, PAGE_W - MX, PAGE_H - 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Arsip Pengurus FORKI JEPARA  •  ${options.filterLabel}  •  Dicetak ${reportDate}`,
      MX,
      PAGE_H - 6
    );
    doc.text(`Hal ${p}/${pageCount}`, PAGE_W - MX, PAGE_H - 6, { align: 'right' });
  }

  const dateStr = new Date().toISOString().slice(0, 10);
  doc.save(`Laporan_Rekap_Forki_JE_${dateStr}.pdf`);
}

/**
 * Prints the compact report directly using a hidden sandboxed iframe
 * (never opens popups or uses window.open). All dynamic values are HTML-escaped.
 */
export function printForkiRecapViaIframe(options: ForkiRecapPdfOptions): void {
  const sorted = sortMembersForReport(options.members);
  const summary = buildForkiRecapSummary(sorted);
  const reportDate = formatIndonesianReportDate(new Date());

  const miniTableHtml = (title: string, rows: typeof summary.perguruanRows) => `
    <div class="mini-card">
      <h3>${escapeReportText(title)}</h3>
      <table>
        <thead>
          <tr><th>Nama</th><th class="num">Total</th><th class="num">Aktif</th><th class="num">Foto</th></tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (r) =>
                `<tr><td>${escapeReportText(r.label)}</td><td class="num">${r.total}</td><td class="num">${r.active}</td><td class="num">${r.withPhoto}</td></tr>`
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;

  const memberRowsHtml = sorted
    .map((m, idx) => {
      const statusInfo = getForkiStatusInfo(m);
      return `
      <tr>
        <td class="center">${m.noUrut > 0 ? m.noUrut : idx + 1}</td>
        <td class="mono">${escapeReportText(m.memberId)}</td>
        <td class="bold">${escapeReportText(m.name)}</td>
        <td>${escapeReportText(m.ttl || '-')}</td>
        <td>${escapeReportText(m.address || '-')}</td>
        <td>${escapeReportText(extractKecamatan(m.address))}</td>
        <td>${escapeReportText(m.perguruan || '-')}</td>
        <td class="center">${memberHasAnyPhoto(m) ? 'Ada' : '-'}</td>
        <td class="center">${escapeReportText(statusInfo.detailLabel)}</td>
      </tr>`;
    })
    .join('');

  const html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Laporan Rekapitulasi Anggota FORKI JEPARA</title>
  <style>
    @page { size: A4 landscape; margin: 10mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #0f172a; font-size: 9px; line-height: 1.3; }
    .banner { background: #1e3a5f; color: #fff; padding: 10px 14px; border-bottom: 3px solid #7d0606; border-radius: 4px; display: flex; justify-content: space-between; align-items: center; }
    .banner h1 { margin: 0; font-size: 14px; letter-spacing: 0.2px; }
    .banner p { margin: 2px 0 0; font-size: 9px; color: #e2e8f0; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 10px 0; }
    .kpi { border: 1px solid #cbd5e1; background: #f8fafc; border-radius: 4px; padding: 6px 8px; }
    .kpi .lbl { font-size: 7.5px; text-transform: uppercase; color: #64748b; font-weight: bold; }
    .kpi .val { font-size: 14px; font-weight: bold; margin: 2px 0; color: #0f172a; }
    .kpi .sub { font-size: 7.5px; color: #64748b; }
    .mini-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 10px; }
    .mini-card h3 { margin: 0 0 3px; font-size: 9px; color: #1e3a5f; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #cbd5e1; padding: 3px 4px; text-align: left; vertical-align: top; }
    thead th { background: #1e3a5f; color: #fff; font-size: 7.5px; text-transform: uppercase; }
    .mini-card thead th { background: #f1f5f9; color: #334155; }
    tbody tr:nth-child(even) td { background: #f8fafc; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .center { text-align: center; }
    .mono { font-family: monospace; font-weight: bold; color: #7d0606; white-space: nowrap; }
    .bold { font-weight: bold; }
    .section-title { margin: 8px 0 3px; font-size: 9.5px; color: #1e3a5f; font-weight: bold; }
    .sigs { display: flex; justify-content: space-between; margin-top: 22px; page-break-inside: avoid; padding: 0 40px; text-align: center; }
    .sig-box { width: 220px; }
    .sig-space { height: 48px; }
    .sig-line { border-top: 1px solid #334155; padding-top: 3px; font-weight: bold; }
  </style>
</head>
<body>
  <div class="banner">
    <div>
      <h1>LAPORAN REKAPITULASI DATA ANGGOTA FORKI.JE</h1>
      <p>FORKI Kabupaten Jepara &bull; Cakupan: ${escapeReportText(options.filterLabel)}</p>
    </div>
    <div style="text-align:right;font-size:9px;">Tanggal Cetak<br/><strong>${escapeReportText(reportDate)}</strong></div>
  </div>
  <div class="kpis">
    <div class="kpi"><div class="lbl">Total Anggota</div><div class="val">${summary.total}</div><div class="sub">${summary.active} aktif &bull; ${summary.inactive} nonaktif</div></div>
    <div class="kpi"><div class="lbl">Jumlah Perguruan</div><div class="val" style="color:#7d0606">${summary.perguruanRows.length}</div><div class="sub">perguruan terdaftar</div></div>
    <div class="kpi"><div class="lbl">Asal Kecamatan</div><div class="val">${summary.kecamatanRows.length}</div><div class="sub">wilayah kecamatan</div></div>
    <div class="kpi"><div class="lbl">Kelengkapan Foto</div><div class="val">${summary.withPhoto}/${summary.total}</div><div class="sub">${summary.photoPct}% sudah berfoto</div></div>
  </div>
  ${
    options.includeBreakdown
      ? `<div class="mini-grid">
          ${miniTableHtml('Ringkasan per Perguruan', summary.perguruanRows)}
          ${miniTableHtml('Ringkasan per Kecamatan / Daerah', summary.kecamatanRows)}
        </div>`
      : ''
  }
  <div class="section-title">Daftar Anggota (${sorted.length} atlet)</div>
  <table>
    <thead>
      <tr>
        <th class="center" style="width:26px">No</th>
        <th style="width:86px">No. Regestrasi</th>
        <th>Nama Atlet</th>
        <th>Tempat, Tgl Lahir</th>
        <th>Alamat</th>
        <th>Kecamatan</th>
        <th>Perguruan</th>
        <th class="center" style="width:36px">Foto</th>
        <th class="center" style="width:44px">Status</th>
      </tr>
    </thead>
    <tbody>${memberRowsHtml}</tbody>
  </table>
  ${
    options.includeSignatures
      ? `<div class="sigs">
          <div class="sig-box">
            <div>Mengetahui,<br/><strong>Ketua FORKI Kabupaten Jepara</strong></div>
            <div class="sig-space"></div>
            <div class="sig-line">${escapeReportText(options.chairmanName?.trim() || '__________________________')}</div>
          </div>
          <div class="sig-box">
            <div>Jepara, ${escapeReportText(reportDate)}<br/><strong>Sekretaris / Admin Pendataan</strong></div>
            <div class="sig-space"></div>
            <div class="sig-line">${escapeReportText(options.secretaryName?.trim() || '__________________________')}</div>
          </div>
        </div>`
      : ''
  }
</body>
</html>`;

  const existing = document.getElementById('forki-recap-print-frame');
  if (existing) existing.remove();

  const iframe = document.createElement('iframe');
  iframe.id = 'forki-recap-print-frame';
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    iframe.remove();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => iframe.remove(), 1500);
    }
  }, 150);
}
