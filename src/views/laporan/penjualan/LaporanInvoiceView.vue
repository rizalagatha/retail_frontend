<script setup lang="ts">
import { ref, reactive, onMounted, watch, computed } from "vue";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import api from "@/services/api";
import { format } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import type ExcelJS from "exceljs";
import axios, { type AxiosError } from "axios";
import AppDataTable from "@/components/AppDataTable.vue";
import { formatRupiah } from "@/utils/formatRupiah";

// --- INTERFACES ---
interface DataTableHeader {
  title: string;
  key: string;
  width?: number;
  fixed?: boolean;
  align?: "start" | "center" | "end";
  minWidth?: string | number;
  maxWidth?: string | number;
  sortable?: boolean;
  class?: string;
}

interface MasterDataItem {
  Kode: string;
  Nama?: string;
  Level?: string;
  level_nama?: string;
  Alamat?: string;
  Kota?: string;
  Nominal?: number;
  Hpp?: number;
  Laba?: number;
  Donasi?: number;
  PundiAmal?: number;
  Qty?: number;
  Tanggal?: string;
  [key: string]: unknown;
}

interface DetailItem {
  kdcus: string;
  nama: string;
  alamat?: string;
  kota?: string;
  Qty?: number;
  Nominal?: number;
  Hpp?: number;
  Laba?: number;
  Donasi?: number;
  PundiAmal?: number;
}

interface CabangOption {
  kode: string;
  nama: string;
}

const CURRENCY_KEYS = new Set(["Nominal", "Hpp", "Laba", "Donasi", "PundiAmal"]);
const NUMERIC_KEYS = new Set(["Qty", "Nominal", "Hpp", "Laba", "Donasi", "PundiAmal"]);

// --- INITIALIZATION ---
const toast = useToast();
const authStore = useAuthStore();
const CABKAOS = authStore.user?.cabang || "KDC";
const isKDC = CABKAOS === "KDC";
const MENU_ID = "505";

// --- STATE ---
const masterData = ref<MasterDataItem[]>([]);
const details = ref<Record<string, DetailItem[]>>({});
const isLoading = ref(false);
const isExporting = ref(false);
const loadingDetails = ref(new Set<string>());
const cabangList = ref<CabangOption[]>([]);
const expanded = ref<string[]>([]);
const reportType = ref<"tanggal" | "customer" | "level">("tanggal");
const quickSearch = ref("");

const filters = reactive({
  startDate: format(new Date(), "yyyy-MM-dd"),
  endDate: format(new Date(), "yyyy-MM-dd"),
  gudangKode: isKDC ? "ALL" : CABKAOS,
  gudangNama: isKDC ? "Semua Cabang" : "",
});

const hasViewPermission = computed(() => authStore.can(MENU_ID, "view"));

// Lebar kolom dinamis agar fitur resize tetap bekerja mulus
const columnWidths = reactive<Record<string, number>>({
  "data-table-expand": 44,
  Kode: 96,
  Tanggal: 115,
  Nama: 240,
  Level: 190,
  level_nama: 145,
  Alamat: 290,
  Kota: 140,
  Qty: 95,
  Nominal: 145,
  Hpp: 145,
  Laba: 145,
  Donasi: 120,
  PundiAmal: 120,
});

const numCol = (title: string, key: string): DataTableHeader => ({
  title,
  key,
  width: columnWidths[key] || 130,
  align: "end",
  sortable: true,
});

const activeHeaders = computed<DataTableHeader[]>(() => {
  const financeCols: DataTableHeader[] = [
    numCol("Nominal", "Nominal"),
    ...(isKDC ? [numCol("HPP", "Hpp"), numCol("Laba", "Laba")] : []),
    numCol("Donasi", "Donasi"),
    numCol("Pundi Amal", "PundiAmal"),
  ];

  if (reportType.value === "tanggal") {
    return [
      {
        title: filters.gudangKode === "ALL" ? "Cabang" : "Kode",
        key: "Kode",
        fixed: true,
        align: "center",
        width: columnWidths.Kode,
      },
      {
        title: "Tanggal",
        key: "Tanggal",
        fixed: true,
        align: "center",
        width: columnWidths.Tanggal,
      },
      ...financeCols,
    ];
  }

  if (reportType.value === "customer") {
    return [
      { title: "Kode", key: "Kode", fixed: true, align: "center", width: columnWidths.Kode },
      {
        title: "Nama Pelanggan",
        key: "Nama",
        fixed: true,
        align: "start",
        width: columnWidths.Nama,
      },
      { title: "Level", key: "level_nama", align: "start", width: columnWidths.level_nama },
      {
        title: "Alamat",
        key: "Alamat",
        sortable: false,
        align: "start",
        width: columnWidths.Alamat,
      },
      { title: "Kota", key: "Kota", align: "start", width: columnWidths.Kota },
      ...financeCols,
    ];
  }

  return [
    {
      title: "",
      key: "data-table-expand",
      width: columnWidths["data-table-expand"],
      fixed: true,
      sortable: false,
    },
    { title: "Kode", key: "Kode", fixed: true, align: "center", width: columnWidths.Kode },
    { title: "Level", key: "Level", fixed: true, align: "start", width: columnWidths.Level },
    numCol("Qty", "Qty"),
    ...financeCols,
  ];
});

// Sticky left offsets berdasarkan reportType aktif
const stickyKeysByType = computed<string[]>(() => {
  if (reportType.value === "tanggal") return ["Kode", "Tanggal"];
  if (reportType.value === "customer") return ["Kode", "Nama"];
  return ["data-table-expand", "Kode", "Level"];
});

