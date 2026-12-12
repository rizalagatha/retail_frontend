<script setup lang="ts">
import { ref, reactive, onMounted, computed, watch } from "vue";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import api from "@/services/api";
import PageLayout from "@/components/PageLayout.vue";
import ExcelJS from "exceljs";
import type { AxiosError } from "axios";
import AppDataTable from "@/components/AppDataTable.vue";
import { formatRupiah } from "@/utils/formatRupiah";
import { applyRoundingPolicy } from "@/utils/numberUtils";
import { AppConfig } from "@/config/appConfig";

// --- Inisialisasi & State ---
interface SalesVsTargetItem {
  tahun: number;
  bulan: number;
  kode_cabang: string;
  nama_cabang: string;
  qty_bulan_ini: number;
  nominal_bulan_ini: number;
  target_bulan_ini: number;
  qty_bulan_lalu: number;
  nominal_bulan_lalu: number;
  realisasi_kumulatif: number;
  target_kumulatif: number;
  realisasi_bulan_ini_thn_lalu: number;
  realisasi_akhir_tahun: number;
  target_akhir_tahun: number;
}
interface TotalSummary {
  qty_bulan_ini: number;
  nominal_bulan_ini: number;
  target_bulan_ini: number;
  persen_target_bulan_ini: number;
  qty_bulan_lalu: number;
  nominal_bulan_lalu: number;
  persen_bulan_lalu: number;
  realisasi_kumulatif: number;
  target_kumulatif: number;
  persen_target_kumulatif: number;
  realisasi_bulan_ini_thn_lalu: number;
  persen_thn_lalu: number;
  realisasi_akhir_tahun: number;
  target_akhir_tahun: number;
  persen_target_akhir_tahun: number;
}
interface MonthBlock {
  bulan: number;
  rows: SalesVsTargetItem[];
  totals: TotalSummary;
}

const toast = useToast();
const authStore = useAuthStore();
const MENU_ID = "509";

const items = ref<SalesVsTargetItem[]>([]);
const isLoading = ref(true);

const currentYear = new Date().getFullYear();
const currentMonth = new Date().getMonth() + 1;

const filters = reactive({
  tahun: currentYear,
  bulanDari: 1,
  bulanSampai: currentMonth,
});

// Filter tampilan client-side (tidak memicu request ulang ke backend)
const uiFilter = reactive({
  cabang: "ALL",
  search: "",
});

const yearOptions = [currentYear - 1, currentYear, currentYear + 1];
const monthOptions = [
  { value: 1, title: "Januari" },
  { value: 2, title: "Februari" },
  { value: 3, title: "Maret" },
  { value: 4, title: "April" },
  { value: 5, title: "Mei" },
  { value: 6, title: "Juni" },
  { value: 7, title: "Juli" },
  { value: 8, title: "Agustus" },
  { value: 9, title: "September" },
  { value: 10, title: "Oktober" },
  { value: 11, title: "November" },
  { value: 12, title: "Desember" },
];

const namaBulan = (b: number) => monthOptions.find((m) => m.value === b)?.title || String(b);

const sampaiOptions = computed(() => monthOptions.filter((m) => m.value >= filters.bulanDari));
const onBulanDariChange = (value: number) => {
  filters.bulanDari = value;
  if (filters.bulanSampai < value) filters.bulanSampai = value;
};

const setShortcutBulanIni = () => {
  filters.tahun = currentYear;
  filters.bulanDari = currentMonth;
  filters.bulanSampai = currentMonth;
};

const setShortcutYTD = () => {
  filters.tahun = currentYear;
  filters.bulanDari = 1;
  filters.bulanSampai = currentMonth;
};

const periodeText = computed(() =>
  filters.bulanDari === filters.bulanSampai
    ? `${namaBulan(filters.bulanDari)} ${filters.tahun}`
    : `${namaBulan(filters.bulanDari)} – ${namaBulan(filters.bulanSampai)} ${filters.tahun}`
);

// Daftar store unik dari data yang dimuat
const cabangList = computed(() => {
  const seen = new Map<string, string>();
  for (const item of items.value) {
    if (!seen.has(item.kode_cabang)) seen.set(item.kode_cabang, item.nama_cabang);
  }
  return [...seen.entries()]
    .map(([kode, nama]) => ({ kode, nama }))
    .sort((a, b) => a.kode.localeCompare(b.kode));
});

const cabangDropdownOptions = computed(() => [
  { title: "Semua Store", value: "ALL" },
  ...cabangList.value.map((c) => ({ title: `${c.kode} - ${c.nama}`, value: c.kode })),
]);

// Data yang ditampilkan di tabel setelah filter store/search
const displayedItems = computed(() => {
  const q = uiFilter.search.trim().toLowerCase();
  return items.value.filter((item) => {
    if (uiFilter.cabang !== "ALL" && item.kode_cabang !== uiFilter.cabang) return false;
    if (q) {
      return (
        item.kode_cabang.toLowerCase().includes(q) || item.nama_cabang.toLowerCase().includes(q)
      );
    }
    return true;
  });
});

// --- Perhitungan total (per bulan) ---
const computeTotals = (list: SalesVsTargetItem[]): TotalSummary => {
  const rnd = (val: number) => applyRoundingPolicy(val, AppConfig.roundingPolicy);
  const sum = (pick: (item: SalesVsTargetItem) => number) =>
    rnd(list.reduce((acc, item) => acc + (Number(pick(item)) || 0), 0));

  const totals = {
    qty_bulan_ini: sum((i) => i.qty_bulan_ini),
    nominal_bulan_ini: sum((i) => i.nominal_bulan_ini),
    target_bulan_ini: sum((i) => i.target_bulan_ini),
    qty_bulan_lalu: sum((i) => i.qty_bulan_lalu),
    nominal_bulan_lalu: sum((i) => i.nominal_bulan_lalu),
    realisasi_kumulatif: sum((i) => i.realisasi_kumulatif),
    target_kumulatif: sum((i) => i.target_kumulatif),
    realisasi_bulan_ini_thn_lalu: sum((i) => i.realisasi_bulan_ini_thn_lalu),
    realisasi_akhir_tahun: sum((i) => i.realisasi_akhir_tahun),
    target_akhir_tahun: sum((i) => i.target_akhir_tahun),
  };

  return {
    ...totals,
    persen_target_bulan_ini: totals.target_bulan_ini
      ? (totals.nominal_bulan_ini / totals.target_bulan_ini) * 100
      : 0,
    persen_bulan_lalu: totals.nominal_bulan_lalu
      ? (totals.nominal_bulan_ini / totals.nominal_bulan_lalu) * 100
      : 0,
    persen_target_kumulatif: totals.target_kumulatif
      ? (totals.realisasi_kumulatif / totals.target_kumulatif) * 100
      : 0,
    persen_thn_lalu: totals.realisasi_bulan_ini_thn_lalu
      ? (totals.nominal_bulan_ini / totals.realisasi_bulan_ini_thn_lalu) * 100
      : 0,
    persen_target_akhir_tahun: totals.target_akhir_tahun
      ? (totals.realisasi_kumulatif / totals.target_akhir_tahun) * 100
      : 0,
  };
};

