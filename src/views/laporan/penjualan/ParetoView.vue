<script setup lang="ts">
import { ref, reactive, onMounted, watch, computed } from "vue";
import { useToast } from "vue-toastification";
import { useRouter } from "vue-router";
import { useAuthStore } from "@/stores/authStore";
import api from "@/services/api";
import { format, subDays } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import type ExcelJS from "exceljs";
import type { AxiosError } from "axios";
import AppDataTable from "@/components/AppDataTable.vue";
import { formatCurrency } from "@/utils/numberUtils";
import { AppConfig } from "@/config/appConfig";

interface ParetoItem {
  Cab?: string;
  KODE: string;
  KTGPRODUK: string;
  KTGBRG?: string;
  NAMA: string;
  XS: number;
  S: number;
  M: number;
  L: number;
  XL: number;
  "2XL": number;
  "3XL": number;
  "4XL": number;
  "5XL": number;
  ALLSIZE: number;
  OVERSIZE: number;
  JUMBO: number;
  TOTAL: number;
  NOMINAL_SALES: number;
  StokPareto: number;
  StokReal: number;
  [key: string]: string | number | undefined;
}

interface ExportPerCabangResponse {
  sheet1Data: ParetoItem[];
  perBranchTopSheets: {
    kode_cabang: string;
    nama_cabang: string;
    data: ParetoItem[];
  }[];
}

interface ColumnFilter {
  type: "multi" | "custom";
  values?: (string | number)[];
  operator?: string;
  value?: string | number;
}

interface TableColumn {
  key: string;
  title: string;
  width: number;
  align?: "start" | "center" | "end";
}

interface Option {
  kode?: string;
  nama?: string;
  title?: string;
  value?: string;
}

type FilterValue = string | number;

const SIZE_KEYS = [
  "XS",
  "S",
  "M",
  "L",
  "XL",
  "2XL",
  "3XL",
  "4XL",
  "5XL",
  "ALLSIZE",
  "OVERSIZE",
  "JUMBO",
] as const;

const NUMERIC_KEYS = new Set<string>([
  ...SIZE_KEYS,
  "TOTAL",
  "NOMINAL_SALES",
  "StokPareto",
  "StokReal",
]);

const toast = useToast();
const authStore = useAuthStore();
const router = useRouter();
const MENU_ID = "511";

const items = ref<ParetoItem[]>([]);
const isLoading = ref(true);
const isExporting = ref(false);
const cabangOptions = ref<Option[]>([]);
const kategoriOptions = ref<string[]>([]);
const page = ref(1);
const itemsPerPage = ref(20);

const filters = reactive<{
  startDate: string;
  endDate: string;
  cabang: string | null;
  kategori: string | null;
  search: string;
  limit: number;
  detailPerCabang: boolean;
}>({
  startDate: format(subDays(new Date(), 30), "yyyy-MM-dd"),
  endDate: format(new Date(), "yyyy-MM-dd"),
  cabang: authStore.user?.cabang === "KDC" ? "ALL" : authStore.user?.cabang ?? null,
  kategori: "ALL",
  search: "",
  limit: 50,
  detailPerCabang: false,
});

// Width dinamis per kolom agar fitur resize tetap bekerja mulus
const columnWidths = reactive<Record<string, number>>({
  Cab: 72,
  KODE: 105,
  KTGPRODUK: 130,
  NAMA: 310,
  XS: 52,
  S: 52,
  M: 52,
  L: 52,
  XL: 52,
  "2XL": 58,
  "3XL": 58,
  "4XL": 58,
  "5XL": 58,
  ALLSIZE: 76,
  OVERSIZE: 84,
  JUMBO: 68,
  TOTAL: 94,
  NOMINAL_SALES: 135,
  StokPareto: 102,
  StokReal: 102,
});

const columnFilters = ref<Record<string, ColumnFilter>>({});
const customFilterDialog = ref(false);
const customFilter = reactive({
  key: "",
  operator: "=",
  value: "",
});

const resizingColumnKey = ref<string | null>(null);
const startX = ref(0);
const startWidth = ref(0);

const showCabColumn = computed(() => filters.cabang !== "ALL" || filters.detailPerCabang);

const headers = computed<TableColumn[]>(() => {
  const baseHeaders: TableColumn[] = [
    { title: "Kode", key: "KODE", width: columnWidths.KODE, align: "center" },
    { title: "Kategori Produk", key: "KTGPRODUK", width: columnWidths.KTGPRODUK, align: "start" },
    { title: "Nama Barang", key: "NAMA", width: columnWidths.NAMA, align: "start" },

    // Urutan Size Logis
    { title: "XS", key: "XS", align: "end", width: columnWidths.XS },
    { title: "S", key: "S", align: "end", width: columnWidths.S },
    { title: "M", key: "M", align: "end", width: columnWidths.M },
    { title: "L", key: "L", align: "end", width: columnWidths.L },
    { title: "XL", key: "XL", align: "end", width: columnWidths.XL },
    { title: "2XL", key: "2XL", align: "end", width: columnWidths["2XL"] },
    { title: "3XL", key: "3XL", align: "end", width: columnWidths["3XL"] },
    { title: "4XL", key: "4XL", align: "end", width: columnWidths["4XL"] },
    { title: "5XL", key: "5XL", align: "end", width: columnWidths["5XL"] },
    { title: "ALLSIZE", key: "ALLSIZE", align: "end", width: columnWidths.ALLSIZE },
    { title: "OVERSIZE", key: "OVERSIZE", align: "end", width: columnWidths.OVERSIZE },
    { title: "JUMBO", key: "JUMBO", align: "end", width: columnWidths.JUMBO },

    // Summary & Stok
    { title: "Total Qty", key: "TOTAL", align: "end", width: columnWidths.TOTAL },
    {
      title: "Nominal Sales",
      key: "NOMINAL_SALES",
      align: "end",
      width: columnWidths.NOMINAL_SALES,
    },
    { title: "Stok Pareto", key: "StokPareto", align: "end", width: columnWidths.StokPareto },
    { title: "Stok Real", key: "StokReal", align: "end", width: columnWidths.StokReal },
  ];

  if (showCabColumn.value) {
    baseHeaders.unshift({
      title: "Cab",
      key: "Cab",
      width: columnWidths.Cab,
      align: "center",
    });
  }

  return baseHeaders;
});