const stickyLeftOffsets = computed(() => {
  let offset = 0;
  const map: Record<string, number> = {};
  for (const k of stickyKeysByType.value) {
    map[k] = offset;
    offset += columnWidths[k] || 100;
  }
  return map;
});

const lastStickyKey = computed(
  () => stickyKeysByType.value[stickyKeysByType.value.length - 1] || ""
);

const isStickyCol = (key: string) => key in stickyLeftOffsets.value;

// Detail table headers untuk mode Per Level
const detailHeadersLevel = computed(() => [
  { title: "Kode", key: "kdcus", align: "center" as const, width: "95px" },
  { title: "Nama Pelanggan", key: "nama", align: "start" as const, width: "230px" },
  { title: "Alamat", key: "alamat", sortable: false, align: "start" as const, width: "270px" },
  { title: "Kota", key: "kota", align: "start" as const, width: "135px" },
  { title: "Qty", key: "Qty", align: "end" as const, width: "80px" },
  { title: "Nominal", key: "Nominal", align: "end" as const, width: "140px" },
  ...(isKDC
    ? [
        { title: "HPP", key: "Hpp", align: "end" as const, width: "130px" },
        { title: "Laba", key: "Laba", align: "end" as const, width: "130px" },
      ]
    : []),
]);

// Filter lokal cepat di sisi client
const filteredMasterData = computed(() => {
  const q = quickSearch.value.trim().toLowerCase();
  if (!q) return masterData.value;

  return masterData.value.filter((row) => {
    const tglFormatted = row.Tanggal ? format(new Date(String(row.Tanggal)), "dd/MM/yyyy") : "";
    return [row.Kode, row.Nama, row.Level, row.level_nama, row.Kota, row.Alamat, tglFormatted].some(
      (val) =>
        String(val ?? "")
          .toLowerCase()
          .includes(q)
    );
  });
});

// --- RESIZE LOGIC ---
const resizingColumnKey = ref<string | null>(null);
const startX = ref(0);
const startWidth = ref(0);

const onResizeStart = (e: MouseEvent, column: DataTableHeader) => {
  e.preventDefault();
  e.stopPropagation();
  resizingColumnKey.value = column.key;
  startX.value = e.pageX;
  startWidth.value =
    columnWidths[column.key] || (typeof column.width === "number" ? column.width : 100);
  document.addEventListener("mousemove", onResizeMove);
  document.addEventListener("mouseup", onResizeEnd);
  document.body.style.cursor = "col-resize";
};

const onResizeMove = (e: MouseEvent) => {
  if (!resizingColumnKey.value) return;
  const diff = e.pageX - startX.value;
  columnWidths[resizingColumnKey.value] = Math.max(44, startWidth.value + diff);
};

const onResizeEnd = () => {
  resizingColumnKey.value = null;
  document.removeEventListener("mousemove", onResizeMove);
  document.removeEventListener("mouseup", onResizeEnd);
  document.body.style.cursor = "";
};

// --- COMPUTED SUMMARY & KPI ---
const totalSummary = computed(() => {
  const totals: Record<string, number> = {
    Nominal: 0,
    Hpp: 0,
    Laba: 0,
    Donasi: 0,
    PundiAmal: 0,
    Qty: 0,
  };

  for (const item of filteredMasterData.value) {
    for (const key of Object.keys(totals)) {
      totals[key] += Number(item[key]) || 0;
    }
  }
  return totals;
});

const kpiSummary = computed(() => {
  const rows = filteredMasterData.value;
  const nominal = totalSummary.value.Nominal || 0;
  const hpp = totalSummary.value.Hpp || 0;
  const laba = totalSummary.value.Laba || 0;
  const marginPct = nominal > 0 ? (laba / nominal) * 100 : 0;
  const avgPerRow = rows.length > 0 ? nominal / rows.length : 0;
  const socialTotal = (totalSummary.value.Donasi || 0) + (totalSummary.value.PundiAmal || 0);

  let topRow: MasterDataItem | null = null;
  for (const r of rows) {
    if (!topRow || Number(r.Nominal || 0) > Number(topRow.Nominal || 0)) {
      topRow = r;
    }
  }

  let topLabel = "-";
  let topSub = "Belum ada transaksi";
  if (topRow) {
    if (reportType.value === "tanggal") {
      topLabel = topRow.Tanggal
        ? format(new Date(String(topRow.Tanggal)), "dd/MM/yyyy")
        : topRow.Kode;
      topSub = `Cabang ${topRow.Kode} · Rp ${formatRupiah(Number(topRow.Nominal || 0))}`;
    } else if (reportType.value === "customer") {
      topLabel = topRow.Nama || topRow.Kode;
      topSub = `${topRow.Kode} · Rp ${formatRupiah(Number(topRow.Nominal || 0))}`;
    } else {
      topLabel = topRow.Level || topRow.Kode;
      topSub = `${Number(topRow.Qty || 0).toLocaleString("id-ID")} pcs · Rp ${formatRupiah(
        Number(topRow.Nominal || 0)
      )}`;
    }
  }

  return {
    rowCount: rows.length,
    nominal,
    hpp,
    laba,
    marginPct,
    avgPerRow,
    donasi: totalSummary.value.Donasi || 0,
    pundiAmal: totalSummary.value.PundiAmal || 0,
    socialTotal,
    qty: totalSummary.value.Qty || 0,
    topLabel,
    topSub,
  };
});

