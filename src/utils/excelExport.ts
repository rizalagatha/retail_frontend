import ExcelJS from "exceljs";

export interface ExportColumn {
  header: string;
  key: string;
  width: number;
  numFmt?: string;
  align?: "left" | "center" | "right";
  wrap?: boolean;
  sum?: boolean;
}

export type ExportCell = string | number;

export interface ExportThumb {
  base64: string;
  width: number;
  height: number;
}

const EXCEL_RED = "FFB71C1C";
const EXCEL_RED_SOFT = "FFFDECEA";
const EXCEL_BORDER = { style: "thin" as const, color: { argb: "FFBDBDBD" } };
const IMG_COL_WIDTH = 22;
const IMG_ROW_HEIGHT_PT = 132;

export const buildStyledWorkbook = async (opts: {
  sheetName: string;
  title: string;
  subtitle: string;
  columns: ExportColumn[];
  rows: Record<string, ExportCell>[];
  filename: string;
  groupIds?: number[]; // indeks dokumen per baris: zebra & pemisah per dokumen
  rowImages?: ExportThumb[][]; // gambar per baris, sejajar dengan rows
  imageColCount?: number;
}) => {
  const { sheetName, title, subtitle, columns, rows, filename, groupIds, rowImages } = opts;
  const imageColCount = opts.imageColCount ?? 0;
  const textCols = columns.length;
  const totalCols = textCols + imageColCount;
  const HEADER_ROW = 4;
  const box = {
    top: EXCEL_BORDER,
    left: EXCEL_BORDER,
    bottom: EXCEL_BORDER,
    right: EXCEL_BORDER,
  };

  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet(sheetName, {
    views: [{ state: "frozen", ySplit: HEADER_ROW }],
  });
  ws.columns = [
    ...columns.map((c) => ({ key: c.key, width: c.width })),
    ...Array.from({ length: imageColCount }, (_, i) => ({ key: `img${i}`, width: IMG_COL_WIDTH })),
  ];

  // Judul & periode
  ws.mergeCells(1, 1, 1, totalCols);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = title;
  titleCell.font = { bold: true, size: 14, color: { argb: EXCEL_RED } };
  titleCell.alignment = { vertical: "middle", horizontal: "left" };
  ws.getRow(1).height = 24;

  ws.mergeCells(2, 1, 2, totalCols);
  const subtitleCell = ws.getCell(2, 1);
  subtitleCell.value = subtitle;
  subtitleCell.font = { italic: true, size: 10, color: { argb: "FF616161" } };

  // Header kolom
  const headerTitles = [
    ...columns.map((c) => c.header),
    ...Array.from({ length: imageColCount }, (_, i) => `Nota ${i + 1}`),
  ];
  const headerRow = ws.getRow(HEADER_ROW);
  headerRow.height = 24;
  headerTitles.forEach((text, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = text;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: EXCEL_RED } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = box;
  });

  // Data
  rows.forEach((r, idx) => {
    const rowNum = HEADER_ROW + 1 + idx;
    const row = ws.getRow(rowNum);
    const group = groupIds ? groupIds[idx] : idx;
    const isGroupStart = groupIds !== undefined && idx > 0 && groupIds[idx] !== groupIds[idx - 1];
    const imgs = rowImages?.[idx] ?? [];
    const border = {
      ...box,
      top: isGroupStart ? { style: "thin" as const, color: { argb: EXCEL_RED } } : EXCEL_BORDER,
    };

    if (imgs.length > 0) row.height = IMG_ROW_HEIGHT_PT;

    for (let i = 0; i < totalCols; i++) {
      const cell = row.getCell(i + 1);
      const c = i < textCols ? columns[i] : undefined;
      if (c) {
        cell.value = r[c.key];
        if (c.numFmt) cell.numFmt = c.numFmt;
        cell.alignment = {
          vertical: "middle",
          horizontal: c.align ?? (typeof r[c.key] === "number" ? "right" : "left"),
          wrapText: c.wrap ?? false,
        };
      } else {
        cell.alignment = { vertical: "middle", horizontal: "center" };
      }
      cell.border = border;
      if (group % 2 === 1) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFAFAFA" } };
      }
    }

    imgs.forEach((img, k) => {
      const imageId = workbook.addImage({ base64: img.base64, extension: "jpeg" });
      ws.addImage(imageId, {
        tl: { col: textCols + k + 0.08, row: rowNum - 1 + 0.06 },
        ext: { width: img.width, height: img.height },
      });
    });
  });

  // Baris total (hanya kolom bertanda sum)
  const firstSum = columns.findIndex((c) => c.sum);
  if (firstSum >= 0) {
    const totalRowNum = HEADER_ROW + 1 + rows.length;
    const totalRow = ws.getRow(totalRowNum);
    for (let i = 0; i < totalCols; i++) {
      const cell = totalRow.getCell(i + 1);
      const c = i < textCols ? columns[i] : undefined;
      if (c?.sum) {
        cell.value = rows.reduce((acc, r) => acc + Number(r[c.key] ?? 0), 0);
        if (c.numFmt) cell.numFmt = c.numFmt;
        cell.alignment = { vertical: "middle", horizontal: "right" };
      }
      cell.font = { bold: true, color: { argb: EXCEL_RED } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: EXCEL_RED_SOFT } };
      cell.border = { ...box, top: { style: "medium", color: { argb: EXCEL_RED } } };
    }
    if (firstSum > 0) {
      ws.mergeCells(totalRowNum, 1, totalRowNum, firstSum);
      const label = ws.getCell(totalRowNum, 1);
      label.value = "TOTAL";
      label.alignment = { vertical: "middle", horizontal: "right" };
    }
  }

  ws.autoFilter = {
    from: { row: HEADER_ROW, column: 1 },
    to: { row: HEADER_ROW, column: textCols },
  };

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
};