// Hitung offset sticky kiri dinamis mengikuti lebar kolom identitas
const stickyLeftOffsets = computed(() => {
  let offset = 0;
  const map: Record<string, number> = {};
  const stickyKeys = showCabColumn.value
    ? ["Cab", "KODE", "KTGPRODUK", "NAMA"]
    : ["KODE", "KTGPRODUK", "NAMA"];

  for (const k of stickyKeys) {
    map[k] = offset;
    offset += columnWidths[k] || 100;
  }
  return map;
});

const stickyIdentityWidth = computed(() => {
  const keys = showCabColumn.value
    ? ["Cab", "KODE", "KTGPRODUK", "NAMA"]
    : ["KODE", "KTGPRODUK", "NAMA"];
  return keys.reduce((sum, k) => sum + (columnWidths[k] || 100), 0);
});

const isStickyCol = (key: string) => key in stickyLeftOffsets.value;

const filteredItems = computed(() => {
  let data = [...items.value];

  for (const key in columnFilters.value) {
    const f = columnFilters.value[key];

    if (f.type === "multi") {
      data = data.filter((r) => {
        const val = r[key];
        return val !== undefined && f.values!.includes(val);
      });
    }

    if (f.type === "custom") {
      const t = String(f.value);

      data = data.filter((r) => {
        const v = String(r[key] ?? "");

        switch (f.operator) {
          case "=":
            return v == t;
          case "!=":
            return v != t;
          case ">":
            return Number(v) > Number(t);
          case ">=":
            return Number(v) >= Number(t);
          case "<":
            return Number(v) < Number(t);
          case "<=":
            return Number(v) <= Number(t);
          case "contains":
            return v.toLowerCase().includes(t.toLowerCase());
          case "starts":
            return v.toLowerCase().startsWith(t.toLowerCase());
          case "ends":
            return v.toLowerCase().endsWith(t.toLowerCase());
          default:
            return true;
        }
      });
    }
  }

  return data;
});

// Grand Total seluruh baris hasil filter
const summaryTotals = computed(() => {
  const acc: Record<string, number> = {
    XS: 0,
    S: 0,
    M: 0,
    L: 0,
    XL: 0,
    "2XL": 0,
    "3XL": 0,
    "4XL": 0,
    "5XL": 0,
    ALLSIZE: 0,
    OVERSIZE: 0,
    JUMBO: 0,
    TOTAL: 0,
    NOMINAL_SALES: 0,
    StokPareto: 0,
    StokReal: 0,
  };

  for (const row of filteredItems.value) {
    for (const k of Object.keys(acc)) {
      acc[k] += Number(row[k] || 0);
    }
  }

  return acc;
});

// KPI Summary Strip
const kpiSummary = computed(() => {
  const rows = filteredItems.value;
  const totalQty = summaryTotals.value.TOTAL;
  const totalSales = summaryTotals.value.NOMINAL_SALES;
  const avgPrice = totalQty > 0 ? totalSales / totalQty : 0;

  let topItem: ParetoItem | null = null;
  let zeroStockCount = 0;

  for (const r of rows) {
    if (!topItem || Number(r.TOTAL || 0) > Number(topItem.TOTAL || 0)) {
      topItem = r;
    }
    if (Number(r.StokReal || 0) <= 0) {
      zeroStockCount++;
    }
  }

  return {
    rowCount: rows.length,
    totalQty,
    totalSales,
    avgPrice,
    topItem,
    totalStokPareto: summaryTotals.value.StokPareto,
    totalStokReal: summaryTotals.value.StokReal,
    zeroStockCount,
  };
});

const activeColumnFilterCount = computed(() => Object.keys(columnFilters.value).length);

const rupiah = (v: number) => formatCurrency(v || 0, AppConfig.roundingPolicy);
const formatNum = (v: unknown) => Number(v || 0).toLocaleString("id-ID");

// --- Column Resize ---
const onResizeStart = (e: MouseEvent, col: TableColumn) => {
  resizingColumnKey.value = col.key;
  startX.value = e.pageX;
  startWidth.value = columnWidths[col.key] ?? col.width;
  document.addEventListener("mousemove", onResizeMove);
  document.addEventListener("mouseup", onResizeEnd);
};

const onResizeMove = (e: MouseEvent) => {
  if (!resizingColumnKey.value) return;
  const diff = e.pageX - startX.value;
  columnWidths[resizingColumnKey.value] = Math.max(48, startWidth.value + diff);
};