const reportTypeLabel = computed(() => {
  if (reportType.value === "tanggal") return "hari transaksi";
  if (reportType.value === "customer") return "pelanggan";
  return "level pelanggan";
});

const getDetailTotals = (levelKode: string) => {
  const list = details.value[levelKode] || [];
  return list.reduce(
    (acc, d) => {
      acc.Qty += Number(d.Qty || 0);
      acc.Nominal += Number(d.Nominal || 0);
      acc.Hpp += Number(d.Hpp || 0);
      acc.Laba += Number(d.Laba || 0);
      return acc;
    },
    { Qty: 0, Nominal: 0, Hpp: 0, Laba: 0 }
  );
};

// --- API METHODS ---
const fetchCabangOptions = async () => {
  try {
    const response = await api.get<CabangOption[]>("/laporan-invoice/cabang/options");
    cabangList.value = response.data;

    if (!isKDC) {
      const userCabang = cabangList.value.find((c) => c.kode === CABKAOS);
      if (userCabang) filters.gudangNama = userCabang.nama;
    }
  } catch (error: unknown) {
    let msg = "Gagal memuat data cabang.";
    if (axios.isAxiosError(error)) msg = error.response?.data?.message || msg;
    toast.error(msg);
  }
};

let fetchSeq = 0;
const fetchMasterData = async () => {
  const seq = ++fetchSeq;
  isLoading.value = true;
  masterData.value = [];
  details.value = {};
  expanded.value = [];
  try {
    const response = await api.get("/laporan-invoice/master", {
      params: { ...filters, reportType: reportType.value },
    });
    if (seq !== fetchSeq) return;
    masterData.value = response.data;
  } catch (error) {
    if (seq !== fetchSeq) return;
    const err = error as AxiosError<{ message?: string }>;
    toast.error(err.response?.data?.message || `Gagal memuat data Laporan ${reportType.value}.`);
  } finally {
    if (seq === fetchSeq) isLoading.value = false;
  }
};

const loadDetails = async (expandedIds: string[]) => {
  if (reportType.value !== "level") return;

  const kodeToLoad = expandedIds.find(
    (kode) => !details.value[kode] && !loadingDetails.value.has(kode)
  );
  if (!kodeToLoad) return;

  const levelKode = kodeToLoad;
  loadingDetails.value.add(levelKode);

  try {
    const response = await api.get<DetailItem[]>("/laporan-invoice/detail-customer-by-level", {
      params: {
        ...filters,
        levelKode,
      },
    });
    details.value = { ...details.value, [levelKode]: response.data };
  } catch (error) {
    const err = error as AxiosError<{ message?: string }>;
    toast.error(err.response?.data?.message || `Gagal memuat detail untuk Level ${levelKode}`);
    expanded.value = expanded.value.filter((k) => k !== levelKode);
  } finally {
    loadingDetails.value.delete(levelKode);
  }
};

const onGudangSelected = (selectedKode: string | null) => {
  if (selectedKode) {
    const selectedCabang = cabangList.value.find((c) => c.kode === selectedKode);
    if (selectedCabang) filters.gudangNama = selectedCabang.nama;
  }
};

const clearGudangFilter = () => {
  if (isKDC) {
    filters.gudangKode = "ALL";
    filters.gudangNama = "Semua Cabang";
  }
};

