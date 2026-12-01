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
// Satu blok = semua store pada satu bulan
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
const filters = reactive({
  tahun: currentYear,
  bulanDari: 1,
  bulanSampai: new Date().getMonth() + 1, // Bulan di JS 0-11, di SQL 1-12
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

// "Sampai" tidak boleh lebih kecil dari "Dari"
const sampaiOptions = computed(() => monthOptions.filter((m) => m.value >= filters.bulanDari));
const onBulanDariChange = (value: number) => {
  filters.bulanDari = value;
  if (filters.bulanSampai < value) filters.bulanSampai = value;
};

const periodeText = computed(() =>
  filters.bulanDari === filters.bulanSampai
    ? `${namaBulan(filters.bulanDari)} ${filters.tahun}`
    : `${namaBulan(filters.bulanDari)} – ${namaBulan(filters.bulanSampai)} ${filters.tahun}`
);

// --- Perhitungan total (per bulan) ---
const computeTotals = (list: SalesVsTargetItem[]): TotalSummary => {
  // Bulatkan angka sesuai konfigurasi global (ROUND_1, ROUND_50, dll)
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

// Kelompokkan baris per bulan (urut bulan), lengkap dengan subtotalnya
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

const blockByMonth = computed(
  () => new Map(groupByMonth(items.value).map((block) => [block.bulan, block]))
);
const emptyTotals = computeTotals([]);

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

// --- Spesifikasi kolom Excel (dipakai untuk header, baris data, merge, dan subtotal) ---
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
  ident: { top: "FFE3F2FD", sub: "FFE3F2FD" },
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

// Satu sheet, semua bulan: header di atas, lalu blok per bulan (judul bulan, baris store, subtotal)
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
    cell.font = { bold: true, color: { argb: "FF0D47A1" } };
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

  // Header 1 (grup) & 2 (sub)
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

  // Merge header: kolom identitas vertikal, grup horizontal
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

  // Blok per bulan
  for (const block of groupByMonth(rows)) {
    const judul = `${namaBulan(block.bulan).toUpperCase()} ${block.rows[0].tahun}`;

    const band = sheet.addRow([judul]);
    band.height = 20;
    sheet.mergeCells(band.number, 1, band.number, columns.length);
    const bandCell = band.getCell(1);
    bandCell.font = { bold: true, color: { argb: "FF37474F" } };
    bandCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFECEFF1" } };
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
// Asumsi export memerlukan izin view
const canExport = computed(() => authStore.can(MENU_ID, "view"));

// Penanda request terbaru: respons lama yang telat datang tidak menimpa data baru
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
const selectedCabang = ref<string[]>([]);

// Daftar store unik (items berisi satu baris per store per bulan)
const cabangList = computed(() => {
  const seen = new Map<string, string>();
  for (const item of items.value) {
    if (!seen.has(item.kode_cabang)) seen.set(item.kode_cabang, item.nama_cabang);
  }
  return [...seen.entries()]
    .map(([kode, nama]) => ({ kode, nama }))
    .sort((a, b) => a.kode.localeCompare(b.kode));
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
  selectedCabang.value = cabangList.value.map((c) => c.kode); // default: semua store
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
  // --- TAMBAHKAN PENGECEKAN AWAL ---
  if (!canView.value) {
    isLoading.value = false; // Hentikan loading
    toast.error("Anda tidak memiliki izin untuk melihat halaman ini.");
    items.value = []; // Pastikan data kosong
  }
  // Tidak perlu memanggil fetchData di sini karena watch immediate: true
  // akan melakukannya (setelah cek izin)
  // ------------------------------------
});

// Watcher ini akan memantau SEMUA perubahan di object 'filters'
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
  <PageLayout title="Laporan Sales VS Target" :menu-id="MENU_ID">
    <template #header-actions>
      <v-btn
        v-if="canExport"
        size="small"
        color="teal"
        prepend-icon="mdi-file-excel"
        :disabled="isLoading || items.length === 0"
        @click="openExportDialog"
      >
        Export
      </v-btn>
    </template>

    <div class="browse-content">
      <div class="filter-section">
        <v-select
          v-model="filters.tahun"
          :items="yearOptions"
          label="Tahun"
          density="compact"
          hide-details
          variant="outlined"
          style="max-width: 150px"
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
          class="ms-4"
          style="max-width: 180px"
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
          class="ms-4"
          style="max-width: 180px"
        />
        <v-spacer />
        <v-btn
          @click="fetchData"
          icon="mdi-refresh"
          variant="text"
          size="small"
          :loading="isLoading"
        />
      </div>

      <div class="table-container">
        <AppDataTable
          :headers="[]"
          :items="items"
          :loading="isLoading"
          class="desktop-table header-browse-blue"
          density="compact"
          fixed-header
          :items-per-page="-1"
        >
          <!-- Multi-Level Header menggunakan slot #thead -->
          <template #thead>
            <thead>
              <!-- Baris Header Level 1 (Grup) -->
              <tr>
                <th rowspan="2" class="text-center font-weight-bold border-header">No</th>
                <th rowspan="2" class="text-center font-weight-bold border-header">Tahun</th>
                <th rowspan="2" class="text-center font-weight-bold border-header">Bulan</th>
                <th rowspan="2" class="text-center font-weight-bold border-header">Kode Cabang</th>
                <th
                  rowspan="2"
                  class="text-center font-weight-bold border-header"
                  style="min-width: 200px"
                >
                  Nama Cabang
                </th>
                <th
                  colspan="4"
                  class="text-center font-weight-bold border-header bg-blue-lighten-4"
                >
                  Bulan Ini
                </th>
                <th
                  colspan="3"
                  class="text-center font-weight-bold border-header bg-green-lighten-4"
                >
                  Bulan Lalu
                </th>
                <th
                  colspan="3"
                  class="text-center font-weight-bold border-header bg-orange-lighten-4"
                >
                  Kum. s.d Bulan Ini
                </th>
                <th
                  colspan="2"
                  class="text-center font-weight-bold border-header bg-purple-lighten-4"
                >
                  Bulan Ini Tahun Lalu
                </th>
                <th colspan="3" class="text-center font-weight-bold border-header bg-red-lighten-4">
                  s.d Akhir Tahun
                </th>
              </tr>

              <!-- Baris Header Level 2 (Detail Kolom) -->
              <tr>
                <!-- Bulan Ini -->
                <th class="text-center font-weight-bold border-header bg-blue-lighten-5">Qty</th>
                <th class="text-center font-weight-bold border-header bg-blue-lighten-5">
                  Nominal
                </th>
                <th class="text-center font-weight-bold border-header bg-blue-lighten-5">Target</th>
                <th class="text-center font-weight-bold border-header bg-blue-lighten-5">%</th>

                <!-- Bulan Lalu -->
                <th class="text-center font-weight-bold border-header bg-green-lighten-5">Qty</th>
                <th class="text-center font-weight-bold border-header bg-green-lighten-5">
                  Nominal
                </th>
                <th class="text-center font-weight-bold border-header bg-green-lighten-5">%</th>

                <!-- Kumulatif -->
                <th class="text-center font-weight-bold border-header bg-orange-lighten-5">
                  Realisasi
                </th>
                <th class="text-center font-weight-bold border-header bg-orange-lighten-5">
                  Target
                </th>
                <th class="text-center font-weight-bold border-header bg-orange-lighten-5">%</th>

                <!-- Tahun Lalu -->
                <th class="text-center font-weight-bold border-header bg-purple-lighten-5">
                  Realisasi
                </th>
                <th class="text-center font-weight-bold border-header bg-purple-lighten-5">%</th>

                <!-- Akhir Tahun -->
                <th class="text-center font-weight-bold border-header bg-red-lighten-5">
                  Realisasi
                </th>
                <th class="text-center font-weight-bold border-header bg-red-lighten-5">Target</th>
                <th class="text-center font-weight-bold border-header bg-red-lighten-5">%</th>
              </tr>
            </thead>
          </template>

          <!-- Blok per bulan: judul bulan di baris pertama, subtotal di baris terakhir -->
          <template #item="{ item }">
            <tr v-if="isFirstRow(item)" class="month-band">
              <td colspan="20" class="border-cell font-weight-bold">
                {{ namaBulan(item.bulan).toUpperCase() }} {{ item.tahun }}
              </td>
            </tr>

            <tr>
              <td class="text-center border-cell">{{ rowNo(item) }}</td>
              <td class="text-center border-cell">{{ item.tahun }}</td>
              <td class="text-center border-cell">{{ item.bulan }}</td>
              <td class="border-cell">{{ item.kode_cabang }}</td>
              <td class="border-cell">{{ item.nama_cabang }}</td>

              <td class="text-end border-cell">{{ formatRupiah(item.qty_bulan_ini) }}</td>
              <td class="text-end border-cell">{{ formatRupiah(item.nominal_bulan_ini) }}</td>
              <td class="text-end border-cell">{{ formatRupiah(item.target_bulan_ini) }}</td>
              <td class="text-end border-cell">
                {{
                  item.target_bulan_ini > 0
                    ? Math.max(0, (item.nominal_bulan_ini / item.target_bulan_ini) * 100).toFixed(2)
                    : 0
                }}%
              </td>

              <td class="text-end border-cell">{{ formatRupiah(item.qty_bulan_lalu) }}</td>
              <td class="text-end border-cell">{{ formatRupiah(item.nominal_bulan_lalu) }}</td>
              <td class="text-end border-cell">
                {{
                  item.nominal_bulan_lalu > 0
                    ? ((item.nominal_bulan_ini / item.nominal_bulan_lalu) * 100).toFixed(2)
                    : 0
                }}%
              </td>

              <td class="text-end border-cell">{{ formatRupiah(item.realisasi_kumulatif) }}</td>
              <td class="text-end border-cell">{{ formatRupiah(item.target_kumulatif) }}</td>
              <td class="text-end border-cell">
                {{
                  item.target_kumulatif > 0
                    ? ((item.realisasi_kumulatif / item.target_kumulatif) * 100).toFixed(2)
                    : 0
                }}%
              </td>

              <td class="text-end border-cell">
                {{ formatRupiah(item.realisasi_bulan_ini_thn_lalu) }}
              </td>
              <td class="text-end border-cell">
                {{
                  item.realisasi_bulan_ini_thn_lalu > 0
                    ? ((item.nominal_bulan_ini / item.realisasi_bulan_ini_thn_lalu) * 100).toFixed(
                        2
                      )
                    : 0
                }}%
              </td>

              <td class="text-end border-cell">{{ formatRupiah(item.realisasi_akhir_tahun) }}</td>
              <td class="text-end border-cell">{{ formatRupiah(item.target_akhir_tahun) }}</td>
              <td class="text-end border-cell">
                {{
                  item.target_akhir_tahun > 0
                    ? Math.max(
                        0,
                        (item.realisasi_kumulatif / item.target_akhir_tahun) * 100
                      ).toFixed(2)
                    : 0
                }}%
              </td>
            </tr>

            <tr v-if="isLastRow(item)" class="bg-grey-lighten-3 font-weight-bold">
              <td colspan="5" class="text-end border-cell">
                SUBTOTAL {{ namaBulan(item.bulan).toUpperCase() }} :
              </td>

              <td class="text-end border-cell">
                {{ formatRupiah(totalsOf(item.bulan).qty_bulan_ini) }}
              </td>
              <td class="text-end border-cell">
                {{ formatRupiah(totalsOf(item.bulan).nominal_bulan_ini) }}
              </td>
              <td class="text-end border-cell">
                {{ formatRupiah(totalsOf(item.bulan).target_bulan_ini) }}
              </td>
              <td class="text-end border-cell">
                {{ totalsOf(item.bulan).persen_target_bulan_ini.toFixed(2) }}%
              </td>

              <td class="text-end border-cell">
                {{ formatRupiah(totalsOf(item.bulan).qty_bulan_lalu) }}
              </td>
              <td class="text-end border-cell">
                {{ formatRupiah(totalsOf(item.bulan).nominal_bulan_lalu) }}
              </td>
              <td class="text-end border-cell">
                {{ totalsOf(item.bulan).persen_bulan_lalu.toFixed(2) }}%
              </td>

              <td class="text-end border-cell">
                {{ formatRupiah(totalsOf(item.bulan).realisasi_kumulatif) }}
              </td>
              <td class="text-end border-cell">
                {{ formatRupiah(totalsOf(item.bulan).target_kumulatif) }}
              </td>
              <td class="text-end border-cell">
                {{ totalsOf(item.bulan).persen_target_kumulatif.toFixed(2) }}%
              </td>

              <td class="text-end border-cell">
                {{ formatRupiah(totalsOf(item.bulan).realisasi_bulan_ini_thn_lalu) }}
              </td>
              <td class="text-end border-cell">
                {{ totalsOf(item.bulan).persen_thn_lalu.toFixed(2) }}%
              </td>

              <td class="text-end border-cell">
                {{ formatRupiah(totalsOf(item.bulan).realisasi_akhir_tahun) }}
              </td>
              <td class="text-end border-cell">
                {{ formatRupiah(totalsOf(item.bulan).target_akhir_tahun) }}
              </td>
              <td class="text-end border-cell">
                {{ totalsOf(item.bulan).persen_target_akhir_tahun.toFixed(2) }}%
              </td>
            </tr>
          </template>
        </AppDataTable>
      </div>
    </div>
  </PageLayout>

  <v-dialog v-model="isExportDialogOpen" max-width="420px">
    <v-card>
      <v-toolbar color="teal" density="compact">
        <v-toolbar-title class="text-subtitle-1">Export Sales VS Target</v-toolbar-title>
      </v-toolbar>
      <v-card-text class="pa-4">
        <v-alert type="info" variant="tonal" density="compact" class="mb-3">
          Periode: <b>{{ periodeText }}</b
          ><br />
          Semua bulan dalam periode diexport dalam satu sheet. Pilih store yang ikut diexport.
        </v-alert>

        <v-checkbox
          :model-value="allCabangSelected"
          :indeterminate="someCabangSelected"
          :label="`Pilih Semua (${selectedCabang.length}/${cabangList.length})`"
          density="compact"
          hide-details
          class="font-weight-bold"
          @update:model-value="toggleAllCabang"
        />
        <v-divider class="my-1" />
        <div class="export-list">
          <v-checkbox
            v-for="cabang in cabangList"
            :key="cabang.kode"
            v-model="selectedCabang"
            :value="cabang.kode"
            :label="`${cabang.kode} - ${cabang.nama}`"
            density="compact"
            hide-details
          />
        </div>
      </v-card-text>
      <v-card-actions class="pa-4">
        <v-spacer />
        <v-btn variant="text" @click="isExportDialogOpen = false">Batal</v-btn>
        <v-btn
          color="teal"
          :loading="isExporting"
          :disabled="selectedCabang.length === 0"
          prepend-icon="mdi-file-excel"
          @click="exportToExcel"
        >
          Export ({{ selectedCabang.length }})
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.browse-content {
  padding: 16px;
}

.filter-section {
  display: flex;
  align-items: center;
  margin-bottom: 16px;
  gap: 8px;
}

.table-container {
  overflow-x: auto;
  border: 1px solid #e0e0e0;
  border-radius: 4px;
}

/* Border styling untuk header */
:deep(.border-header) {
  border: 1px solid #bdbdbd !important;
  padding: 12px 16px !important;
  font-size: 0.875rem !important;
  white-space: nowrap;
  vertical-align: middle !important;
}

/* Header level 1 (grup) - padding lebih besar */
:deep(thead tr:first-child th) {
  padding: 14px 20px !important;
  font-size: 0.9rem !important;
}

/* Header level 2 (detail) - padding normal */
:deep(thead tr:nth-child(2) th) {
  padding: 10px 12px !important;
}

/* Border styling untuk cells */
:deep(.border-cell) {
  border: 1px solid #e0e0e0 !important;
  padding: 6px 12px !important;
}

/* Judul bulan di atas tiap blok */
:deep(.month-band td) {
  background-color: #e3f2fd;
  color: #0d47a1;
  letter-spacing: 0.5px;
}

/* Sticky header - agar header tetap terlihat saat scroll */
:deep(.v-data-table) {
  max-height: calc(100vh - 250px);
}

:deep(thead th) {
  position: sticky;
  z-index: 3;
  background: white;
}

/* Level 1 header (grup) */
:deep(thead tr:first-child th) {
  top: 0;
  min-height: 50px;
}

/* Level 2 header (detail kolom) */
:deep(thead tr:nth-child(2) th) {
  top: 50px;
  /* Sesuaikan dengan tinggi header level 1 yang lebih besar */
}

/* Hover effect untuk rows */
:deep(tbody tr:hover) {
  background-color: #f5f5f5;
}

/* Daftar store di dialog export */
.export-list {
  max-height: 320px;
  overflow-y: auto;
}
.export-list :deep(.v-label) {
  font-size: 11px;
}
</style>