const onResizeEnd = () => {
  resizingColumnKey.value = null;
  document.removeEventListener("mousemove", onResizeMove);
  document.removeEventListener("mouseup", onResizeEnd);
};

// --- Fetch Data ---
let fetchSeq = 0;
const fetchData = async () => {
  const seq = ++fetchSeq;
  isLoading.value = true;
  try {
    const response = await api.get("/pareto", {
      params: {
        startDate: filters.startDate,
        endDate: filters.endDate,
        cabang: filters.cabang,
        kategori: filters.kategori,
        search: filters.search,
        limit: filters.limit,
        isExport: filters.cabang === "ALL" && filters.detailPerCabang ? "true" : "false",
      },
    });
    if (seq !== fetchSeq) return;
    items.value = response.data;
    page.value = 1;
  } catch (err) {
    if (seq !== fetchSeq) return;
    const error = err as AxiosError<{ message?: string }>;
    if (error.response) {
      toast.error(
        error.response.data?.message || `Gagal memuat data. Status: ${error.response.status}`
      );
    } else if (error.request) {
      toast.error("Tidak ada respon dari server. Periksa koneksi.");
    } else {
      toast.error(`Terjadi kesalahan: ${error.message}`);
    }
  } finally {
    if (seq === fetchSeq) isLoading.value = false;
  }
};

const fetchCabangOptions = async () => {
  try {
    const response = await api.get("/pareto/cabang-options");
    cabangOptions.value = response.data;
  } catch (err) {
    const error = err as AxiosError<{ message?: string }>;
    toast.error(error.response?.data?.message || "Gagal memuat filter cabang.");
  }
};

const fetchKategoriOptions = async () => {
  try {
    const response = await api.get("/pareto/kategori-options");
    kategoriOptions.value = response.data;
  } catch (err) {
    const error = err as AxiosError<{ message?: string }>;
    toast.error(error.response?.data?.message || "Gagal memuat filter kategori.");
  }
};

// --- Column Filter Helpers ---
const uniqueValues = (key: string): FilterValue[] => {
  const set = new Set<FilterValue>(
    items.value
      .map((i) => i[key])
      .filter((v): v is FilterValue => v !== null && v !== undefined && v !== "")
  );

  return Array.from(set).sort((a, b) => {
    if (typeof a === "number" && typeof b === "number") return a - b;
    return String(a).localeCompare(String(b));
  });
};

const filterType = (key: string) => columnFilters.value[key]?.type || "";
const isFilterActive = (key: string) => Boolean(columnFilters.value[key]);

const clearColumnFilter = (key: string) => {
  delete columnFilters.value[key];
};

const toggleMultiSelectValue = (key: string, val: FilterValue) => {
  const f = columnFilters.value[key];

  if (!f || f.type !== "multi") {
    columnFilters.value[key] = { type: "multi", values: [val] };
    return;
  }

  const arr = f.values ?? [];
  if (arr.includes(val)) {
    f.values = arr.filter((v) => v !== val);
    if (f.values.length === 0) delete columnFilters.value[key];
  } else {
    f.values = [...arr, val];
  }
};

const openCustomFilter = (key: string) => {
  const existing = columnFilters.value[key];
  customFilter.key = key;
  customFilter.operator = existing?.type === "custom" ? existing.operator || "=" : "=";
  customFilter.value = existing?.type === "custom" ? String(existing.value ?? "") : "";
  customFilterDialog.value = true;
};

const applyCustomFilter = () => {
  columnFilters.value[customFilter.key] = {
    type: "custom",
    operator: customFilter.operator,
    value: customFilter.value,
  };
  customFilterDialog.value = false;
};

const resetAllFilters = () => {
  columnFilters.value = {};
  if (filters.search) {
    filters.search = "";
  } else {
    fetchData();
  }
};

// --- Export Excel ---
const exportToExcel = async () => {
  if (filters.cabang === "ALL" && filters.detailPerCabang) {
    return await exportPerCabangBreakdownAndTopItems();
  }

  if (items.value.length === 0) return toast.warning("Tidak ada data untuk diekspor.");
  const rows = filteredItems.value;
  if (rows.length === 0) return toast.warning("Tidak ada data untuk diekspor (cek filter kolom).");

  isExporting.value = true;
  toast.info("Menyiapkan file export...");

  try {
    const ExcelJS = (await import("exceljs")).default;

    const headerStyle = (cell: ExcelJS.Cell) => {
      cell.font = { bold: true, color: { argb: "FFB71C1C" } };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFFFEBEE" },
      };
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: false };
      cell.border = {
        top: { style: "thin" },
        left: { style: "thin" },
        bottom: { style: "thin" },
        right: { style: "thin" },
      };
    };

    const dataStyle = (cell: ExcelJS.Cell) => {
      cell.border = {
        top: { style: "thin" },
        left: { style: "thin" },
        bottom: { style: "thin" },
        right: { style: "thin" },
      };
      if (typeof cell.value === "number") {
        cell.alignment = { horizontal: "right", vertical: "middle" };
        cell.numFmt = "#,##0";
      }
    };

    const keys = Object.keys(rows[0]).filter((k) => showCabColumn.value || k !== "Cab");

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Pareto");

    const headerRow = sheet.addRow(keys);
    headerRow.eachCell({ includeEmpty: true }, (cell) => headerStyle(cell));
    headerRow.height = 22;

    rows.forEach((row) => {
      const dataRow = sheet.addRow(keys.map((k) => row[k] ?? ""));
      dataRow.eachCell({ includeEmpty: true }, (cell) => dataStyle(cell));
    });

    // Baris Grand Total di Excel
    const totalRowValues = keys.map((k, idx) => {
      if (idx === 0) return "GRAND TOTAL :";
      if (NUMERIC_KEYS.has(k)) return summaryTotals.value[k] ?? 0;
      return "";
    });
    const totalRow = sheet.addRow(totalRowValues);
    totalRow.height = 22;
    totalRow.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { bold: true };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF5F5F5" } };
      cell.border = {
        top: { style: "medium" },
        left: { style: "thin" },
        bottom: { style: "medium" },
        right: { style: "thin" },
      };
      if (typeof cell.value === "number") {
        cell.alignment = { horizontal: "right", vertical: "middle" };
        cell.numFmt = "#,##0";
      }
    });

    sheet.columns.forEach((col, i) => {
      const maxLen = Math.max(
        String(keys[i] ?? "").length,
        ...rows.map((r) => String(r[keys[i]] ?? "").length)
      );
      col.width = Math.min(maxLen + 3, 50);
    });

    sheet.views = [{ state: "frozen", xSplit: 0, ySplit: 1 }];

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const cabLabel =
      filters.cabang === "ALL"
        ? filters.detailPerCabang
          ? "PerCabang"
          : "Gabungan"
        : filters.cabang;
    a.download = `Laporan_Pareto_${cabLabel}_${filters.startDate}_${filters.endDate}.xlsx`;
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