const exportToExcel = async () => {
  const rowsToExport = filteredMasterData.value;
  if (rowsToExport.length === 0) return toast.warning("Tidak ada data untuk diekspor.");

  isExporting.value = true;
  toast.info("Menyiapkan file export...");

  try {
    const ExcelJS = (await import("exceljs")).default;
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(`Laporan ${reportType.value}`);

    type ColDef = {
      header: string;
      key: string;
      width: number;
      align: ExcelJS.Alignment["horizontal"];
      format?: "rupiah" | "tanggal" | "number";
    };

    let colDefs: ColDef[] = [];

    if (reportType.value === "tanggal") {
      colDefs = [
        { header: "Cabang/Kode", key: "Kode", width: 14, align: "center" },
        { header: "Tanggal", key: "Tanggal", width: 14, align: "center", format: "tanggal" },
        { header: "Nominal", key: "Nominal", width: 20, align: "right", format: "rupiah" },
        ...(isKDC
          ? [
              {
                header: "HPP",
                key: "Hpp",
                width: 20,
                align: "right" as const,
                format: "rupiah" as const,
              },
              {
                header: "Laba",
                key: "Laba",
                width: 20,
                align: "right" as const,
                format: "rupiah" as const,
              },
            ]
          : []),
        { header: "Donasi", key: "Donasi", width: 16, align: "right", format: "rupiah" },
        { header: "Pundi Amal", key: "PundiAmal", width: 16, align: "right", format: "rupiah" },
      ];
    } else if (reportType.value === "customer") {
      colDefs = [
        { header: "Kode", key: "Kode", width: 12, align: "center" },
        { header: "Nama", key: "Nama", width: 35, align: "left" },
        { header: "Level", key: "level_nama", width: 18, align: "left" },
        { header: "Alamat", key: "Alamat", width: 40, align: "left" },
        { header: "Kota", key: "Kota", width: 18, align: "left" },
        { header: "Nominal", key: "Nominal", width: 20, align: "right", format: "rupiah" },
        ...(isKDC
          ? [
              {
                header: "HPP",
                key: "Hpp",
                width: 20,
                align: "right" as const,
                format: "rupiah" as const,
              },
              {
                header: "Laba",
                key: "Laba",
                width: 20,
                align: "right" as const,
                format: "rupiah" as const,
              },
            ]
          : []),
        { header: "Donasi", key: "Donasi", width: 16, align: "right", format: "rupiah" },
        { header: "Pundi Amal", key: "PundiAmal", width: 16, align: "right", format: "rupiah" },
      ];
    } else {
      colDefs = [
        { header: "Kode", key: "Kode", width: 10, align: "center" },
        { header: "Level", key: "Level", width: 25, align: "left" },
        { header: "Qty", key: "Qty", width: 12, align: "right", format: "number" },
        { header: "Nominal", key: "Nominal", width: 20, align: "right", format: "rupiah" },
        ...(isKDC
          ? [
              {
                header: "HPP",
                key: "Hpp",
                width: 20,
                align: "right" as const,
                format: "rupiah" as const,
              },
              {
                header: "Laba",
                key: "Laba",
                width: 20,
                align: "right" as const,
                format: "rupiah" as const,
              },
            ]
          : []),
        { header: "Donasi", key: "Donasi", width: 16, align: "right", format: "rupiah" },
        { header: "Pundi Amal", key: "PundiAmal", width: 16, align: "right", format: "rupiah" },
      ];
    }

    sheet.columns = colDefs.map((c) => ({ width: c.width }));

    const headerRow = sheet.addRow(colDefs.map((c) => c.header));
    headerRow.height = 22;
    headerRow.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { bold: true, color: { argb: "FFB71C1C" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFEBEE" } };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.border = {
        top: { style: "thin" },
        left: { style: "thin" },
        bottom: { style: "thin" },
        right: { style: "thin" },
      };
    });

    rowsToExport.forEach((item) => {
      const rowValues = colDefs.map((c) => {
        const raw = item[c.key];
        if (c.format === "tanggal") {
          return raw ? format(new Date(String(raw)), "dd/MM/yyyy") : "";
        }
        if (c.format === "rupiah" || c.format === "number") {
          return Number(raw || 0);
        }
        return raw ?? "";
      });

      const dataRow = sheet.addRow(rowValues);
      dataRow.eachCell({ includeEmpty: true }, (cell, colNum) => {
        const colDef = colDefs[colNum - 1];
        cell.border = {
          top: { style: "thin" },
          left: { style: "thin" },
          bottom: { style: "thin" },
          right: { style: "thin" },
        };
        cell.alignment = { horizontal: colDef?.align ?? "left", vertical: "middle" };
        if (colDef?.format === "rupiah" || colDef?.format === "number") {
          cell.numFmt = "#,##0";
        }
      });
    });

    const totalKeys = ["Qty", "Nominal", "Hpp", "Laba", "Donasi", "PundiAmal"];
    const labelColIndex =
      reportType.value === "tanggal" ? 1 : reportType.value === "customer" ? 4 : 1;

    const totalRowValues = colDefs.map((c, i) => {
      if (i === labelColIndex) return "TOTAL :";
      if (totalKeys.includes(c.key)) {
        return rowsToExport.reduce((s, r) => s + (Number(r[c.key]) || 0), 0);
      }
      return "";
    });

    const totalRow = sheet.addRow(totalRowValues);
    totalRow.height = 22;
    totalRow.eachCell({ includeEmpty: true }, (cell, colNum) => {
      const colDef = colDefs[colNum - 1];
      cell.font = { bold: true };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF5F5F5" } };
      cell.border = {
        top: { style: "medium" },
        left: { style: "thin" },
        bottom: { style: "medium" },
        right: { style: "thin" },
      };
      cell.alignment = { horizontal: colDef?.align ?? "left", vertical: "middle" };
      if (colDef?.format === "rupiah" || colDef?.format === "number") {
        cell.numFmt = "#,##0";
      }
    });

    sheet.views = [{ state: "frozen", xSplit: 0, ySplit: 1 }];

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `LaporanInvoice_${reportType.value}_${filters.gudangKode}_${filters.startDate}_${filters.endDate}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Data berhasil diekspor.");
  } catch (error) {
    console.error(error);
    toast.error("Gagal mengekspor data.");
  } finally {
    isExporting.value = false;
  }
};

onMounted(() => {
  if (hasViewPermission.value) {
    fetchCabangOptions();
    fetchMasterData();
  }
});

watch([filters, reportType], fetchMasterData, { deep: true });
</script>

<template>
  <PageLayout
    title="Laporan Invoice Penjualan"
    icon="mdi-receipt-text-outline"
    :menu-id="MENU_ID"
    desktop-mode
  >
    <template #header-actions>
      <v-btn
        size="small"
        prepend-icon="mdi-file-excel"
        class="btn-primary-red"
        :loading="isExporting"
        :disabled="isLoading || !hasViewPermission"
        @click="exportToExcel"
      >
        Export Excel
      </v-btn>
    </template>

    <div v-if="!hasViewPermission" class="state-container">
      <v-icon size="56" color="red-darken-3" class="mb-3">mdi-lock-outline</v-icon>
      <h3 class="text-subtitle-1 font-weight-bold">Akses Ditolak</h3>
      <p class="text-caption text-medium-emphasis">
        Anda tidak memiliki izin untuk melihat Laporan Invoice Penjualan.
      </p>
    </div>

    <div v-else class="browse-content">
      <!-- Filter Bar Rapat -->
      <div class="filter-section">
        <v-btn-toggle
          v-model="reportType"
          density="compact"
          variant="outlined"
          mandatory
          class="mode-toggle"
        >
          <v-btn value="tanggal" size="small">Per Tanggal</v-btn>
          <v-btn value="customer" size="small">Per Pelanggan</v-btn>
          <v-btn value="level" size="small">Per Level</v-btn>
        </v-btn-toggle>

        <div class="filter-divider" />

        <span class="filter-label">Periode:</span>
        <v-text-field
          v-model="filters.startDate"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field field-date"
        />
        <span class="filter-sep">s/d</span>
        <v-text-field
          v-model="filters.endDate"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field field-date"
        />

        <v-select
          v-model="filters.gudangKode"
          :items="cabangList"
          item-title="nama"
          item-value="kode"
          label="Cabang"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field field-cabang"
          :readonly="!isKDC"
          :clearable="isKDC"
          @click:clear="clearGudangFilter"
          @update:model-value="onGudangSelected"
        />

        <v-text-field
          v-model="quickSearch"
          placeholder="Filter cepat baris..."
          prepend-inner-icon="mdi-magnify"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field field-search"
          clearable
        />

        <v-spacer />

        <v-btn
          icon="mdi-refresh"
          variant="text"
          size="small"
          color="red-darken-4"
          :loading="isLoading"
          title="Muat ulang data"
          @click="fetchMasterData"
        />
      </div>

      <!-- KPI Summary Strip -->
      <div class="kpi-strip">
        <div class="kpi-card">
          <div class="kpi-label">Total Nominal Penjualan</div>
          <div class="kpi-value tabular-num text-red-darken-4">
            Rp {{ formatRupiah(kpiSummary.nominal) }}
          </div>
          <div class="kpi-sub tabular-num">
            Dari <strong>{{ kpiSummary.rowCount }}</strong> {{ reportTypeLabel }}
            <template v-if="reportType === 'level'">
              · <strong>{{ kpiSummary.qty.toLocaleString("id-ID") }}</strong> pcs
            </template>
          </div>
        </div>

        <div v-if="isKDC" class="kpi-card">
          <div class="kpi-label">Total Laba Kotor (vs HPP)</div>
          <div
            class="kpi-value tabular-num"
            :class="kpiSummary.laba < 0 ? 'text-red-darken-4' : 'text-green-darken-3'"
          >
            Rp {{ formatRupiah(kpiSummary.laba) }}
          </div>
          <div class="kpi-sub tabular-num">
            HPP: <strong>Rp {{ formatRupiah(kpiSummary.hpp) }}</strong> · Margin
            <strong>{{ kpiSummary.marginPct.toFixed(1) }}%</strong>
          </div>
        </div>

        <div v-else class="kpi-card">
          <div class="kpi-label">Rata-rata Nominal</div>
          <div class="kpi-value tabular-num">Rp {{ formatRupiah(kpiSummary.avgPerRow) }}</div>
          <div class="kpi-sub tabular-num">Per {{ reportTypeLabel }} pada periode terpilih</div>
        </div>

        <div class="kpi-card">
          <div class="kpi-label">Donasi & Pundi Amal</div>
          <div class="kpi-value tabular-num">Rp {{ formatRupiah(kpiSummary.socialTotal) }}</div>
          <div class="kpi-sub tabular-num">
            Donasi: <strong>Rp {{ formatRupiah(kpiSummary.donasi) }}</strong> · Pundi:
            <strong>Rp {{ formatRupiah(kpiSummary.pundiAmal) }}</strong>
          </div>
        </div>

        <div class="kpi-card">
          <div class="kpi-label">Kontribusi Tertinggi</div>
          <div class="kpi-value text-truncate" :title="kpiSummary.topLabel">
            {{ kpiSummary.topLabel }}
          </div>
          <div class="kpi-sub tabular-num text-truncate">{{ kpiSummary.topSub }}</div>
        </div>
      </div>

      <!-- Tabel Utama -->
      <div class="table-container">
        <AppDataTable
          :headers="activeHeaders"
          :items="filteredMasterData"
          :loading="isLoading"
          class="desktop-table kaosan-table invoice-table"
          :class="`mode-${reportType}`"
          density="compact"
          fixed-header
          :show-expand="reportType === 'level'"
          item-value="Kode"
          v-model:expanded="expanded"
          @update:expanded="loadDetails"
          :items-per-page="-1"
        >
          <!-- Custom Resizable Header -->
          <template #headers="{ columns, isSorted, getSortIcon, toggleSort }">
            <tr>
              <th
                v-for="header in columns"
                :key="String(header.key)"
                :style="{
                  width: (columnWidths[String(header.key)] || header.width || 100) + 'px',
                  minWidth: (columnWidths[String(header.key)] || header.width || 100) + 'px',
                  maxWidth: (columnWidths[String(header.key)] || header.width || 100) + 'px',
                  left: isStickyCol(String(header.key))
                    ? stickyLeftOffsets[String(header.key)] + 'px'
                    : undefined,
                }"
                class="resizable-header"
                :class="{
                  'text-center': header.align === 'center',
                  'text-end': header.align === 'end',
                  'sticky-head-col': isStickyCol(String(header.key)),
                  'sticky-boundary': String(header.key) === lastStickyKey,
                }"
                @click="toggleSort(header)"
              >
                <div class="header-content">
                  <span class="header-title-text">{{ header.title }}</span>
                  <v-icon v-if="isSorted(header)" size="12" color="white" class="ms-1">
                    {{ getSortIcon(header) }}
                  </v-icon>
                </div>
                <div
                  v-if="header.key !== 'data-table-expand'"
                  class="resizer"
                  @mousedown.stop="
                    onResizeStart($event, {
                      key: String(header.key),
                      title: String(header.title),
                      width: columnWidths[String(header.key)] || Number(header.width) || 100,
                    })
                  "
                  @click.stop
                />
              </th>
            </tr>
          </template>

          <!-- Expand Icon (Mode Per Level) -->
          <template #[`item.data-table-expand`]="{ internalItem, toggleExpand, isExpanded }">
            <div class="d-flex justify-center">
              <v-btn
                v-if="reportType === 'level'"
                icon="mdi-chevron-down"
                :class="{ 'rotate-180': isExpanded(internalItem) }"
                size="x-small"
                variant="text"
                color="red-darken-4"
                @click.stop="toggleExpand(internalItem)"
              />
            </div>
          </template>

          <!-- Body Cells (Tanpa nested <td>) -->
          <template
            v-for="header in activeHeaders.filter((h) => h.key !== 'data-table-expand')"
            #[`item.${header.key}`]="{ item }"
            :key="header.key"
          >
            <div
              class="cell-inner tabular-num"
              :class="{
                'text-center': header.align === 'center',
                'text-end': header.align === 'end',
                'font-weight-bold text-red-darken-4':
                  header.key === 'Kode' || header.key === 'Nominal',
                'font-weight-bold text-green-darken-3':
                  header.key === 'Laba' && Number(item.Laba || 0) > 0,
                'font-weight-bold text-red-darken-3':
                  header.key === 'Laba' && Number(item.Laba || 0) < 0,
              }"
            >
              <template v-if="CURRENCY_KEYS.has(header.key)">
                {{ formatRupiah(Number(item[header.key] || 0)) }}
              </template>
              <template v-else-if="header.key === 'Qty'">
                {{ Number(item.Qty || 0).toLocaleString("id-ID") }}
              </template>
              <template v-else-if="header.key === 'Tanggal'">
                {{ item.Tanggal ? format(new Date(String(item.Tanggal)), "dd/MM/yyyy") : "" }}
              </template>
              <template v-else>
                {{ item[header.key] }}
              </template>
            </div>
          </template>

          <!-- Expanded Row Detail Pelanggan per Level -->
          <template #expanded-row="{ columns, item }">
            <tr v-if="reportType === 'level'">
              <td :colspan="columns.length" class="pa-0">
                <div class="detail-container">
                  <div class="detail-table-wrapper">
                    <div class="detail-header-bar">
                      <v-icon size="14" color="red-darken-4" class="me-1">
                        mdi-account-group-outline
                      </v-icon>
                      <span>
                        Rincian Pelanggan Level <strong>{{ item.Level }}</strong> ({{ item.Kode }})
                      </span>
                    </div>

                    <div
                      v-if="loadingDetails.has(item.Kode)"
                      class="d-flex align-center justify-center pa-4 ga-2 text-caption"
                    >
                      <v-progress-circular indeterminate size="16" width="2" color="red-darken-4" />
                      <span>Memuat rincian pelanggan...</span>
                    </div>

                    <v-data-table
                      v-else-if="details[item.Kode] && details[item.Kode].length > 0"
                      :headers="detailHeadersLevel"
                      :items="details[item.Kode]"
                      density="compact"
                      class="detail-table"
                      :items-per-page="-1"
                      hide-default-footer
                    >
                      <template #[`item.kdcus`]="{ item: dItem }">
                        <div class="text-center font-weight-bold text-red-darken-4">
                          {{ dItem.kdcus }}
                        </div>
                      </template>
                      <template #[`item.Qty`]="{ item: dItem }">
                        <div class="text-end tabular-num">
                          {{ Number(dItem.Qty || 0).toLocaleString("id-ID") }}
                        </div>
                      </template>
                      <template #[`item.Nominal`]="{ item: dItem }">
                        <div class="text-end tabular-num font-weight-bold">
                          {{ formatRupiah(dItem.Nominal || 0) }}
                        </div>
                      </template>
                      <template #[`item.Hpp`]="{ item: dItem }">
                        <div class="text-end tabular-num">
                          {{ formatRupiah(dItem.Hpp || 0) }}
                        </div>
                      </template>
                      <template #[`item.Laba`]="{ item: dItem }">
                        <div
                          class="text-end tabular-num font-weight-bold"
                          :class="
                            (dItem.Laba || 0) >= 0 ? 'text-green-darken-3' : 'text-red-darken-3'
                          "
                        >
                          {{ formatRupiah(dItem.Laba || 0) }}
                        </div>
                      </template>

                      <template #[`body.append`]>
                        <tr class="detail-subtotal-row font-weight-bold">
                          <td colspan="4" class="text-end">
                            Subtotal ({{ details[item.Kode].length }} Pelanggan) :
                          </td>
                          <td class="text-end tabular-num">
                            {{ getDetailTotals(item.Kode).Qty.toLocaleString("id-ID") }}
                          </td>
                          <td class="text-end tabular-num text-red-darken-4">
                            {{ formatRupiah(getDetailTotals(item.Kode).Nominal) }}
                          </td>
                          <td v-if="isKDC" class="text-end tabular-num">
                            {{ formatRupiah(getDetailTotals(item.Kode).Hpp) }}
                          </td>
                          <td v-if="isKDC" class="text-end tabular-num text-green-darken-3">
                            {{ formatRupiah(getDetailTotals(item.Kode).Laba) }}
                          </td>
                        </tr>
                      </template>
                      <template #bottom></template>
                    </v-data-table>

                    <div v-else class="text-center pa-4 text-caption text-medium-emphasis">
                      Tidak ada data rincian pelanggan.
                    </div>
                  </div>
                </div>
              </td>
            </tr>
          </template>

          <!-- Sticky Footer Grand Total -->
          <template v-if="filteredMasterData.length > 0" #[`body.append`]>
            <tr class="subtotal-row font-weight-bold">
              <td
                v-for="header in activeHeaders"
                :key="header.key"
                :style="{
                  left: isStickyCol(header.key) ? stickyLeftOffsets[header.key] + 'px' : undefined,
                }"
                :class="{
                  'text-end':
                    NUMERIC_KEYS.has(header.key) ||
                    header.key === lastStickyKey ||
                    (reportType === 'customer' && header.key === 'Kota'),
                  'sticky-total-col': isStickyCol(header.key),
                  'sticky-boundary': header.key === lastStickyKey,
                }"
              >
                <template
                  v-if="
                    (reportType === 'tanggal' && header.key === 'Tanggal') ||
                    (reportType === 'customer' && header.key === 'Kota') ||
                    (reportType === 'level' && header.key === 'Level')
                  "
                >
                  GRAND TOTAL ({{ filteredMasterData.length }}) :
                </template>

                <template v-else-if="CURRENCY_KEYS.has(header.key)">
                  <span :class="{ 'text-red-darken-4': header.key === 'Nominal' }">
                    {{ formatRupiah(totalSummary[header.key] || 0) }}
                  </span>
                </template>

                <template v-else-if="header.key === 'Qty'">
                  {{ (totalSummary.Qty || 0).toLocaleString("id-ID") }}
                </template>

                <template v-else>&nbsp;</template>
              </td>
            </tr>
          </template>
        </AppDataTable>
      </div>
    </div>
  </PageLayout>
</template>

<style scoped>
/* ==========================================================================
   TEMA MERAH KAOSAN (#B71C1C) & LAYOUT FULL HEIGHT
   ========================================================================== */

.browse-content {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;

  display: flex;
  flex-direction: column;
  height: calc(100vh - 64px - 32px);
  overflow: hidden;
  padding: 0;
  gap: 0;
}

/* Tombol Header */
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

/* Filter Bar Rapat */
.filter-section {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 6px !important;
  padding: 6px 12px !important;
  min-height: 40px !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
  border-bottom: 1px solid rgba(183, 28, 28, 0.15) !important;
  overflow-x: auto;
}

.filter-divider {
  width: 1px;
  height: 20px;
  background-color: rgba(183, 28, 28, 0.2);
  margin: 0 4px;
  flex-shrink: 0;
}

.filter-label,
.filter-sep {
  font-size: 11px;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), 0.72);
  white-space: nowrap;
}

.mode-toggle {
  height: 28px !important;
  border-radius: 8px !important;
  border-color: rgba(183, 28, 28, 0.3) !important;
  flex: 0 0 auto !important;
}

.mode-toggle :deep(.v-btn) {
  height: 28px !important;
  width: auto !important;
  min-width: 82px !important;
  padding: 0 10px !important;
  font-size: 11px !important;
  font-weight: 700 !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  color: #b71c1c !important;
}

.mode-toggle :deep(.v-btn--active) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
}

.filter-section :deep(.field-date) {
  width: 132px !important;
  min-width: 132px !important;
  flex: 0 0 132px !important;
}

.filter-section :deep(.field-cabang) {
  width: 185px !important;
  min-width: 185px !important;
  flex: 0 0 185px !important;
}

.filter-section :deep(.field-search) {
  width: 200px !important;
  min-width: 170px !important;
  flex: 0 1 200px !important;
}

.filter-section :deep(.filter-field .v-input__control),
.filter-section :deep(.filter-field .v-field) {
  width: 100% !important;
  min-width: 100% !important;
}

.filter-field :deep(.v-field) {
  --v-field-border-radius: 8px;
  font-size: 11px !important;
  border-radius: 8px !important;
  background-color: rgb(var(--v-theme-surface)) !important;
  box-shadow: none !important;
}

.filter-field :deep(.v-field__outline) {
  color: #b71c1c;
  --v-field-border-opacity: 0.28;
}

.filter-field :deep(.v-field--focused .v-field__outline) {
  --v-field-border-opacity: 1;
}

.filter-field :deep(input),
.filter-field :deep(.v-label) {
  font-size: 11px !important;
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

/* Container Tabel */
.table-container {
  flex: 1 1 0;
  min-height: 0;
  padding: 10px 12px 12px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.kaosan-table {
  height: 100%;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid rgba(183, 28, 28, 0.22) !important;
  display: flex;
  flex-direction: column;
}

.kaosan-table :deep(.v-data-table) {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.kaosan-table > :deep(.v-table__wrapper),
.kaosan-table :deep(.v-data-table > .v-table__wrapper) {
  flex-grow: 1;
  height: 100% !important;
  overflow: auto !important;
}

.detail-table :deep(.v-table__wrapper) {
  height: auto !important;
  max-height: 320px;
  flex-grow: 0 !important;
  overflow: auto !important;
}

.kaosan-table :deep(table) {
  border-collapse: separate !important;
  border-spacing: 0 !important;
  width: max-content;
  min-width: 100%;
}

.kaosan-table :deep(thead) {
  position: sticky;
  top: 0;
  z-index: 10 !important;
}

/* Header Merah Kaosan */
.resizable-header {
  position: relative;
  background-color: #b71c1c !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 34px !important;
  padding: 0 8px !important;
  border-bottom: 2px solid #8e0000 !important;
  border-right: 1px solid rgba(255, 255, 255, 0.18) !important;
  white-space: nowrap;
  user-select: none;
  cursor: pointer;
}

.resizable-header.sticky-head-col {
  position: sticky !important;
  z-index: 12 !important;
}

.resizable-header.sticky-boundary {
  border-right: 2px solid rgba(255, 255, 255, 0.45) !important;
}

.header-content {
  display: flex;
  align-items: center;
  width: 100%;
  height: 100%;
}

.resizable-header.text-center .header-content {
  justify-content: center;
}

.resizable-header.text-end .header-content {
  justify-content: flex-end;
}

.header-title-text {
  overflow: hidden;
  text-overflow: ellipsis;
}

.resizer {
  position: absolute;
  right: 0;
  top: 0;
  bottom: 0;
  width: 5px;
  cursor: col-resize;
  z-index: 10;
}

.resizer:hover,
.resizable-header:hover .resizer {
  background-color: rgba(255, 255, 255, 0.35);
}

/* Body Cells */
.kaosan-table :deep(tbody tr td) {
  font-size: 11px !important;
  height: 28px !important;
  padding: 0 8px !important;
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.08) !important;
  border-right: 1px solid rgba(var(--v-theme-on-surface), 0.08) !important;
  white-space: nowrap;
  color: rgb(var(--v-theme-on-surface));
}

.kaosan-table :deep(tbody tr:nth-child(even) td) {
  background-color: #fafafa;
}

.kaosan-table :deep(tbody tr:hover td) {
  background-color: #ffebee !important;
}

/* Sticky Left Kolom Identitas Per Mode */
.invoice-table :deep(tbody tr:not(.v-data-table__expanded__content) td:nth-child(1)) {
  position: sticky !important;
  left: 0;
  z-index: 2;
  background-color: rgb(var(--v-theme-surface));
}

.invoice-table :deep(tbody tr:not(.v-data-table__expanded__content) td:nth-child(2)) {
  position: sticky !important;
  left: v-bind('stickyLeftOffsets.Kode + "px"');
  z-index: 2;
  background-color: rgb(var(--v-theme-surface));
}

.invoice-table.mode-tanggal :deep(tbody tr td:nth-child(2)),
.invoice-table.mode-customer :deep(tbody tr td:nth-child(2)) {
  border-right: 2px solid rgba(183, 28, 28, 0.25) !important;
}

.invoice-table.mode-level :deep(tbody tr:not(.v-data-table__expanded__content) td:nth-child(3)) {
  position: sticky !important;
  left: v-bind('stickyLeftOffsets.Level + "px"');
  z-index: 2;
  background-color: rgb(var(--v-theme-surface));
  border-right: 2px solid rgba(183, 28, 28, 0.25) !important;
}

/* Detail Expanded Row (Mode Per Level) */
.detail-container {
  position: sticky;
  left: 0;
  z-index: 2;
  display: flex;
  justify-content: flex-start;
  align-items: flex-start;
  background-color: rgba(183, 28, 28, 0.02);
  border-bottom: 1px solid rgba(183, 28, 28, 0.2);
  padding: 10px 14px 12px 44px;
  width: fit-content;
  min-width: 100%;
  box-sizing: border-box;
}

.detail-table-wrapper {
  width: 100%;
  max-width: 1040px;
  background-color: rgb(var(--v-theme-surface));
  border: 1px solid rgba(183, 28, 28, 0.25);
  border-radius: 6px;
  overflow: hidden;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.05);
}

.detail-header-bar {
  display: flex;
  align-items: center;
  padding: 6px 10px;
  background-color: #ffebee;
  border-bottom: 1px solid rgba(183, 28, 28, 0.2);
  font-size: 11px;
  color: #8e0000;
}

.detail-table :deep(thead tr th) {
  background-color: #f5f5f5 !important;
  color: #b71c1c !important;
  font-weight: 700 !important;
  font-size: 10.5px !important;
  height: 28px !important;
  padding: 0 8px !important;
  border-bottom: 1px solid rgba(183, 28, 28, 0.2) !important;
}

.detail-table :deep(tbody tr td) {
  font-size: 11px !important;
  height: 26px !important;
  padding: 0 8px !important;
}

.detail-subtotal-row td {
  background-color: #fafafa !important;
  border-top: 1.5px solid rgba(183, 28, 28, 0.3) !important;
  height: 28px !important;
  font-size: 11px !important;
}

/* Sticky Footer Grand Total */
.kaosan-table :deep(tr.subtotal-row td) {
  position: sticky !important;
  bottom: 0;
  z-index: 5;
  background-color: #f3f4f6 !important;
  box-shadow: 0 -2px 4px rgba(0, 0, 0, 0.08);
  border-top: 1.5px solid rgba(183, 28, 28, 0.35) !important;
  border-bottom: 1.5px solid rgba(183, 28, 28, 0.35) !important;
  height: 30px !important;
  padding: 0 8px !important;
  font-size: 11px !important;
}

.kaosan-table :deep(tr.subtotal-row td.sticky-total-col) {
  z-index: 7 !important;
}

.kaosan-table :deep(tr.subtotal-row td.sticky-boundary) {
  border-right: 2px solid rgba(183, 28, 28, 0.25) !important;
}

.tabular-num {
  font-variant-numeric: tabular-nums;
}

.state-container {
  height: 100%;
  display: flex;
  justify-content: center;
  align-items: center;
  flex-direction: column;
}
</style>