const groupByMonth = (list: SalesVsTargetItem[]): MonthBlock[] => {
  const groups = new Map<number, SalesVsTargetItem[]>();
  for (const item of list) {
    const group = groups.get(item.bulan);
    if (group) group.push(item);
    else groups.set(item.bulan, [item]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([bulan, rows]) => ({ bulan, rows, totals: computeTotals(rows) }));
};

const monthBlocks = computed(() => groupByMonth(displayedItems.value));
const blockByMonth = computed(
  () => new Map(monthBlocks.value.map((block) => [block.bulan, block]))
);
const emptyTotals = computeTotals([]);

// Ringkasan KPI untuk bulan terakhir dalam rentang filter
const latestSummary = computed(() => {
  if (monthBlocks.value.length === 0) {
    return { bulanLabel: "-", totals: emptyTotals };
  }
  const lastBlock = monthBlocks.value[monthBlocks.value.length - 1];
  return {
    bulanLabel: `${namaBulan(lastBlock.bulan)} ${filters.tahun}`,
    totals: lastBlock.totals,
  };
});

const sameRow = (a: SalesVsTargetItem | undefined, b: SalesVsTargetItem) =>
  a !== undefined && a.kode_cabang === b.kode_cabang;
const isFirstRow = (item: SalesVsTargetItem) =>
  sameRow(blockByMonth.value.get(item.bulan)?.rows[0], item);
const isLastRow = (item: SalesVsTargetItem) => {
  const rows = blockByMonth.value.get(item.bulan)?.rows;
  return sameRow(rows?.[rows.length - 1], item);
};
const rowNo = (item: SalesVsTargetItem) =>
  (blockByMonth.value.get(item.bulan)?.rows.findIndex((r) => sameRow(r, item)) ?? -1) + 1;
const totalsOf = (bulan: number) => blockByMonth.value.get(bulan)?.totals ?? emptyTotals;

const pctClass = (val: number) => {
  if (val >= 100) return "pct-good";
  if (val >= 80) return "pct-warn";
  return "pct-low";
};

// --- Spesifikasi kolom Excel ---
type CellKind = "text" | "int" | "rupiah" | "pct";
type ExportGroup = "ident" | "periode" | "lalu" | "kum" | "thnLalu" | "akhir";

interface ExportColumn {
  group: ExportGroup;
  header: string;
  width: number;
  kind: CellKind;
  align: "left" | "center" | "right";
  value: (item: SalesVsTargetItem, index: number) => string | number;
  total?: (t: TotalSummary) => number;
}

const GROUP_TITLES: Record<ExportGroup, string> = {
  ident: "",
  periode: "Bulan Ini",
  lalu: "Bulan Lalu",
  kum: "Kum. s.d Bulan Ini",
  thnLalu: "Bulan Ini Tahun Lalu",
  akhir: "s.d Akhir Tahun",
};

const GROUP_COLORS: Record<ExportGroup, { top: string; sub: string }> = {
  ident: { top: "FFFFEBEE", sub: "FFFFEBEE" },
  periode: { top: "FFBBDEFB", sub: "FFE3F2FD" },
  lalu: { top: "FFC8E6C9", sub: "FFF1F8E9" },
  kum: { top: "FFFFE0B2", sub: "FFFFF3E0" },
  thnLalu: { top: "FFE1BEE7", sub: "FFF3E5F5" },
  akhir: { top: "FFFFCDD2", sub: "FFFFEBEE" },
};

const pct = (num: number, den: number): number =>
  den > 0 ? Number(((num / den) * 100).toFixed(2)) : 0;
const round2 = (v: number): number => Number(v.toFixed(2));

const buildExportColumns = (): ExportColumn[] => [
  {
    group: "ident",
    header: "No",
    width: 5,
    kind: "int",
    align: "center",
    value: (_i, idx) => idx + 1,
  },
  {
    group: "ident",
    header: "Tahun",
    width: 8,
    kind: "text",
    align: "center",
    value: (i) => i.tahun,
  },
  {
    group: "ident",
    header: "Bulan",
    width: 8,
    kind: "text",
    align: "center",
    value: (i) => i.bulan,
  },
  {
    group: "ident",
    header: "Kode Cabang",
    width: 14,
    kind: "text",
    align: "left",
    value: (i) => i.kode_cabang,
  },
  {
    group: "ident",
    header: "Nama Cabang",
    width: 26,
    kind: "text",
    align: "left",
    value: (i) => i.nama_cabang,
  },
  {
    group: "periode",
    header: "Qty",
    width: 10,
    kind: "int",
    align: "right",
    value: (i) => i.qty_bulan_ini,
    total: (t) => t.qty_bulan_ini,
  },
  {
    group: "periode",
    header: "Nominal",
    width: 18,
    kind: "rupiah",
    align: "right",
    value: (i) => i.nominal_bulan_ini,
    total: (t) => t.nominal_bulan_ini,
  },
  {
    group: "periode",
    header: "Target",
    width: 18,
    kind: "rupiah",
    align: "right",
    value: (i) => i.target_bulan_ini,
    total: (t) => t.target_bulan_ini,
  },
  {
    group: "periode",
    header: "%",
    width: 8,
    kind: "pct",
    align: "right",
    value: (i) => pct(i.nominal_bulan_ini, i.target_bulan_ini),
    total: (t) => round2(t.persen_target_bulan_ini),
  },
  {
    group: "lalu",
    header: "Qty",
    width: 10,
    kind: "int",
    align: "right",
    value: (i) => i.qty_bulan_lalu,
    total: (t) => t.qty_bulan_lalu,
  },
  {
    group: "lalu",
    header: "Nominal",
    width: 18,
    kind: "rupiah",
    align: "right",
    value: (i) => i.nominal_bulan_lalu,
    total: (t) => t.nominal_bulan_lalu,
  },
  {
    group: "lalu",
    header: "%",
    width: 8,
    kind: "pct",
    align: "right",
    value: (i) => pct(i.nominal_bulan_ini, i.nominal_bulan_lalu),
    total: (t) => round2(t.persen_bulan_lalu),
  },
  {
    group: "kum",
    header: "Realisasi",
    width: 18,
    kind: "rupiah",
    align: "right",
    value: (i) => i.realisasi_kumulatif,
    total: (t) => t.realisasi_kumulatif,
  },
  {
    group: "kum",
    header: "Target",
    width: 18,
    kind: "rupiah",
    align: "right",
    value: (i) => i.target_kumulatif,
    total: (t) => t.target_kumulatif,
  },
  {
    group: "kum",
    header: "%",
    width: 8,
    kind: "pct",
    align: "right",
    value: (i) => pct(i.realisasi_kumulatif, i.target_kumulatif),
    total: (t) => round2(t.persen_target_kumulatif),
  },
  {
    group: "thnLalu",
    header: "Realisasi",
    width: 18,
    kind: "rupiah",
    align: "right",
    value: (i) => i.realisasi_bulan_ini_thn_lalu,
    total: (t) => t.realisasi_bulan_ini_thn_lalu,
  },
  {
    group: "thnLalu",
    header: "%",
    width: 8,
    kind: "pct",
    align: "right",
    value: (i) => pct(i.nominal_bulan_ini, i.realisasi_bulan_ini_thn_lalu),
    total: (t) => round2(t.persen_thn_lalu),
  },
  {
    group: "akhir",
    header: "Realisasi",
    width: 18,
    kind: "rupiah",
    align: "right",
    value: (i) => i.realisasi_akhir_tahun,
    total: (t) => t.realisasi_akhir_tahun,
  },
  {
    group: "akhir",
    header: "Target",
    width: 18,
    kind: "rupiah",
    align: "right",
    value: (i) => i.target_akhir_tahun,
    total: (t) => t.target_akhir_tahun,
  },
  {
    group: "akhir",
    header: "%",
    width: 8,
    kind: "pct",
    align: "right",
    value: (i) => pct(i.realisasi_kumulatif, i.target_akhir_tahun),
    total: (t) => round2(t.persen_target_akhir_tahun),
  },
];

const buildExportWorkbook = (rows: SalesVsTargetItem[]): ExcelJS.Workbook => {
  const columns = buildExportColumns();
  const identCount = columns.filter((c) => c.group === "ident").length;

  const borderThin: Partial<ExcelJS.Borders> = {
    top: { style: "thin" },
    left: { style: "thin" },
    bottom: { style: "thin" },
    right: { style: "thin" },
  };
  const borderMedium: Partial<ExcelJS.Borders> = {
    top: { style: "medium" },
    left: { style: "thin" },
    bottom: { style: "medium" },
    right: { style: "thin" },
  };

  const styleHeader = (cell: ExcelJS.Cell, argb: string) => {
    cell.font = { bold: true, color: { argb: "FFB71C1C" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb } };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: false };
    cell.border = borderThin;
  };
  const applyNumFmt = (cell: ExcelJS.Cell, col: ExportColumn) => {
    if (col.kind === "rupiah") cell.numFmt = "#,##0";
    if (col.kind === "pct") cell.numFmt = '0.00"%"';
  };

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Sales VS Target");
  sheet.columns = columns.map((c) => ({ width: c.width }));

  const row1 = sheet.addRow(
    columns.map((c, idx) => {
      if (c.group === "ident") return c.header;
      return idx === 0 || columns[idx - 1].group !== c.group ? GROUP_TITLES[c.group] : "";
    })
  );
  row1.height = 28;
  row1.eachCell({ includeEmpty: true }, (cell, colNum) =>
    styleHeader(cell, GROUP_COLORS[columns[colNum - 1].group].top)
  );

  const row2 = sheet.addRow(columns.map((c) => (c.group === "ident" ? "" : c.header)));
  row2.height = 22;
  row2.eachCell({ includeEmpty: true }, (cell, colNum) =>
    styleHeader(cell, GROUP_COLORS[columns[colNum - 1].group].sub)
  );

  columns.forEach((c, idx) => {
    if (c.group === "ident") sheet.mergeCells(1, idx + 1, 2, idx + 1);
  });
  let start = 0;
  while (start < columns.length) {
    let end = start;
    while (end + 1 < columns.length && columns[end + 1].group === columns[start].group) end++;
    if (columns[start].group !== "ident" && end > start) {
      sheet.mergeCells(1, start + 1, 1, end + 1);
    }
    start = end + 1;
  }

  for (const block of groupByMonth(rows)) {
    const judul = `${namaBulan(block.bulan).toUpperCase()} ${block.rows[0].tahun}`;

    const band = sheet.addRow([judul]);
    band.height = 20;
    sheet.mergeCells(band.number, 1, band.number, columns.length);
    const bandCell = band.getCell(1);
    bandCell.font = { bold: true, color: { argb: "FFB71C1C" } };
    bandCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFEBEE" } };
    bandCell.alignment = { horizontal: "left", vertical: "middle" };
    bandCell.border = borderThin;

    block.rows.forEach((item, index) => {
      const dataRow = sheet.addRow(columns.map((c) => c.value(item, index)));
      dataRow.eachCell({ includeEmpty: true }, (cell, colNum) => {
        const col = columns[colNum - 1];
        cell.border = borderThin;
        cell.alignment = { vertical: "middle", horizontal: col.align };
        applyNumFmt(cell, col);
      });
    });

    const subRow = sheet.addRow(
      columns.map((c, idx) =>
        idx === 0
          ? `SUBTOTAL ${namaBulan(block.bulan).toUpperCase()} :`
          : c.total
          ? c.total(block.totals)
          : ""
      )
    );
    subRow.height = 22;
    sheet.mergeCells(subRow.number, 1, subRow.number, identCount);
    subRow.eachCell({ includeEmpty: true }, (cell, colNum) => {
      cell.font = { bold: true };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF5F5F5" } };
      cell.border = borderMedium;
      cell.alignment = { vertical: "middle", horizontal: "right" };
      applyNumFmt(cell, columns[colNum - 1]);
    });
  }

  sheet.views = [{ state: "frozen", xSplit: identCount, ySplit: 2 }];
  return workbook;
};