const exportPerCabangBreakdownAndTopItems = async () => {
  isExporting.value = true;
  toast.info("Menyiapkan data ekspor Per Cabang (Multi-Sheet)...");

  let exportData: ExportPerCabangResponse;
  try {
    const response = await api.get("/pareto/export-detail-percabang", {
      params: {
        startDate: filters.startDate,
        endDate: filters.endDate,
        kategori: filters.kategori,
        search: filters.search,
        limit: filters.limit,
      },
    });
    exportData = response.data;
  } catch (err) {
    const error = err as AxiosError<{ message?: string }>;
    toast.error(error.response?.data?.message || "Gagal memuat data ekspor.");
    isExporting.value = false;
    return;
  }

  if (!exportData.sheet1Data.length) {
    isExporting.value = false;
    return toast.warning("Tidak ada data Pareto untuk diekspor.");
  }

  try {
    const ExcelJS = (await import("exceljs")).default;

    const headerStyle = (cell: ExcelJS.Cell) => {
      cell.font = { bold: true, color: { argb: "FFB71C1C" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFEBEE" } };
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: false };
      cell.border = {
        top: { style: "thin" },
        left: { style: "thin" },
        bottom: { style: "thin" },
        right: { style: "thin" },
      };
    };

    const dataStyle = (cell: ExcelJS.Cell) => {
      cell.border = {
        top: { style: "thin" },
        left: { style: "thin" },
        bottom: { style: "thin" },
        right: { style: "thin" },
      };
      if (typeof cell.value === "number") {
        cell.alignment = { horizontal: "right" };
        cell.numFmt = "#,##0";
      }
    };

    const workbook = new ExcelJS.Workbook();

    // Sheet 1: Pareto Breakdown
    const sheet1 = workbook.addWorksheet("Pareto Breakdown");
    sheet1.columns = [
      { header: "Cab", key: "Cab", width: 8 },
      { header: "KODE", key: "KODE", width: 13 },
      { header: "Kategori Produk", key: "KTGPRODUK", width: 18 },
      { header: "Nama Barang", key: "NAMA", width: 45 },
      { header: "TOTAL Qty", key: "TOTAL", width: 12 },
      { header: "Nominal Sales", key: "NOMINAL_SALES", width: 16 },
      { header: "Stok Pareto (Total)", key: "StokPareto", width: 16 },
      { header: "Stok Real (Total)", key: "StokReal", width: 16 },
    ];
    sheet1.getRow(1).eachCell({ includeEmpty: true }, (cell) => headerStyle(cell));
    sheet1.views = [{ state: "frozen", xSplit: 0, ySplit: 1 }];

    exportData.sheet1Data.forEach((row) => {
      const dataRow = sheet1.addRow(row);
      dataRow.eachCell({ includeEmpty: true }, (cell) => dataStyle(cell));
    });

    // Sheet Tambahan: Top 20 Masing-Masing Cabang
    exportData.perBranchTopSheets.forEach((branchSheet) => {
      const sheetName = `${branchSheet.kode_cabang}`.substring(0, 31);
      const sheet = workbook.addWorksheet(sheetName);

      const titleRow = sheet.addRow([
        `TOP 20 BARANG TERLARIS - CABANG ${branchSheet.nama_cabang} (${branchSheet.kode_cabang})`,
      ]);
      titleRow.font = { bold: true, size: 12, color: { argb: "FFB71C1C" } };
      sheet.mergeCells(1, 1, 1, 20);

      sheet.addRow([`Periode: ${filters.startDate} s/d ${filters.endDate}`]);
      sheet.addRow([]);

      const keysS2 = [
        "KODE",
        "KTGPRODUK",
        "KTGBRG",
        "NAMA",
        "XS",
        "S",
        "M",
        "L",
        "XL",
        "2XL",
        "3XL",
        "4XL",
        "5XL",
        "ALLSIZE",
        "OVERSIZE",
        "JUMBO",
        "TOTAL",
        "NOMINAL_SALES",
        "StokPareto",
        "StokReal",
      ];

      const headerRowS2 = sheet.addRow(
        keysS2.map((k) => {
          if (k === "NOMINAL_SALES") return "Nominal Sales";
          if (k === "StokPareto") return "Stok Pareto";
          if (k === "StokReal") return "Stok Real";
          return k;
        })
      );
      headerRowS2.eachCell({ includeEmpty: true }, (cell) => headerStyle(cell));

      branchSheet.data.forEach((row) => {
        const dataRow = sheet.addRow(keysS2.map((k) => row[k] ?? 0));
        dataRow.eachCell({ includeEmpty: true }, (cell) => dataStyle(cell));
      });

      sheet.columns.forEach((col, i) => {
        if (i === 3) col.width = 45;
        else if (i < 4) col.width = 13;
        else col.width = 9;
      });
    });

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Laporan_Pareto_MultiSheet_Cabang_${filters.startDate}_${filters.endDate}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);

    toast.success("Data Pareto Multi-Sheet berhasil diekspor.");
  } catch (error) {
    console.error(error);
    toast.error("Gagal mengekspor data multi-sheet.");
  } finally {
    isExporting.value = false;
  }
};

const handlePrint = () => {
  const routeData = router.resolve({
    name: "LaporanParetoPrint",
    query: {
      startDate: filters.startDate,
      endDate: filters.endDate,
      cabang: filters.cabang ?? "",
      kategori: filters.kategori ?? "",
      search: filters.search,
      limit: String(filters.limit),
      detailPerCabang: String(filters.detailPerCabang),
    },
  });
  window.open(routeData.href, "_blank");
};

onMounted(() => {
  fetchCabangOptions();
  fetchKategoriOptions();
  fetchData();
});

// Watch langsung untuk filter dropdown/tanggal
watch(
  () => [
    filters.startDate,
    filters.endDate,
    filters.cabang,
    filters.kategori,
    filters.detailPerCabang,
  ],
  () => {
    if (filters.cabang !== "ALL" && filters.detailPerCabang) {
      filters.detailPerCabang = false;
      return;
    }
    fetchData();
  }
);

// Watch dengan debounce 350ms untuk input ketikan (search & limit)
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
watch(
  () => [filters.search, filters.limit],
  () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      fetchData();
    }, 350);
  }
);
</script>

<template>
  <PageLayout
    title="Laporan Pareto Barang Terjual"
    icon="mdi-trophy-outline"
    :menu-id="MENU_ID"
    desktop-mode
  >
    <template #header-actions>
      <v-btn
        size="small"
        prepend-icon="mdi-printer"
        class="btn-header-action"
        :disabled="isLoading"
        @click="handlePrint"
      >
        Cetak
      </v-btn>
      <v-btn
        size="small"
        prepend-icon="mdi-file-excel"
        class="btn-primary-red"
        :loading="isExporting"
        :disabled="isLoading"
        @click="exportToExcel"
      >
        Export Excel
      </v-btn>
    </template>

    <div class="browse-content">
      <!-- Filter Bar Rapat -->
      <div class="filter-section">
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
          v-model="filters.kategori"
          :items="kategoriOptions"
          label="Kategori"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field field-kategori"
        />

        <v-select
          v-model="filters.cabang"
          :items="cabangOptions"
          item-title="nama"
          item-value="kode"
          label="Cabang"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field field-cabang"
          :readonly="authStore.user?.cabang !== 'KDC'"
        />

        <v-btn-toggle
          v-if="filters.cabang === 'ALL'"
          v-model="filters.detailPerCabang"
          density="compact"
          variant="outlined"
          mandatory
          class="detail-toggle"
        >
          <v-btn :value="false" size="small">Gabungan</v-btn>
          <v-btn :value="true" size="small">Per Cabang</v-btn>
        </v-btn-toggle>

        <v-text-field
          v-model.number="filters.limit"
          label="Top"
          type="number"
          min="1"
          max="500"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field field-limit"
        />

        <v-text-field
          v-model="filters.search"
          placeholder="Cari kode / nama barang..."
          prepend-inner-icon="mdi-magnify"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field field-search"
          clearable
        />

        <v-spacer />

        <v-btn
          size="small"
          prepend-icon="mdi-filter-off"
          class="btn-header-action btn-auto-width"
          @click="resetAllFilters"
        >
          Reset
          <span v-if="activeColumnFilterCount > 0" class="filter-badge">
            {{ activeColumnFilterCount }}
          </span>
        </v-btn>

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

      <!-- KPI Summary Strip -->
      <div class="kpi-strip">
        <div class="kpi-card">
          <div class="kpi-label">Total Qty Terjual</div>
          <div class="kpi-value tabular-num">{{ formatNum(kpiSummary.totalQty) }} pcs</div>
          <div class="kpi-sub tabular-num">
            Dari <strong>{{ kpiSummary.rowCount }}</strong> baris item Pareto
          </div>
        </div>

        <div class="kpi-card">
          <div class="kpi-label">Total Nominal Sales</div>
          <div class="kpi-value tabular-num text-red-darken-4">
            Rp {{ rupiah(kpiSummary.totalSales) }}
          </div>
          <div class="kpi-sub tabular-num">
            Rata-rata: <strong>Rp {{ rupiah(kpiSummary.avgPrice) }}</strong> / pcs
          </div>
        </div>

        <div class="kpi-card">
          <div class="kpi-label">Produk Terlaris (#1)</div>
          <div class="kpi-value text-truncate" :title="kpiSummary.topItem?.NAMA || '-'">
            {{ kpiSummary.topItem ? kpiSummary.topItem.NAMA : "-" }}
          </div>
          <div class="kpi-sub tabular-num">
            <template v-if="kpiSummary.topItem">
              <strong class="text-red-darken-4">{{ kpiSummary.topItem.KODE }}</strong> · Terjual
              <strong>{{ formatNum(kpiSummary.topItem.TOTAL) }}</strong> pcs
            </template>
            <template v-else>Belum ada data penjualan</template>
          </div>
        </div>

        <div class="kpi-card">
          <div class="kpi-label">Total Stok (Pareto / Real)</div>
          <div class="kpi-value tabular-num">
            {{ formatNum(kpiSummary.totalStokPareto) }}
            <span class="text-grey-darken-1 font-weight-medium">/</span>
            <span
              :class="kpiSummary.totalStokReal <= 0 ? 'text-red-darken-4' : 'text-green-darken-3'"
            >
              {{ formatNum(kpiSummary.totalStokReal) }}
            </span>
          </div>
          <div class="kpi-sub tabular-num">
            <span v-if="kpiSummary.zeroStockCount > 0" class="text-red-darken-3 font-weight-bold">
              {{ kpiSummary.zeroStockCount }} item stok real kosong
            </span>
            <span v-else>Semua item memiliki stok real</span>
          </div>
        </div>
      </div>

      <!-- Tabel Pareto -->
      <div class="table-container">
        <AppDataTable
          v-model:page="page"
          v-model:items-per-page="itemsPerPage"
          :headers="headers"
          :items="filteredItems"
          :loading="isLoading"
          :items-per-page-options="[10, 20, 50, 100]"
          show-current-page
          density="compact"
          fixed-header
          class="desktop-table kaosan-table pareto-table fill-height-table"
        >
          <!-- Custom Resizable + Filterable Header -->
          <template #headers="{ columns, isSorted, getSortIcon, toggleSort }">
            <tr>
              <th
                v-for="col in columns"
                :key="String(col.key)"
                :style="{
                  width: (columnWidths[String(col.key)] || 80) + 'px',
                  minWidth: (columnWidths[String(col.key)] || 80) + 'px',
                  maxWidth: (columnWidths[String(col.key)] || 80) + 'px',
                  left: isStickyCol(String(col.key))
                    ? stickyLeftOffsets[String(col.key)] + 'px'
                    : undefined,
                }"
                class="resizable-header"
                :class="{
                  'text-end': col.align === 'end',
                  'text-center': col.align === 'center',
                  'sticky-head-col': isStickyCol(String(col.key)),
                  'sticky-boundary': String(col.key) === 'NAMA',
                }"
                @click="toggleSort(col)"
              >
                <div class="header-content">
                  <span class="header-title-text">{{ col.title }}</span>

                  <div class="header-icons">
                    <v-icon v-if="isSorted(col)" size="12" color="white">
                      {{ getSortIcon(col) }}
                    </v-icon>

                    <v-menu location="bottom start" :close-on-content-click="false">
                      <template #activator="{ props }">
                        <v-icon
                          size="14"
                          v-bind="props"
                          :color="isFilterActive(String(col.key)) ? 'amber-accent-2' : 'white'"
                          :class="{ 'opacity-70': !isFilterActive(String(col.key)) }"
                          :icon="
                            filterType(String(col.key)) === 'custom'
                              ? 'mdi-filter-cog'
                              : filterType(String(col.key)) === 'multi'
                              ? 'mdi-filter-multiple'
                              : 'mdi-filter-variant'
                          "
                          @click.stop
                        />
                      </template>

                      <v-list class="filter-menu" density="compact">
                        <v-list-item @click="clearColumnFilter(String(col.key))">
                          <v-list-item-title class="font-weight-bold">
                            (Select All / Hapus Filter)
                          </v-list-item-title>
                        </v-list-item>

                        <v-divider />

                        <div class="filter-scroll-area">
                          <v-list-item
                            v-for="val in uniqueValues(String(col.key))"
                            :key="String(val)"
                            @click.stop="toggleMultiSelectValue(String(col.key), val)"
                          >
                            <template #prepend>
                              <v-checkbox
                                density="compact"
                                hide-details
                                color="red-darken-4"
                                :model-value="columnFilters[String(col.key)]?.values?.includes(val)"
                              />
                            </template>
                            <v-list-item-title>
                              {{ NUMERIC_KEYS.has(String(col.key)) ? formatNum(val) : val }}
                            </v-list-item-title>
                          </v-list-item>
                        </div>

                        <v-divider />

                        <v-list-item @click="openCustomFilter(String(col.key))">
                          <v-list-item-title class="custom-filter-item">
                            (Custom Filter…)
                          </v-list-item-title>
                        </v-list-item>
                      </v-list>
                    </v-menu>
                  </div>
                </div>

                <div
                  class="resizer"
                  @mousedown.stop="
                    onResizeStart($event, {
                      key: String(col.key),
                      title: String(col.title),
                      width: columnWidths[String(col.key)] || 80,
                    })
                  "
                  @click.stop
                />
              </th>
            </tr>
          </template>

          <!-- Custom Cell Rendering (Tanpa nested <td>) -->
          <template v-for="col in headers" :key="col.key" #[`item.${col.key}`]="{ item }">
            <div
              class="cell-inner tabular-num"
              :class="{
                'text-end': col.align === 'end',
                'text-center': col.align === 'center',
                'font-weight-bold text-red-darken-4': col.key === 'Cab' || col.key === 'KODE',
                'font-weight-bold': col.key === 'TOTAL' || col.key === 'NOMINAL_SALES',
                'text-grey-lighten-1':
                  SIZE_KEYS.includes(col.key as (typeof SIZE_KEYS)[number]) &&
                  Number(item[col.key] || 0) === 0,
                'text-red-darken-3 font-weight-bold':
                  col.key === 'StokReal' && Number(item[col.key] || 0) <= 0,
              }"
            >
              {{ NUMERIC_KEYS.has(col.key) ? formatNum(item[col.key]) : item[col.key] }}
            </div>
          </template>

          <!-- Sticky Grand Total Row -->
          <template v-if="filteredItems.length > 0" #[`body.append`]>
            <tr class="subtotal-row font-weight-bold">
              <td
                :colspan="showCabColumn ? 4 : 3"
                class="text-end sticky-total-left"
                :style="{
                  width: stickyIdentityWidth + 'px',
                  minWidth: stickyIdentityWidth + 'px',
                }"
              >
                GRAND TOTAL ({{ filteredItems.length }} Item) :
              </td>
              <td v-for="sizeKey in SIZE_KEYS" :key="sizeKey" class="text-end tabular-num">
                {{ formatNum(summaryTotals[sizeKey]) }}
              </td>
              <td class="text-end tabular-num text-red-darken-4">
                {{ formatNum(summaryTotals.TOTAL) }}
              </td>
              <td class="text-end tabular-num text-red-darken-4">
                {{ formatNum(summaryTotals.NOMINAL_SALES) }}
              </td>
              <td class="text-end tabular-num">
                {{ formatNum(summaryTotals.StokPareto) }}
              </td>
              <td class="text-end tabular-num">
                {{ formatNum(summaryTotals.StokReal) }}
              </td>
            </tr>
          </template>
        </AppDataTable>
      </div>
    </div>

    <!-- Dialog Custom Filter -->
    <v-dialog v-model="customFilterDialog" max-width="360px">
      <v-card class="dialog-card rounded-lg overflow-hidden">
        <div class="dialog-header">
          <div class="d-flex align-center ga-2">
            <v-icon size="16" color="white">mdi-filter-cog</v-icon>
            <span>Custom Filter — {{ customFilter.key }}</span>
          </div>
          <v-btn
            icon="mdi-close"
            variant="text"
            size="small"
            color="white"
            @click="customFilterDialog = false"
          />
        </div>

        <v-card-text class="pa-4">
          <v-select
            v-model="customFilter.operator"
            label="Operator"
            :items="[
              { title: '= (sama dengan)', value: '=' },
              { title: '≠ (tidak sama)', value: '!=' },
              { title: '> (lebih besar)', value: '>' },
              { title: '≥ (lebih besar/sama)', value: '>=' },
              { title: '< (lebih kecil)', value: '<' },
              { title: '≤ (lebih kecil/sama)', value: '<=' },
              { title: 'contains (mengandung)', value: 'contains' },
              { title: 'starts with (diawali)', value: 'starts' },
              { title: 'ends with (diakhiri)', value: 'ends' },
            ]"
            density="compact"
            variant="outlined"
            hide-details
            class="form-field mb-3"
          />

          <v-text-field
            v-model="customFilter.value"
            label="Nilai Filter"
            density="compact"
            variant="outlined"
            hide-details
            autofocus
            class="form-field"
            @keyup.enter="applyCustomFilter"
          />
        </v-card-text>

        <v-card-actions class="pa-3 dialog-actions">
          <v-spacer />
          <v-btn size="small" class="btn-header-action" @click="customFilterDialog = false">
            Batal
          </v-btn>
          <v-btn size="small" class="btn-primary-red" @click="applyCustomFilter"> Terapkan </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </PageLayout>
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