// --- Data & aksi ---
const canView = computed(() => authStore.can(MENU_ID, "view"));
const canExport = computed(() => authStore.can(MENU_ID, "view"));

let fetchSeq = 0;
const fetchData = async () => {
  const seq = ++fetchSeq;
  isLoading.value = true;
  try {
    const response = await api.get<SalesVsTargetItem[]>("/sales-vs-target", { params: filters });
    if (seq !== fetchSeq) return;
    items.value = response.data;
  } catch (error) {
    if (seq !== fetchSeq) return;
    const axiosError = error as AxiosError<{ message: string }>;
    toast.error(axiosError.response?.data?.message || "Gagal memuat data.");
  } finally {
    if (seq === fetchSeq) isLoading.value = false;
  }
};

// --- Export: pilih store ---
const isExportDialogOpen = ref(false);
const isExporting = ref(false);
const exportSearch = ref("");
const selectedCabang = ref<string[]>([]);

const filteredExportCabangList = computed(() => {
  const q = exportSearch.value.trim().toLowerCase();
  if (!q) return cabangList.value;
  return cabangList.value.filter(
    (c) => c.kode.toLowerCase().includes(q) || c.nama.toLowerCase().includes(q)
  );
});

const allCabangSelected = computed(
  () => cabangList.value.length > 0 && selectedCabang.value.length === cabangList.value.length
);
const someCabangSelected = computed(
  () => selectedCabang.value.length > 0 && !allCabangSelected.value
);
const toggleAllCabang = (checked: boolean | null) => {
  selectedCabang.value = checked ? cabangList.value.map((c) => c.kode) : [];
};