/* Filter Bar (Rapat & Presisi) */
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

.filter-label,
.filter-sep {
  font-size: 11px;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), 0.72);
  white-space: nowrap;
}

.filter-section :deep(.field-date) {
  width: 132px !important;
  min-width: 132px !important;
  flex: 0 0 132px !important;
}

.filter-section :deep(.field-kategori) {
  width: 155px !important;
  min-width: 155px !important;
  flex: 0 0 155px !important;
}

.filter-section :deep(.field-cabang) {
  width: 175px !important;
  min-width: 175px !important;
  flex: 0 0 175px !important;
}

.filter-section :deep(.field-limit) {
  width: 72px !important;
  min-width: 72px !important;
  flex: 0 0 72px !important;
}

.filter-section :deep(.field-search) {
  width: 210px !important;
  min-width: 180px !important;
  flex: 0 1 210px !important;
}

/* Pastikan inner control & field mengikuti lebar penuh agar tidak ada gap kosong */
.filter-section :deep(.filter-field .v-input__control),
.filter-section :deep(.filter-field .v-field) {
  width: 100% !important;
  min-width: 100% !important;
}

.filter-section :deep(.btn-auto-width) {
  width: auto !important;
  min-width: auto !important;
  height: 28px !important;
  padding: 0 10px !important;
  flex: 0 0 auto !important;
}

.filter-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  margin-left: 5px;
  border-radius: 999px;
  background-color: #b71c1c;
  color: #ffffff;
  font-size: 10px;
  font-weight: 700;
}

.detail-toggle {
  height: 28px !important;
  border-radius: 8px !important;
  border-color: rgba(183, 28, 28, 0.3) !important;
  flex: 0 0 auto !important;
}

.detail-toggle :deep(.v-btn) {
  height: 28px !important;
  width: auto !important;
  min-width: 76px !important;
  padding: 0 9px !important;
  font-size: 11px !important;
  font-weight: 700 !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  color: #b71c1c !important;
}

.detail-toggle :deep(.v-btn--active) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
}

.filter-field :deep(.v-field),
.form-field :deep(.v-field) {
  --v-field-border-radius: 8px;
  font-size: 11px !important;
  border-radius: 8px !important;
  background-color: rgb(var(--v-theme-surface)) !important;
  box-shadow: none !important;
}

.filter-field :deep(.v-field__outline),
.form-field :deep(.v-field__outline) {
  color: #b71c1c;
  --v-field-border-opacity: 0.28;
}

.filter-field :deep(.v-field--focused .v-field__outline),
.form-field :deep(.v-field--focused .v-field__outline) {
  --v-field-border-opacity: 1;
}