const openExportDialog = () => {
  if (!canExport.value) return toast.error("Anda tidak memiliki izin untuk mengekspor data.");
  if (items.value.length === 0) return toast.warning("Tidak ada data untuk diekspor.");
  exportSearch.value = "";
  selectedCabang.value =
    uiFilter.cabang !== "ALL" ? [uiFilter.cabang] : cabangList.value.map((c) => c.kode);
  isExportDialogOpen.value = true;
};

const exportToExcel = async () => {
  if (!canExport.value) return toast.error("Anda tidak memiliki izin untuk mengekspor data.");
  const rows = items.value.filter((i) => selectedCabang.value.includes(i.kode_cabang));
  if (rows.length === 0) return toast.warning("Pilih minimal satu store.");

  isExporting.value = true;
  try {
    const workbook = buildExportWorkbook(rows);
    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const pad = (n: number) => String(n).padStart(2, "0");
    a.download = `Laporan_SalesVsTarget_${filters.tahun}_${pad(filters.bulanDari)}-${pad(
      filters.bulanSampai
    )}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);

    isExportDialogOpen.value = false;
    toast.success(`Data ${selectedCabang.value.length} store berhasil diekspor.`);
  } catch (error) {
    console.error(error);
    toast.error("Gagal mengekspor data.");
  } finally {
    isExporting.value = false;
  }
};

onMounted(() => {
  if (!canView.value) {
    isLoading.value = false;
    toast.error("Anda tidak memiliki izin untuk melihat halaman ini.");
    items.value = [];
  }
});

watch(
  filters,
  () => {
    if (!canView.value) {
      isLoading.value = false;
      items.value = [];
      return;
    }
    fetchData();
  },
  { deep: true, immediate: true }
);
</script>

<template>
  <PageLayout title="Laporan Sales VS Target" icon="mdi-chart-line" :menu-id="MENU_ID" desktop-mode>
    <template #header-actions>
      <v-btn
        v-if="canExport"
        size="small"
        prepend-icon="mdi-file-excel"
        class="btn-primary-red"
        :disabled="isLoading || items.length === 0"
        @click="openExportDialog"
      >
        Export Excel
      </v-btn>
    </template>

    <div class="browse-content">
      <!-- Filter Bar -->
      <div class="filter-section">
        <v-select
          v-model="filters.tahun"
          :items="yearOptions"
          label="Tahun"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field field-tahun"
        />
        <v-select
          :model-value="filters.bulanDari"
          :items="monthOptions"
          item-title="title"
          item-value="value"
          label="Dari Bulan"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field field-bulan"
          @update:model-value="onBulanDariChange"
        />
        <v-select
          v-model="filters.bulanSampai"
          :items="sampaiOptions"
          item-title="title"
          item-value="value"
          label="Sampai Bulan"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field field-bulan"
        />

        <!-- Shortcut Periode -->
        <div class="d-flex align-center ga-1">
          <v-btn size="small" class="btn-header-action btn-auto-width" @click="setShortcutBulanIni">
            Bulan Ini
          </v-btn>
          <v-btn size="small" class="btn-header-action btn-auto-width" @click="setShortcutYTD">
            YTD
          </v-btn>
        </div>

        <v-divider vertical class="mx-1" style="height: 22px; align-self: center" />

        <!-- Filter Store Client-Side -->
        <v-select
          v-model="uiFilter.cabang"
          :items="cabangDropdownOptions"
          item-title="title"
          item-value="value"
          label="Store / Cabang"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field field-cabang"
        />

        <v-text-field
          v-model="uiFilter.search"
          placeholder="Cari kode / nama store..."
          prepend-inner-icon="mdi-magnify"
          density="compact"
          hide-details
          clearable
          variant="outlined"
          class="filter-field search-field"
        />

        <v-spacer />

        <v-btn
          icon="mdi-refresh"
          variant="text"
          size="small"
          color="red-darken-4"
          title="Muat ulang data"
          :loading="isLoading"
          @click="fetchData"
        />
      </div>

      <!-- KPI Summary Strip (Bulan Terakhir Periode) -->
      <div class="kpi-strip">
        <div class="kpi-card">
          <div class="kpi-label">Realisasi ({{ latestSummary.bulanLabel }})</div>
          <div class="kpi-value tabular-num">
            Rp {{ formatRupiah(latestSummary.totals.nominal_bulan_ini) }}
          </div>
          <div class="kpi-sub tabular-num">
            Qty: <strong>{{ formatRupiah(latestSummary.totals.qty_bulan_ini) }}</strong> pcs
          </div>
        </div>

        <div class="kpi-card">
          <div class="kpi-label">Target ({{ latestSummary.bulanLabel }})</div>
          <div class="kpi-value tabular-num">
            Rp {{ formatRupiah(latestSummary.totals.target_bulan_ini) }}
          </div>
          <div class="kpi-progress-wrap">
            <div class="kpi-progress-bar">
              <div
                class="kpi-progress-fill"
                :class="pctClass(latestSummary.totals.persen_target_bulan_ini)"
                :style="{
                  width: `${Math.min(
                    100,
                    Math.max(0, latestSummary.totals.persen_target_bulan_ini)
                  )}%`,
                }"
              />
            </div>
            <span
              class="kpi-pct-badge tabular-num"
              :class="pctClass(latestSummary.totals.persen_target_bulan_ini)"
            >
              {{ latestSummary.totals.persen_target_bulan_ini.toFixed(2) }}%
            </span>
          </div>
        </div>

        <div class="kpi-card">
          <div class="kpi-label">Kumulatif s.d {{ latestSummary.bulanLabel }}</div>
          <div class="kpi-value tabular-num">
            Rp {{ formatRupiah(latestSummary.totals.realisasi_kumulatif) }}
          </div>
          <div class="kpi-sub tabular-num">
            Target Kum:
            <strong>Rp {{ formatRupiah(latestSummary.totals.target_kumulatif) }}</strong>
            <span
              class="ms-1 font-weight-bold"
              :class="pctClass(latestSummary.totals.persen_target_kumulatif)"
            >
              ({{ latestSummary.totals.persen_target_kumulatif.toFixed(2) }}%)
            </span>
          </div>
        </div>

        <div class="kpi-card">
          <div class="kpi-label">
            Realisasi Tahun Lalu ({{
              namaBulan(monthBlocks[monthBlocks.length - 1]?.bulan || filters.bulanSampai)
            }}
            {{ filters.tahun - 1 }})
          </div>
          <div class="kpi-value tabular-num">
            Rp {{ formatRupiah(latestSummary.totals.realisasi_bulan_ini_thn_lalu) }}
          </div>
          <div class="kpi-sub tabular-num">
            Rasio YoY ({{ latestSummary.bulanLabel }}):
            <span class="font-weight-bold" :class="pctClass(latestSummary.totals.persen_thn_lalu)">
              {{ latestSummary.totals.persen_thn_lalu.toFixed(2) }}%
            </span>
          </div>
        </div>
      </div>

      <!-- Tabel Utama -->
      <div class="table-container">
        <AppDataTable
          :headers="[]"
          :items="displayedItems"
          :loading="isLoading"
          class="desktop-table sales-target-table fill-height-table"
          density="compact"
          fixed-header
          :items-per-page="-1"
          hide-default-footer
        >
          <template #thead>
            <thead>
              <!-- Baris Header Level 1 (Grup) -->
              <tr class="header-row-1">
                <th rowspan="2" class="text-center border-header th-ident sticky-col col-no">No</th>
                <th rowspan="2" class="text-center border-header th-ident sticky-col col-tahun">
                  Tahun
                </th>
                <th rowspan="2" class="text-center border-header th-ident sticky-col col-bulan">
                  Bulan
                </th>
                <th rowspan="2" class="text-center border-header th-ident sticky-col col-kode">
                  Kode
                </th>
                <th rowspan="2" class="text-left border-header th-ident sticky-col col-nama">
                  Nama Cabang / Store
                </th>

                <th colspan="4" class="text-center border-header th-grp-periode">Bulan Ini</th>
                <th colspan="3" class="text-center border-header th-grp-lalu">Bulan Lalu</th>
                <th colspan="3" class="text-center border-header th-grp-kum">Kum. s.d Bulan Ini</th>
                <th colspan="2" class="text-center border-header th-grp-thnlalu">
                  Bulan Ini Thn Lalu
                </th>
                <th colspan="3" class="text-center border-header th-grp-akhir">s.d Akhir Tahun</th>
              </tr>

              <!-- Baris Header Level 2 (Detail Kolom) -->
              <tr class="header-row-2">
                <!-- Bulan Ini -->
                <th class="text-center border-header th-sub-periode">Qty</th>
                <th class="text-center border-header th-sub-periode">Nominal</th>
                <th class="text-center border-header th-sub-periode">Target</th>
                <th class="text-center border-header th-sub-periode">%</th>

                <!-- Bulan Lalu -->
                <th class="text-center border-header th-sub-lalu">Qty</th>
                <th class="text-center border-header th-sub-lalu">Nominal</th>
                <th class="text-center border-header th-sub-lalu">%</th>

                <!-- Kumulatif -->
                <th class="text-center border-header th-sub-kum">Realisasi</th>
                <th class="text-center border-header th-sub-kum">Target</th>
                <th class="text-center border-header th-sub-kum">%</th>

                <!-- Tahun Lalu -->
                <th class="text-center border-header th-sub-thnlalu">Realisasi</th>
                <th class="text-center border-header th-sub-thnlalu">%</th>

                <!-- Akhir Tahun -->
                <th class="text-center border-header th-sub-akhir">Realisasi</th>
                <th class="text-center border-header th-sub-akhir">Target</th>
                <th class="text-center border-header th-sub-akhir">%</th>
              </tr>
            </thead>
          </template>

          <!-- Blok per bulan -->
          <template #item="{ item }">
            <tr v-if="isFirstRow(item)" class="month-band">
              <td colspan="5" class="border-cell sticky-col col-band-left font-weight-bold">
                <v-icon size="14" class="me-1">mdi-calendar-month</v-icon>
                {{ namaBulan(item.bulan).toUpperCase() }} {{ item.tahun }}
              </td>
              <td colspan="15" class="border-cell" />
            </tr>

            <tr class="data-row">
              <td class="text-center border-cell sticky-col col-no tabular-num">
                {{ rowNo(item) }}
              </td>
              <td class="text-center border-cell sticky-col col-tahun tabular-num">
                {{ item.tahun }}
              </td>
              <td class="text-center border-cell sticky-col col-bulan tabular-num">
                {{ item.bulan }}
              </td>
              <td
                class="text-center border-cell sticky-col col-kode font-weight-bold text-red-darken-4 tabular-num"
              >
                {{ item.kode_cabang }}
              </td>
              <td class="border-cell sticky-col col-nama font-weight-medium">
                {{ item.nama_cabang }}
              </td>

              <!-- Bulan Ini -->
              <td class="text-end border-cell tabular-num">
                {{ formatRupiah(item.qty_bulan_ini) }}
              </td>
              <td class="text-end border-cell tabular-num font-weight-medium">
                {{ formatRupiah(item.nominal_bulan_ini) }}
              </td>
              <td class="text-end border-cell tabular-num">
                {{ formatRupiah(item.target_bulan_ini) }}
              </td>
              <td class="text-end border-cell tabular-num font-weight-bold">
                <span
                  :class="
                    pctClass(
                      item.target_bulan_ini > 0
                        ? Math.max(0, (item.nominal_bulan_ini / item.target_bulan_ini) * 100)
                        : 0
                    )
                  "
                >
                  {{
                    item.target_bulan_ini > 0
                      ? Math.max(0, (item.nominal_bulan_ini / item.target_bulan_ini) * 100).toFixed(
                          2
                        )
                      : "0.00"
                  }}%
                </span>
              </td>

              <!-- Bulan Lalu -->
              <td class="text-end border-cell tabular-num">
                {{ formatRupiah(item.qty_bulan_lalu) }}
              </td>
              <td class="text-end border-cell tabular-num">
                {{ formatRupiah(item.nominal_bulan_lalu) }}
              </td>
              <td class="text-end border-cell tabular-num font-weight-bold">
                <span
                  :class="
                    pctClass(
                      item.nominal_bulan_lalu > 0
                        ? (item.nominal_bulan_ini / item.nominal_bulan_lalu) * 100
                        : 0
                    )
                  "
                >
                  {{
                    item.nominal_bulan_lalu > 0
                      ? ((item.nominal_bulan_ini / item.nominal_bulan_lalu) * 100).toFixed(2)
                      : "0.00"
                  }}%
                </span>
              </td>

              <!-- Kumulatif -->
              <td class="text-end border-cell tabular-num font-weight-medium">
                {{ formatRupiah(item.realisasi_kumulatif) }}
              </td>
              <td class="text-end border-cell tabular-num">
                {{ formatRupiah(item.target_kumulatif) }}
              </td>
              <td class="text-end border-cell tabular-num font-weight-bold">
                <span
                  :class="
                    pctClass(
                      item.target_kumulatif > 0
                        ? (item.realisasi_kumulatif / item.target_kumulatif) * 100
                        : 0
                    )
                  "
                >
                  {{
                    item.target_kumulatif > 0
                      ? ((item.realisasi_kumulatif / item.target_kumulatif) * 100).toFixed(2)
                      : "0.00"
                  }}%
                </span>
              </td>

              <!-- Tahun Lalu -->
              <td class="text-end border-cell tabular-num">
                {{ formatRupiah(item.realisasi_bulan_ini_thn_lalu) }}
              </td>
              <td class="text-end border-cell tabular-num font-weight-bold">
                <span
                  :class="
                    pctClass(
                      item.realisasi_bulan_ini_thn_lalu > 0
                        ? (item.nominal_bulan_ini / item.realisasi_bulan_ini_thn_lalu) * 100
                        : 0
                    )
                  "
                >
                  {{
                    item.realisasi_bulan_ini_thn_lalu > 0
                      ? (
                          (item.nominal_bulan_ini / item.realisasi_bulan_ini_thn_lalu) *
                          100
                        ).toFixed(2)
                      : "0.00"
                  }}%
                </span>
              </td>

              <!-- Akhir Tahun -->
              <td class="text-end border-cell tabular-num">
                {{ formatRupiah(item.realisasi_akhir_tahun) }}
              </td>
              <td class="text-end border-cell tabular-num">
                {{ formatRupiah(item.target_akhir_tahun) }}
              </td>
              <td class="text-end border-cell tabular-num font-weight-bold">
                <span
                  :class="
                    pctClass(
                      item.target_akhir_tahun > 0
                        ? Math.max(0, (item.realisasi_kumulatif / item.target_akhir_tahun) * 100)
                        : 0
                    )
                  "
                >
                  {{
                    item.target_akhir_tahun > 0
                      ? Math.max(
                          0,
                          (item.realisasi_kumulatif / item.target_akhir_tahun) * 100
                        ).toFixed(2)
                      : "0.00"
                  }}%
                </span>
              </td>
            </tr>

            <!-- Subtotal Per Bulan -->
            <tr v-if="isLastRow(item)" class="subtotal-row font-weight-bold">
              <td colspan="5" class="text-end border-cell sticky-col col-subtotal-left">
                SUBTOTAL {{ namaBulan(item.bulan).toUpperCase() }} :
              </td>

              <td class="text-end border-cell tabular-num">
                {{ formatRupiah(totalsOf(item.bulan).qty_bulan_ini) }}
              </td>
              <td class="text-end border-cell tabular-num">
                {{ formatRupiah(totalsOf(item.bulan).nominal_bulan_ini) }}
              </td>
              <td class="text-end border-cell tabular-num">
                {{ formatRupiah(totalsOf(item.bulan).target_bulan_ini) }}
              </td>
              <td
                class="text-end border-cell tabular-num"
                :class="pctClass(totalsOf(item.bulan).persen_target_bulan_ini)"
              >
                {{ totalsOf(item.bulan).persen_target_bulan_ini.toFixed(2) }}%
              </td>

              <td class="text-end border-cell tabular-num">
                {{ formatRupiah(totalsOf(item.bulan).qty_bulan_lalu) }}
              </td>
              <td class="text-end border-cell tabular-num">
                {{ formatRupiah(totalsOf(item.bulan).nominal_bulan_lalu) }}
              </td>
              <td
                class="text-end border-cell tabular-num"
                :class="pctClass(totalsOf(item.bulan).persen_bulan_lalu)"
              >
                {{ totalsOf(item.bulan).persen_bulan_lalu.toFixed(2) }}%
              </td>

              <td class="text-end border-cell tabular-num">
                {{ formatRupiah(totalsOf(item.bulan).realisasi_kumulatif) }}
              </td>
              <td class="text-end border-cell tabular-num">
                {{ formatRupiah(totalsOf(item.bulan).target_kumulatif) }}
              </td>
              <td
                class="text-end border-cell tabular-num"
                :class="pctClass(totalsOf(item.bulan).persen_target_kumulatif)"
              >
                {{ totalsOf(item.bulan).persen_target_kumulatif.toFixed(2) }}%
              </td>

              <td class="text-end border-cell tabular-num">
                {{ formatRupiah(totalsOf(item.bulan).realisasi_bulan_ini_thn_lalu) }}
              </td>
              <td
                class="text-end border-cell tabular-num"
                :class="pctClass(totalsOf(item.bulan).persen_thn_lalu)"
              >
                {{ totalsOf(item.bulan).persen_thn_lalu.toFixed(2) }}%
              </td>

              <td class="text-end border-cell tabular-num">
                {{ formatRupiah(totalsOf(item.bulan).realisasi_akhir_tahun) }}
              </td>
              <td class="text-end border-cell tabular-num">
                {{ formatRupiah(totalsOf(item.bulan).target_akhir_tahun) }}
              </td>
              <td
                class="text-end border-cell tabular-num"
                :class="pctClass(totalsOf(item.bulan).persen_target_akhir_tahun)"
              >
                {{ totalsOf(item.bulan).persen_target_akhir_tahun.toFixed(2) }}%
              </td>
            </tr>
          </template>
        </AppDataTable>
      </div>
    </div>
  </PageLayout>

  <!-- Dialog Export Excel -->
  <v-dialog v-model="isExportDialogOpen" max-width="440px">
    <v-card class="dialog-card rounded-lg overflow-hidden">
      <div class="dialog-header">
        <div class="d-flex align-center ga-2">
          <v-icon size="18" color="white">mdi-file-excel</v-icon>
          <span>Export Sales VS Target</span>
        </div>
        <v-btn
          icon="mdi-close"
          variant="text"
          size="small"
          color="white"
          @click="isExportDialogOpen = false"
        />
      </div>

      <v-card-text class="pa-4">
        <div class="export-info-box mb-3">
          <div>
            Periode: <strong>{{ periodeText }}</strong>
          </div>
          <div class="text-medium-emphasis">
            Seluruh bulan dalam periode diexport ke dalam 1 sheet Excel.
          </div>
        </div>

        <v-text-field
          v-model="exportSearch"
          placeholder="Cari store untuk export..."
          prepend-inner-icon="mdi-magnify"
          density="compact"
          variant="outlined"
          hide-details
          clearable
          class="export-search-field mb-2"
        />

        <v-checkbox
          :model-value="allCabangSelected"
          :indeterminate="someCabangSelected"
          :label="`Pilih Semua Store (${selectedCabang.length}/${cabangList.length})`"
          density="compact"
          hide-details
          color="red-darken-4"
          class="font-weight-bold"
          @update:model-value="toggleAllCabang"
        />
        <v-divider class="my-1" />
        <div class="export-list">
          <v-checkbox
            v-for="cabang in filteredExportCabangList"
            :key="cabang.kode"
            v-model="selectedCabang"
            :value="cabang.kode"
            :label="`${cabang.kode} - ${cabang.nama}`"
            density="compact"
            hide-details
            color="red-darken-4"
          />
        </div>
      </v-card-text>

      <v-card-actions class="pa-3 dialog-actions">
        <v-spacer />
        <v-btn size="small" class="btn-header-action" @click="isExportDialogOpen = false">
          Batal
        </v-btn>
        <v-btn
          size="small"
          class="btn-primary-red"
          :loading="isExporting"
          :disabled="selectedCabang.length === 0"
          prepend-icon="mdi-file-excel"
          @click="exportToExcel"
        >
          Export ({{ selectedCabang.length }} Store)
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
/* ==========================================================================
   TEMA MERAH KAOSAN (#B71C1C) & OVERRIDE CSS GLOBAL
   ========================================================================== */

.browse-content,
.dialog-card {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;
}

.browse-content {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 64px - 32px);
  overflow: hidden;
  padding: 0;
  gap: 0;
}

/* Tombol Header & Filter */
.btn-primary-red {
  background: linear-gradient(180deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  font-size: 11px !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  border-radius: 6px !important;
  height: 26px !important;
  padding: 0 10px !important;
}

.btn-header-action {
  background-color: rgba(183, 28, 28, 0.08) !important;
  color: #b71c1c !important;
  border: 1px solid rgba(183, 28, 28, 0.22) !important;
  font-weight: 700 !important;
  font-size: 11px !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  border-radius: 6px !important;
  height: 26px !important;
  padding: 0 10px !important;
}

.btn-header-action:hover {
  background-color: rgba(183, 28, 28, 0.14) !important;
}

/* Filter Bar (Override aturan width: 28px pada .filter-section .v-btn global) */
.filter-section {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 8px !important;
  padding: 8px 12px !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
  border-bottom: 1px solid rgba(183, 28, 28, 0.15) !important;
}

.filter-section :deep(.field-tahun) {
  width: 105px !important;
  min-width: 105px !important;
  flex: 0 0 105px !important;
}

.filter-section :deep(.field-bulan) {
  width: 135px !important;
  min-width: 135px !important;
  flex: 0 0 135px !important;
}

.filter-section :deep(.field-cabang) {
  width: 210px !important;
  min-width: 210px !important;
  flex: 0 0 210px !important;
}

.filter-section :deep(.search-field) {
  width: 220px !important;
  min-width: 220px !important;
  margin-left: 0 !important;
  flex: 0 0 220px !important;
}

.filter-section :deep(.btn-auto-width) {
  width: auto !important;
  min-width: auto !important;
  height: 28px !important;
  padding: 0 10px !important;
  flex: 0 0 auto !important;
}

.filter-field :deep(.v-field),
.export-search-field :deep(.v-field) {
  --v-field-border-radius: 8px;
  font-size: 11px !important;
  border-radius: 8px !important;
  background-color: rgb(var(--v-theme-surface)) !important;
  box-shadow: none !important;
}

.filter-field :deep(.v-field__outline),
.export-search-field :deep(.v-field__outline) {
  color: #b71c1c;
  --v-field-border-opacity: 0.28;
}

.filter-field :deep(.v-field--focused .v-field__outline),
.export-search-field :deep(.v-field--focused .v-field__outline) {
  --v-field-border-opacity: 1;
}

/* KPI Summary Strip */
.kpi-strip {
  flex-shrink: 0;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  padding: 10px 12px 0;
}

.kpi-card {
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid rgba(183, 28, 28, 0.16);
  background-color: rgba(183, 28, 28, 0.02);
}

.kpi-label {
  font-size: 10.5px;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), 0.65);
}

.kpi-value {
  font-size: 14px;
  font-weight: 800;
  color: rgb(var(--v-theme-on-surface));
  margin: 2px 0;
}

.kpi-sub {
  font-size: 10.5px;
  color: rgba(var(--v-theme-on-surface), 0.72);
}

.kpi-progress-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 3px;
}

.kpi-progress-bar {
  flex: 1;
  height: 6px;
  border-radius: 999px;
  background-color: rgba(var(--v-theme-on-surface), 0.12);
  overflow: hidden;
}

.kpi-progress-fill {
  height: 100%;
  border-radius: 999px;
  transition: width 0.25s ease;
}

.kpi-progress-fill.pct-good {
  background-color: #2e7d32;
}
.kpi-progress-fill.pct-warn {
  background-color: #ef6c00;
}
.kpi-progress-fill.pct-low {
  background-color: #c62828;
}

.kpi-pct-badge {
  font-size: 11px;
  font-weight: 800;
}

/* Container Tabel */
.table-container {
  flex: 1 1 0;
  min-height: 0;
  padding: 10px 12px 12px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* Pastikan seluruh thead selalu berada di atas td.sticky-col saat scroll vertikal */
.sales-target-table :deep(thead) {
  position: sticky;
  top: 0;
  z-index: 10 !important;
}

/* Gunakan separate agar border kolom sticky kiri tidak hilang saat scroll horizontal */
.sales-target-table :deep(table) {
  border-collapse: separate !important;
  border-spacing: 0 !important;
}

.sales-target-table :deep(th.th-ident) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
  top: 0 !important;
  z-index: 12 !important;
}

/* Pastikan seluruh thead selalu berada di atas td.sticky-col saat scroll vertikal */
.sales-target-table :deep(thead) {
  position: sticky;
  top: 0;
  z-index: 10 !important;
}

/* Header Tabel 2 Level (Override CSS Global Hijau/Biru) */
.sales-target-table :deep(thead th.border-header) {
  padding: 0 8px !important;
  font-size: 10.5px !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  letter-spacing: 0.2px;
  white-space: nowrap;
  vertical-align: middle !important;
  border: 1px solid rgba(255, 255, 255, 0.25) !important;
  position: sticky;
  z-index: 4;
}

.sales-target-table :deep(thead tr.header-row-1 th) {
  top: 0;
  height: 30px !important;
}

.sales-target-table :deep(thead tr.header-row-2 th) {
  top: 30px;
  height: 28px !important;
}

/* Warna Grup Header */
.sales-target-table :deep(th.th-ident) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
  z-index: 6 !important;
}

.sales-target-table :deep(th.th-grp-periode) {
  background-color: #1565c0 !important;
  color: #ffffff !important;
}
.sales-target-table :deep(th.th-sub-periode) {
  background-color: #1e88e5 !important;
  color: #ffffff !important;
}

.sales-target-table :deep(th.th-grp-lalu) {
  background-color: #2e7d32 !important;
  color: #ffffff !important;
}
.sales-target-table :deep(th.th-sub-lalu) {
  background-color: #43a047 !important;
  color: #ffffff !important;
}

.sales-target-table :deep(th.th-grp-kum) {
  background-color: #ef6c00 !important;
  color: #ffffff !important;
}
.sales-target-table :deep(th.th-sub-kum) {
  background-color: #fb8c00 !important;
  color: #ffffff !important;
}

.sales-target-table :deep(th.th-grp-thnlalu) {
  background-color: #6a1b9a !important;
  color: #ffffff !important;
}
.sales-target-table :deep(th.th-sub-thnlalu) {
  background-color: #8e24aa !important;
  color: #ffffff !important;
}

.sales-target-table :deep(th.th-grp-akhir) {
  background-color: #8e0000 !important;
  color: #ffffff !important;
}
.sales-target-table :deep(th.th-sub-akhir) {
  background-color: #c62828 !important;
  color: #ffffff !important;
}

/* Sticky Left Columns (No, Tahun, Bulan, Kode, Nama Cabang) */
.sales-target-table :deep(.sticky-col) {
  position: sticky !important;
  z-index: 2;
  background-color: rgb(var(--v-theme-surface));
}

.sales-target-table :deep(.col-no) {
  left: 0;
  width: 38px;
  min-width: 38px;
  max-width: 38px;
}

.sales-target-table :deep(.col-tahun) {
  left: 38px;
  width: 52px;
  min-width: 52px;
  max-width: 52px;
}

.sales-target-table :deep(.col-bulan) {
  left: 90px;
  width: 48px;
  min-width: 48px;
  max-width: 48px;
}

.sales-target-table :deep(.col-kode) {
  left: 138px;
  width: 64px;
  min-width: 64px;
  max-width: 64px;
}

.sales-target-table :deep(.col-nama) {
  left: 202px;
  width: 175px;
  min-width: 175px;
  max-width: 175px;
  border-right: 2px solid rgba(183, 28, 28, 0.25) !important;
}

.sales-target-table :deep(.col-band-left),
.sales-target-table :deep(.col-subtotal-left) {
  left: 0;
  border-right: 2px solid rgba(183, 28, 28, 0.25) !important;
}

/* Cell & Baris Data */
.sales-target-table :deep(.border-cell) {
  border: 1px solid rgba(var(--v-theme-on-surface), 0.1) !important;
  padding: 0 8px !important;
  height: 28px !important;
  font-size: 11px !important;
  white-space: nowrap !important;
}

.sales-target-table :deep(tr.data-row:nth-child(even) td) {
  background-color: #fafafa;
}

.sales-target-table :deep(tr.data-row:hover td) {
  background-color: #ffebee !important;
}

/* Band Judul Bulan */
.sales-target-table :deep(tr.month-band td) {
  background-color: #ffebee !important;
  color: #b71c1c !important;
  font-size: 11px !important;
  letter-spacing: 0.4px;
  height: 28px !important;
}

/* Baris Subtotal */
.sales-target-table :deep(tr.subtotal-row td) {
  background-color: #f3f4f6 !important;
  border-top: 1.5px solid rgba(183, 28, 28, 0.35) !important;
  border-bottom: 1.5px solid rgba(183, 28, 28, 0.35) !important;
  height: 30px !important;
}

/* Pastikan wrapper tabel mengisi tinggi layar dan scroll terjadi di dalamnya */
.sales-target-table :deep(.v-table__wrapper) {
  flex: 1 1 0;
  min-height: 0;
  overflow: auto !important;
}

/* Sticky Footer Subtotal di bagian bawah */
.sales-target-table :deep(tr.subtotal-row td) {
  position: sticky !important;
  bottom: 0;
  z-index: 5;
  background-color: #f3f4f6 !important;
  box-shadow: 0 -2px 4px rgba(0, 0, 0, 0.08);
  border-top: 1.5px solid rgba(183, 28, 28, 0.35) !important;
  border-bottom: 1.5px solid rgba(183, 28, 28, 0.35) !important;
  height: 30px !important;
}

/* Sudut kiri bawah (label SUBTOTAL) berada di atas kolom angka saat scroll horizontal */
.sales-target-table :deep(tr.subtotal-row td.col-subtotal-left) {
  left: 0;
  z-index: 7 !important;
}

/* Warna Status Persentase */
.pct-good {
  color: #2e7d32 !important;
}
.pct-warn {
  color: #ef6c00 !important;
}
.pct-low {
  color: #c62828 !important;
}

.tabular-num {
  font-variant-numeric: tabular-nums;
}

/* Dialog Export */
.dialog-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  background-color: #b71c1c;
  color: #ffffff;
  font-size: 12px;
  font-weight: 700;
}

.export-info-box {
  padding: 8px 10px;
  border-radius: 8px;
  background-color: rgba(183, 28, 28, 0.06);
  border-left: 3px solid #b71c1c;
  font-size: 11px;
}

.export-list {
  max-height: 260px;
  overflow-y: auto;
}

.export-list :deep(.v-label) {
  font-size: 11px !important;
}

.dialog-actions {
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  background-color: rgba(183, 28, 28, 0.03);
}
</style>