.filter-field :deep(input),
.form-field :deep(input),
.form-field :deep(.v-label) {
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
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid rgba(183, 28, 28, 0.22) !important;
}

.kaosan-table :deep(.v-table__wrapper) {
  flex: 1 1 0;
  min-height: 0;
  overflow: auto !important;
}

.kaosan-table :deep(table) {
  border-collapse: separate !important;
  border-spacing: 0 !important;
  min-width: max-content;
}

.kaosan-table :deep(thead) {
  position: sticky;
  top: 0;
  z-index: 10 !important;
}

/* Resizable Header Merah Kaosan */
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
  justify-content: space-between;
  gap: 4px;
  width: 100%;
}

.header-title-text {
  overflow: hidden;
  text-overflow: ellipsis;
}

.header-icons {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.resizer {
  position: absolute;
  top: 0;
  right: 0;
  width: 5px;
  height: 100%;
  cursor: col-resize;
}

.resizer:hover {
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
}

.kaosan-table :deep(tbody tr:nth-child(even) td) {
  background-color: #fafafa;
}

.kaosan-table :deep(tbody tr:hover td) {
  background-color: #ffebee !important;
}

/* Sticky Left Kolom Identitas Barang (Mengikuti showCabColumn) */
.pareto-table :deep(tbody td:nth-child(1)) {
  position: sticky !important;
  left: 0;
  z-index: 2;
  background-color: rgb(var(--v-theme-surface));
}

.pareto-table :deep(tbody td:nth-child(2)) {
  position: sticky !important;
  left: v-bind('stickyLeftOffsets.KODE + "px"');
  z-index: 2;
  background-color: rgb(var(--v-theme-surface));
}

.pareto-table :deep(tbody td:nth-child(3)) {
  position: sticky !important;
  left: v-bind('stickyLeftOffsets.KTGPRODUK + "px"');
  z-index: 2;
  background-color: rgb(var(--v-theme-surface));
  border-right: v-bind('showCabColumn ? "" : "2px solid rgba(183, 28, 28, 0.25)"') !important;
}

.pareto-table :deep(tbody td:nth-child(4)) {
  position: v-bind('showCabColumn ? "sticky" : "static"') !important;
  left: v-bind('showCabColumn ? stickyLeftOffsets.NAMA + "px" : "auto"');
  z-index: v-bind('showCabColumn ? 2 : "auto"');
  background-color: v-bind('showCabColumn ? "rgb(var(--v-theme-surface))" : "inherit"');
  border-right: v-bind('showCabColumn ? "2px solid rgba(183, 28, 28, 0.25)" : ""') !important;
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

.kaosan-table :deep(tr.subtotal-row td.sticky-total-left) {
  left: 0;
  z-index: 7 !important;
  border-right: 2px solid rgba(183, 28, 28, 0.25) !important;
}

/* Footer Pagination Sticky */
.kaosan-table :deep(.v-data-table-footer) {
  flex-shrink: 0;
  background-color: rgb(var(--v-theme-surface));
  border-top: 1px solid rgba(183, 28, 28, 0.15);
  font-size: 11px !important;
}

/* Filter Menu Dropdown */
.filter-menu {
  padding: 4px 0 !important;
  font-size: 11px !important;
  min-width: 210px;
}

.filter-scroll-area {
  max-height: 240px;
  overflow-y: auto;
}

.filter-menu :deep(.v-list-item) {
  min-height: 26px !important;
  padding: 0 10px !important;
}

.filter-menu :deep(.v-list-item-title) {
  font-size: 11px !important;
}

.filter-menu :deep(.v-list-item:hover) {
  background-color: #ffebee !important;
}

.custom-filter-item {
  font-weight: 700;
  color: #b71c1c;
  font-size: 11px !important;
}

.tabular-num {
  font-variant-numeric: tabular-nums;
}

/* Dialog Custom Filter */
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

.dialog-actions {
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  background-color: rgba(183, 28, 28, 0.03);
}
</style>
