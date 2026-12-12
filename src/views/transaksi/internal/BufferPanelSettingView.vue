<script setup lang="ts">
import { ref, computed, onMounted, watch } from "vue";
import { useToast } from "vue-toastification";
import api from "@/services/api";
import PageLayout from "@/components/PageLayout.vue";
import { useAuthStore } from "@/stores/authStore";
import AppDataTable from "@/components/AppDataTable.vue";
import type { AxiosError } from "axios";
import type ExcelJS from "exceljs";

interface DataTableHeader {
  title: string;
  key: string;
  width?: number;
  fixed?: boolean;
  align?: "start" | "center" | "end";
  minWidth?: string | number;
  maxWidth?: string | number;
  sortable?: boolean;
}

interface BufferItem {
  kode: string;
  nama: string;
  ukuran: string;
  kategori: "reg" | "sea" | "ord" | string;
  avg_per_bulan: number;
  sales_kategori: "small" | "medium" | "large" | "xlarge" | null;
  is_pareto: boolean;
  pareto_group: "pendek" | "panjang" | "polo" | "top10_global" | null;
  data_source: "pareto" | "pareto_small" | "toko_baru" | "tahun_lalu" | "fallback_5bln" | "histori";
  buffer: number;
  min: number;
  max: number;
  rop: number;
  real_stok: number;
  spk_beredar?: number;
}

interface SesionalItem {
  kode: string;
  nama: string;
  sales_kategori: "small" | "medium" | "large" | "xlarge" | null;
}

interface StokCabangItem {
  kode_cabang: string;
  nama_cabang: string;
  stok: number;
}

interface SpkDetail {
  spk_nomor: string;
  spk_nama: string;
  spkd_qtyorder: number;
  spk_tanggal: string;
  spk_dateline: string;
}

type StockStatusType = "OVERSTOCK" | "RESTOCK!" | "KURANG" | "OK";

const toast = useToast();
const authStore = useAuthStore();

// --- STATE CABANG ---
interface CabangList {
  kode: string;
  nama: string;
}
const cabangList = ref<CabangList[]>([]);
const selectedCabang = ref(authStore.user?.cabang || "");
const periodeOptions = ref<string[]>([]);
const selectedPeriode = ref<string | null>(null);
const isExportingAll = ref(false);

// --- STATE DIALOG ---
const isSettingOpen = ref(false);
const isInfoOpen = ref(false);
const isConfigSaving = ref(false);

const settings = ref({
  leadTime: 7,
  threshold: 20,
  weightTerkini: 65,
  sfReg: 1.5,
  alReg: 10,
  sfSea: 2.0,
  alSea: 20,
  sfOrd: 1.0,
  alOrd: 5,
});

// --- STATE FILTER & PAGINATION ---
const searchInput = ref("");
const debouncedSearch = ref("");
let searchTimeout: ReturnType<typeof setTimeout>;

watch(searchInput, (newVal) => {
  clearTimeout(searchTimeout);
  searchTimeout = setTimeout(() => {
    debouncedSearch.value = newVal;
    page.value = 1;
  }, 300);
});

const filterSize = ref("Semua");
const filterGrp = ref("Semua");
const filterSalesKtg = ref("Semua");
const filterStatus = ref<"Semua" | StockStatusType>("Semua");
const page = ref(1);
const itemsPerPage = ref(50);

const tableContainerRef = ref<HTMLElement | null>(null);

// --- STATE DATA ---
const isLoading = ref(false);
const isSaving = ref(false);
const rawData = ref<BufferItem[]>([]);
const selected = ref<BufferItem[]>([]);

// --- LOGIC RESIZE COLUMN ---
const resizingColumn = ref<DataTableHeader | null>(null);
const startX = ref(0);
const startWidth = ref(0);

const onResizeStart = (e: MouseEvent, column: DataTableHeader) => {
  e.preventDefault();
  e.stopPropagation();
  resizingColumn.value = column;
  startX.value = e.pageX;
  startWidth.value = typeof column.width === "number" ? column.width : 100;
  document.addEventListener("mousemove", onResizeMove);
  document.addEventListener("mouseup", onResizeEnd);
  document.body.style.cursor = "col-resize";
};

const onResizeMove = (e: MouseEvent) => {
  if (!resizingColumn.value) return;
  const diff = e.pageX - startX.value;
  resizingColumn.value.width = Math.max(50, startWidth.value + diff);
};

const onResizeEnd = () => {
  resizingColumn.value = null;
  document.removeEventListener("mousemove", onResizeMove);
  document.removeEventListener("mouseup", onResizeEnd);
  document.body.style.cursor = "";
};

// --- HELPER STATUS STOK ---
const getStockStatus = (item: BufferItem): StockStatusType => {
  const real = Number(item.real_stok || 0);
  if (real > item.max) return "OVERSTOCK";
  if (item.rop !== undefined && real <= item.rop) return "RESTOCK!";
  if (real < item.min) return "KURANG";
  return "OK";
};

// --- STOK PER CABANG ---
const isStokCabangDialogVisible = ref(false);
const selectedItemStokCabang = ref<BufferItem | null>(null);
const stokPerCabang = ref<StokCabangItem[]>([]);
const isLoadingStokCabang = ref(false);

// --- SESIONAL ---
const isSesionalDialogOpen = ref(false);
const isExporting = ref(false);
const sesionalItems = ref<SesionalItem[]>([]);
const isSavingSesional = ref(false);
const sesionalPage = ref(1);
const sesionalItemsPerPage = ref(20);
const sesionalSearch = ref("");

const filteredSesionalItems = computed(() => {
  const q = sesionalSearch.value.trim().toLowerCase();
  if (!q) return sesionalItems.value;
  return sesionalItems.value.filter(
    (i) => i.nama.toLowerCase().includes(q) || i.kode.toLowerCase().includes(q)
  );
});

const paginatedSesionalItems = computed(() => {
  const start = (sesionalPage.value - 1) * sesionalItemsPerPage.value;
  return filteredSesionalItems.value.slice(start, start + sesionalItemsPerPage.value);
});

const sesionalTotalPages = computed(() =>
  Math.ceil(filteredSesionalItems.value.length / sesionalItemsPerPage.value)
);

watch(sesionalSearch, () => {
  sesionalPage.value = 1;
});

const kategoriOptions = [
  { title: "Small", value: "small" },
  { title: "Medium", value: "medium" },
  { title: "Large", value: "large" },
  { title: "X Large", value: "xlarge" },
];

// --- DETAIL SPK PER SIZE ---
const isSpkDetailOpen = ref(false);
const isLoadingSpk = ref(false);
const detailSpkList = ref<SpkDetail[]>([]);
const selectedItemSpk = ref<BufferItem | null>(null);

const openDetailSpk = async (item: BufferItem) => {
  selectedItemSpk.value = item;
  isSpkDetailOpen.value = true;
  isLoadingSpk.value = true;
  detailSpkList.value = [];
  try {
    const res = await api.get("/buffer-panel/detail-spk", {
      params: { kode: item.kode, ukuran: item.ukuran },
    });
    detailSpkList.value = res.data;
  } catch {
    toast.error("Gagal memuat detail SPK.");
  } finally {
    isLoadingSpk.value = false;
  }
};

// --- FETCH & SAVE CONFIG CABANG ---
const fetchConfig = async () => {
  try {
    const res = await api.get("/buffer-panel/config", {
      params: { cabang: selectedCabang.value },
    });
    if (res.data) {
      settings.value = {
        leadTime: res.data.bfc_lead_time ?? 7,
        threshold: res.data.bfc_threshold ?? 20,
        weightTerkini: res.data.bfc_weight_terkini ?? 65,
        sfReg: Number(res.data.bfc_sf_reg) || 1.5,
        alReg: res.data.bfc_al_reg ?? 10,
        sfSea: Number(res.data.bfc_sf_sea) || 2.0,
        alSea: res.data.bfc_al_sea ?? 20,
        sfOrd: Number(res.data.bfc_sf_ord) || 1.0,
        alOrd: res.data.bfc_al_ord ?? 5,
      };
    }
  } catch (error) {
    console.error("Gagal load config cabang", error);
  }
};

const fetchPeriodeOptions = async () => {
  try {
    const res = await api.get("/buffer-panel/periode-options");
    periodeOptions.value = res.data;
  } catch {
    toast.error("Gagal memuat daftar periode.");
  }
};

const saveBranchConfig = async () => {
  isConfigSaving.value = true;
  try {
    await api.post("/buffer-panel/config", {
      cabang: selectedCabang.value,
      ...settings.value,
    });
    toast.success("Parameter/Resep Cabang berhasil disimpan.");
    isSettingOpen.value = false;
  } catch {
    toast.error("Gagal menyimpan parameter cabang.");
  } finally {
    isConfigSaving.value = false;
  }
};

// --- FETCH CABANG & DATA PREVIEW ---
const fetchCabangList = async () => {
  try {
    const response = await api.get("/buffer-panel/cabang");
    cabangList.value = response.data;

    if (authStore.user?.cabang !== "KDC" && cabangList.value.length > 0) {
      selectedCabang.value = authStore.user?.cabang || "";
    } else if (authStore.user?.cabang === "KDC" && cabangList.value.length > 0) {
      selectedCabang.value = "KDC";
    }
  } catch {
    toast.error("Gagal memuat daftar cabang.");
  }
};

const fetchPreviewData = async () => {
  isLoading.value = true;
  try {
    const response = await api.get("/buffer-panel/preview", {
      params: { cabang: selectedCabang.value, periode: selectedPeriode.value },
    });
    rawData.value = response.data;
  } catch {
    toast.error("Gagal memuat data preview dari server.");
  } finally {
    isLoading.value = false;
  }
};

// --- FETCH STOK PER CABANG ---
const openStokCabang = async (item: BufferItem) => {
  selectedItemStokCabang.value = item;
  isStokCabangDialogVisible.value = true;
  isLoadingStokCabang.value = true;
  stokPerCabang.value = [];
  try {
    const res = await api.get("/buffer-panel/stok-per-cabang", {
      params: { kode: item.kode, ukuran: item.ukuran },
    });
    stokPerCabang.value = res.data;
  } catch {
    toast.error("Gagal memuat stok per cabang.");
  } finally {
    isLoadingStokCabang.value = false;
  }
};

// --- SESIONAL FETCH & SAVE ---
const fetchSesionalItems = async () => {
  try {
    const res = await api.get("/buffer-panel/sesional", {
      params: { cabang: selectedCabang.value },
    });
    sesionalItems.value = res.data;
  } catch {
    toast.error("Gagal memuat barang sesional.");
  }
};

const saveSesional = async () => {
  const toSave = sesionalItems.value.filter((i) => i.sales_kategori !== null);

  if (toSave.length === 0) {
    return toast.warning("Belum ada barang yang di-set kategorinya.");
  }

  isSavingSesional.value = true;
  try {
    await api.post("/buffer-panel/sesional", {
      cabang: selectedCabang.value,
      items: toSave,
    });
    toast.success(`${toSave.length} barang sesional berhasil disimpan.`);
    isSesionalDialogOpen.value = false;
  } catch {
    toast.error("Gagal menyimpan kategori sesional.");
  } finally {
    isSavingSesional.value = false;
  }
};

// --- SORTING & FILTERING ---
const sizeOrder: Record<string, number> = {
  S: 1,
  M: 2,
  L: 3,
  XL: 4,
  "2XL": 5,
  "3XL": 6,
  "4XL": 7,
  "5XL": 8,
};

const processedData = computed(() => {
  return [...rawData.value].sort((a, b) => {
    if (a.nama < b.nama) return -1;
    if (a.nama > b.nama) return 1;
    const orderA = sizeOrder[a.ukuran] || 99;
    const orderB = sizeOrder[b.ukuran] || 99;
    return orderA - orderB;
  });
});

// Summary ringkasan status stok (berdasarkan data sebelum filter status agar klik kartu tetap akurat)
const baseFilteredData = computed(() => {
  const q = debouncedSearch.value.trim().toLowerCase();

  return processedData.value.filter((p) => {
    const matchSize = filterSize.value === "Semua" || p.ukuran === filterSize.value;
    const matchGrp = filterGrp.value === "Semua" || p.kategori === filterGrp.value;
    const matchSalesKtg =
      filterSalesKtg.value === "Semua" ||
      (filterSalesKtg.value === "pareto" ? p.is_pareto : p.sales_kategori === filterSalesKtg.value);

    if (!matchSize || !matchGrp || !matchSalesKtg) return false;
    if (!q) return true;

    return (
      String(p.nama || "")
        .toLowerCase()
        .includes(q) ||
      String(p.kode || "")
        .toLowerCase()
        .includes(q)
    );
  });
});

const statusCounts = computed(() => {
  const counts = { "RESTOCK!": 0, KURANG: 0, OVERSTOCK: 0, OK: 0 };
  for (const item of baseFilteredData.value) {
    if (item.real_stok === null || item.real_stok === undefined) continue;
    counts[getStockStatus(item)]++;
  }
  return counts;
});

const filteredData = computed(() => {
  if (filterStatus.value === "Semua") return baseFilteredData.value;
  return baseFilteredData.value.filter((p) => getStockStatus(p) === filterStatus.value);
});

const hasActiveFilter = computed(
  () =>
    debouncedSearch.value !== "" ||
    filterSize.value !== "Semua" ||
    filterGrp.value !== "Semua" ||
    filterSalesKtg.value !== "Semua" ||
    filterStatus.value !== "Semua"
);

const resetAllFilters = () => {
  clearSearch();
  filterSize.value = "Semua";
  filterGrp.value = "Semua";
  filterSalesKtg.value = "Semua";
  filterStatus.value = "Semua";
  page.value = 1;
};

const paginatedData = computed(() => {
  const start = (page.value - 1) * itemsPerPage.value;
  const end = start + itemsPerPage.value;
  return filteredData.value.slice(start, end);
});

const totalPages = computed(() =>
  Math.max(1, Math.ceil(filteredData.value.length / itemsPerPage.value))
);

// --- TOTALS ---
const totals = computed(() => {
  return filteredData.value.reduce(
    (acc, p) => {
      acc.avg += Number(p.avg_per_bulan) || 0;
      acc.buf += Number(p.buffer) || 0;
      acc.min += Number(p.min) || 0;
      acc.max += Number(p.max) || 0;
      acc.rop += Number(p.rop) || 0;
      acc.real += Number(p.real_stok) || 0;
      acc.spk += Number(p.spk_beredar) || 0;
      return acc;
    },
    { avg: 0, buf: 0, min: 0, max: 0, rop: 0, real: 0, spk: 0 }
  );
});

const isVirtualCabang = computed(
  () => selectedCabang.value === "KPR" || selectedCabang.value === "TOKO_BARU"
);
const isHistoricalMode = computed(() => !!selectedPeriode.value);

const modeBannerMessage = computed(() => {
  if (isHistoricalMode.value) {
    return `Mode Histori (${selectedPeriode.value}) — Data arsip bersifat read-only dan tidak dapat diterapkan ulang ke toko.`;
  }
  if (selectedCabang.value === "KPR") {
    return "Cabang KPR bersifat virtual — Demand KPR otomatis terakumulasi ke dalam perhitungan Buffer KDC Pusat.";
  }
  if (selectedCabang.value === "TOKO_BARU") {
    return "Mode Simulasi Toko Baru — Menampilkan estimasi buffer awal sebelum toko beroperasi secara fisik.";
  }
  return "";
});

// --- SAVE FINAL KE DATABASE TOKO ---
const saveFinalBuffer = async () => {
  if (filteredData.value.length === 0) return toast.warning("Tidak ada data untuk disimpan.");

  isSaving.value = true;
  try {
    const payload = filteredData.value.map((p) => ({
      kode: p.kode,
      ukuran: p.ukuran,
      min: p.min,
      max: p.max,
    }));

    const response = await api.post("/buffer-panel/save", {
      cabang: selectedCabang.value,
      items: payload,
    });
    toast.success(response.data?.message || "Buffer berhasil diterapkan ke database Toko!");
    await fetchPreviewData();
  } catch (error: unknown) {
    const err = error as AxiosError<{ message?: string }>;
    toast.error(err.response?.data?.message || "Gagal menerapkan buffer.");
  } finally {
    isSaving.value = false;
  }
};

const headers = computed<DataTableHeader[]>(() => {
  const baseHeaders: DataTableHeader[] = [
    { title: "KODE", key: "kode", width: 125, fixed: true },
    { title: "NAMA BARANG", key: "nama", width: 310 },
    { title: "SIZE", key: "ukuran", width: 70, align: "center" },
    { title: "KATEGORI", key: "kategori", width: 95, align: "center" },
  ];

  if (selectedCabang.value !== "KDC") {
    baseHeaders.push(
      { title: "AVG/BULAN", key: "avg_per_bulan", width: 105, align: "end" },
      { title: "KTG SALES", key: "sales_kategori", width: 105, align: "center" },
      { title: "PARETO", key: "is_pareto", width: 85, align: "center" },
      { title: "SUMBER DATA", key: "data_source", width: 115, align: "center" }
    );
  }

  baseHeaders.push(
    { title: "BUFFER / MIN", key: "min", width: 105, align: "end" },
    { title: "MAX", key: "max", width: 85, align: "end" }
  );

  if (selectedCabang.value !== "KDC") {
    baseHeaders.push({ title: "ROP", key: "rop", width: 75, align: "end" });
  }

  baseHeaders.push({ title: "STOK AKTUAL", key: "real_stok", width: 120, align: "end" });

  if (selectedCabang.value === "KDC") {
    baseHeaders.push({ title: "SPK BEREDAR", key: "spk_beredar", width: 110, align: "end" });
  }

  return baseHeaders;
});

const openSesionalDialog = async () => {
  sesionalPage.value = 1;
  sesionalSearch.value = "";

  if (!selectedCabang.value) {
    toast.warning("Pilih cabang terlebih dahulu.");
    return;
  }

  await fetchSesionalItems();
  isSesionalDialogOpen.value = true;
};

// --- EXPORT ---
const exportBuffer = async () => {
  if (filteredData.value.length === 0) return toast.warning("Tidak ada data untuk diekspor.");
  isExporting.value = true;
  toast.info("Menyiapkan file export...");

  try {
    const ExcelJS = (await import("exceljs")).default;
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Buffer Stok");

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

    interface ExcelColumn {
      header: string;
      key: string;
      width: number;
      align: "left" | "center" | "right";
      fmt?: string;
    }

    const cols: ExcelColumn[] = [
      { header: "Kode", key: "kode", width: 16, align: "left" },
      { header: "Nama Barang", key: "nama", width: 40, align: "left" },
      { header: "Size", key: "ukuran", width: 8, align: "center" },
    ];

    if (selectedCabang.value !== "KDC") {
      cols.push(
        { header: "Avg/Bulan", key: "avg_per_bulan", width: 12, align: "right" },
        { header: "Ktg Sales", key: "sales_kategori", width: 12, align: "center" },
        { header: "Pareto", key: "pareto_group", width: 10, align: "center" },
        { header: "Sumber Data", key: "data_source", width: 14, align: "center" }
      );
    }

    cols.push(
      { header: "Buffer/MIN", key: "min", width: 12, align: "right", fmt: "#,##0" },
      { header: "MAX", key: "max", width: 12, align: "right", fmt: "#,##0" }
    );

    if (selectedCabang.value !== "KDC") {
      cols.push({ header: "ROP", key: "rop", width: 10, align: "right", fmt: "#,##0" });
    }

    cols.push({ header: "Stok Aktual", key: "real_stok", width: 13, align: "right", fmt: "#,##0" });

    if (selectedCabang.value === "KDC") {
      cols.push({
        header: "SPK Beredar",
        key: "spk_beredar",
        width: 13,
        align: "right",
        fmt: "#,##0",
      });
    }

    cols.push({ header: "Status", key: "_status", width: 12, align: "center" });

    sheet.columns = cols.map((c) => ({ width: c.width }));

    // Header row bertema Kaosan Crimson
    const headerRow = sheet.addRow(cols.map((c) => c.header));
    headerRow.height = 24;
    headerRow.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFB71C1C" } };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.border = borderThin;
    });

    const ktgBg: Record<string, string> = {
      small: "FFFFEBEE",
      medium: "FFFFF9C4",
      large: "FFF1F8E9",
      xlarge: "FFE8F5E9",
    };

    filteredData.value.forEach((item) => {
      const status = getStockStatus(item);

      const statusColor =
        status === "OVERSTOCK"
          ? "FFE65100"
          : status === "RESTOCK!"
          ? "FFC62828"
          : status === "KURANG"
          ? "FFF9A825"
          : "FF2E7D32";

      const values = cols.map((c) => {
        if (c.key === "_status") return status;
        if (c.key === "pareto_group") return item.pareto_group ?? "—";
        if (c.key === "sales_kategori") return item.sales_kategori ?? "pareto";
        if (c.key === "data_source") {
          return item.data_source === "pareto"
            ? "Pareto+20%"
            : item.data_source === "pareto_small"
            ? "Pareto→Small"
            : item.data_source === "toko_baru"
            ? "Toko Baru"
            : item.data_source === "fallback_5bln"
            ? "5Bln Terakhir"
            : "Thn Lalu";
        }
        return (item[c.key as keyof BufferItem] as string | number) ?? "";
      });

      const row = sheet.addRow(values);
      const bg = item.is_pareto ? "FFF3E5F5" : ktgBg[item.sales_kategori ?? "small"] ?? "FFFAFAFA";

      row.eachCell({ includeEmpty: true }, (cell, colNum) => {
        cell.border = borderThin;
        cell.alignment = { horizontal: cols[colNum - 1]?.align ?? "left", vertical: "middle" };
        if (cols[colNum - 1]?.fmt) cell.numFmt = cols[colNum - 1].fmt!;
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bg } };

        if (cols[colNum - 1]?.key === "_status") {
          cell.font = { bold: true, color: { argb: statusColor } };
        }
        if (cols[colNum - 1]?.key === "pareto_group" && item.is_pareto) {
          cell.font = { bold: true, color: { argb: "FF7B1FA2" } };
        }
      });
    });

    const totalRowNum = sheet.rowCount + 1;
    const totalValues = cols.map((c, i) => {
      if (i === 0) return "GRAND TOTAL :";
      if (c.key === "min") return filteredData.value.reduce((s, r) => s + r.min, 0);
      if (c.key === "max") return filteredData.value.reduce((s, r) => s + r.max, 0);
      if (c.key === "rop") return filteredData.value.reduce((s, r) => s + r.rop, 0);
      if (c.key === "real_stok") return filteredData.value.reduce((s, r) => s + r.real_stok, 0);
      if (c.key === "spk_beredar")
        return filteredData.value.reduce((s, r) => s + (r.spk_beredar || 0), 0);
      return "";
    });
    const totalRow = sheet.addRow(totalValues);
    const mergeEndCol = selectedCabang.value === "KDC" ? "C" : "G";
    sheet.mergeCells(`A${totalRowNum}:${mergeEndCol}${totalRowNum}`);
    totalRow.height = 22;
    totalRow.eachCell({ includeEmpty: true }, (cell, colNum) => {
      cell.font = { bold: true, color: { argb: "FFB71C1C" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFEBEE" } };
      cell.border = borderMedium;
      cell.alignment = { horizontal: cols[colNum - 1]?.align ?? "right", vertical: "middle" };
      if (cols[colNum - 1]?.fmt) cell.numFmt = cols[colNum - 1].fmt!;
    });

    sheet.views = [{ state: "frozen", xSplit: 0, ySplit: 1 }];

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `BufferStok_${selectedCabang.value}_${new Date().toISOString().slice(0, 7)}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Export berhasil.");
  } catch (error) {
    console.error(error);
    toast.error("Gagal mengekspor data.");
  } finally {
    isExporting.value = false;
  }
};

const exportAllStores = async () => {
  isExportingAll.value = true;
  toast.info("Mengambil data semua toko... Mohon tunggu sebentar.");

  try {
    const res = await api.get("/buffer-panel/export-all", {
      params: { periode: selectedPeriode.value },
    });
    const allData: { kode_cabang: string; nama_cabang: string; items: BufferItem[] }[] = res.data;

    const ExcelJS = (await import("exceljs")).default;
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Buffer Semua Toko");

    const borderThin: Partial<ExcelJS.Borders> = {
      top: { style: "thin" },
      left: { style: "thin" },
      bottom: { style: "thin" },
      right: { style: "thin" },
    };

    const cols = [
      { header: "Kode Cabang", key: "kode_cabang", width: 14, align: "center" as const },
      { header: "Nama Store", key: "nama_cabang", width: 24, align: "left" as const },
      { header: "Kode", key: "kode", width: 16, align: "left" as const },
      { header: "Nama Barang", key: "nama", width: 40, align: "left" as const },
      { header: "Size", key: "ukuran", width: 8, align: "center" as const },
      { header: "Avg/Bulan", key: "avg_per_bulan", width: 12, fmt: "#,##0.0" },
      { header: "Buffer/MIN", key: "min", width: 12, align: "right" as const, fmt: "#,##0" },
      { header: "MAX", key: "max", width: 12, align: "right" as const, fmt: "#,##0" },
      { header: "Stok Aktual", key: "real_stok", width: 13, align: "right" as const, fmt: "#,##0" },
    ];

    sheet.columns = cols.map((c) => ({ width: c.width }));

    const headerRow = sheet.addRow(cols.map((c) => c.header));
    headerRow.height = 24;
    headerRow.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFB71C1C" } };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.border = borderThin;
    });

    let toggle = false;
    for (const cab of allData) {
      const bg = toggle ? "FFFFF5F5" : "FFFFFFFF";
      toggle = !toggle;

      if (cab.items.length === 0) continue;

      cab.items.forEach((item) => {
        const row = sheet.addRow(
          cols.map((c) => {
            if (c.key === "kode_cabang") return cab.kode_cabang;
            if (c.key === "nama_cabang") return cab.nama_cabang;

            const val = item[c.key as keyof BufferItem];
            if (c.key === "avg_per_bulan") {
              return val !== null && val !== undefined ? val : "-";
            }
            return (val ?? "") as string | number;
          })
        );
        row.eachCell({ includeEmpty: true }, (cell, colNum) => {
          cell.border = borderThin;
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bg } };
          if (cols[colNum - 1]?.fmt && typeof cell.value === "number")
            cell.numFmt = cols[colNum - 1].fmt!;
        });
      });
    }

    sheet.views = [{ state: "frozen", xSplit: 0, ySplit: 1 }];
    sheet.autoFilter = { from: "A1", to: "I1" };

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const periodeLabel = selectedPeriode.value || "Live";
    a.download = `BufferStok_SemuaToko_${periodeLabel}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Export semua toko berhasil.");
  } catch (error) {
    console.error(error);
    toast.error("Gagal mengekspor data semua toko.");
  } finally {
    isExportingAll.value = false;
  }
};

// Flag agar onMounted tidak memicu double-fetch lewat watch(selectedCabang)
const isInitialized = ref(false);

onMounted(async () => {
  await fetchCabangList();
  await Promise.all([fetchConfig(), fetchPeriodeOptions(), fetchPreviewData()]);
  isInitialized.value = true;
});

const clearSearch = () => {
  clearTimeout(searchTimeout);
  searchInput.value = "";
  debouncedSearch.value = "";
};

watch([filterGrp, filterSize, filterSalesKtg, filterStatus], () => {
  page.value = 1;
});

watch(selectedCabang, async () => {
  if (!isInitialized.value) return;
  clearSearch();
  filterStatus.value = "Semua";
  page.value = 1;
  await fetchConfig();
  fetchPreviewData();
});

watch(selectedPeriode, () => {
  if (!isInitialized.value) return;
  filterStatus.value = "Semua";
  page.value = 1;
  fetchPreviewData();
});

watch([page, itemsPerPage], () => {
  if (tableContainerRef.value) {
    tableContainerRef.value.scrollTop = 0;
  }
});
</script>

<template>
  <PageLayout title="Panel Setting Buffer" icon="mdi-database-sync-outline" desktop-mode>
    <template #header-actions>
      <v-btn
        color="grey-darken-3"
        prepend-icon="mdi-book-open-variant"
        size="small"
        variant="tonal"
        class="text-none font-weight-bold"
        @click="isInfoOpen = true"
      >
        Panduan Buffer
      </v-btn>

      <v-btn
        color="red-darken-2"
        prepend-icon="mdi-weather-sunset-up"
        size="small"
        variant="tonal"
        class="text-none font-weight-bold"
        @click="openSesionalDialog"
      >
        Setting Sesional
      </v-btn>

      <v-btn
        color="green-darken-3"
        prepend-icon="mdi-file-excel"
        size="small"
        variant="tonal"
        class="text-none font-weight-bold"
        :loading="isExporting"
        @click="exportBuffer"
      >
        Export
      </v-btn>

      <v-btn
        color="deep-orange-darken-3"
        prepend-icon="mdi-database-export"
        size="small"
        variant="tonal"
        class="text-none font-weight-bold"
        :loading="isExportingAll"
        @click="exportAllStores"
      >
        Export Semua Toko
      </v-btn>

      <v-btn
        color="red-darken-3"
        prepend-icon="mdi-content-save-check"
        size="small"
        variant="flat"
        class="text-none font-weight-bold px-3 kaosan-primary-btn"
        :loading="isSaving"
        :disabled="isVirtualCabang || isHistoricalMode"
        @click="saveFinalBuffer"
      >
        Terapkan ke Toko
      </v-btn>
    </template>

    <div class="browse-content kaosan-theme">
      <!-- Filter Bar Utama -->
      <div class="filter-section buffer-filter-section">
        <div class="d-flex align-center ga-1 flex-shrink-0">
          <v-icon size="15" color="red-darken-3">mdi-store-marker</v-icon>
          <span class="filter-label">Cabang:</span>
          <v-select
            v-model="selectedCabang"
            :items="cabangList"
            item-title="nama"
            item-value="kode"
            density="compact"
            hide-details
            variant="outlined"
            color="red-darken-3"
            class="cabang-select"
          />
        </div>

        <v-select
          v-model="selectedPeriode"
          :items="[
            { title: '🔴 Live (Saat Ini)', value: null },
            ...periodeOptions.map((p) => ({ title: `📅 ${p}`, value: p })),
          ]"
          item-title="title"
          item-value="value"
          density="compact"
          hide-details
          variant="outlined"
          color="red-darken-3"
          style="width: 155px; flex-shrink: 0"
        />

        <v-text-field
          v-model="searchInput"
          prepend-inner-icon="mdi-magnify"
          placeholder="Cari Kode / Nama Barang..."
          density="compact"
          variant="outlined"
          color="red-darken-3"
          hide-details
          clearable
          class="search-field"
          @click:clear="clearSearch"
        />

        <v-select
          v-model="filterSize"
          :items="['Semua', 'S', 'M', 'L', 'XL', '2XL', '3XL']"
          density="compact"
          hide-details
          variant="outlined"
          color="red-darken-3"
          prefix="Size:"
          style="width: 115px; flex-shrink: 0"
        />

        <v-select
          v-model="filterGrp"
          :items="[
            { title: 'Semua Grup', value: 'Semua' },
            { title: 'Reguler', value: 'reg' },
            { title: 'Sesional', value: 'sea' },
            { title: 'Pesanan', value: 'ord' },
          ]"
          item-title="title"
          item-value="value"
          density="compact"
          hide-details
          variant="outlined"
          color="red-darken-3"
          class="kategori-select"
        />

        <v-select
          v-if="selectedCabang !== 'KDC'"
          v-model="filterSalesKtg"
          :items="[
            { title: 'Semua Sales', value: 'Semua' },
            { title: '🔴 Small', value: 'small' },
            { title: '🟡 Medium', value: 'medium' },
            { title: '🟢 Large', value: 'large' },
            { title: '💚 X Large', value: 'xlarge' },
            { title: '🟣 Pareto', value: 'pareto' },
          ]"
          item-title="title"
          item-value="value"
          density="compact"
          hide-details
          variant="outlined"
          color="red-darken-3"
          style="width: 145px; flex-shrink: 0"
        />

        <v-btn
          v-if="hasActiveFilter"
          size="x-small"
          color="red-darken-3"
          variant="tonal"
          prepend-icon="mdi-filter-off"
          class="text-none font-weight-bold flex-shrink-0"
          style="height: 30px"
          @click="resetAllFilters"
        >
          Reset
        </v-btn>

        <v-spacer />

        <v-chip
          color="red-darken-3"
          size="small"
          variant="flat"
          class="font-weight-bold flex-shrink-0"
        >
          {{ filteredData.length.toLocaleString("id-ID") }} SKU
        </v-chip>
      </div>

      <!-- Banner Peringatan Kontekstual (Histori / KPR / Simulasi Toko Baru) -->
      <div v-if="modeBannerMessage" class="kaosan-mode-banner">
        <v-icon size="15" color="red-darken-3">mdi-information-outline</v-icon>
        <span>{{ modeBannerMessage }}</span>
      </div>

      <!-- Strip Ringkasan Status Stok Interaktif -->
      <div v-if="!isHistoricalMode && !isVirtualCabang" class="status-kpi-strip">
        <button
          type="button"
          class="kpi-pill"
          :class="{ active: filterStatus === 'Semua' }"
          @click="filterStatus = 'Semua'"
        >
          <span class="kpi-dot bg-grey-darken-2"></span>
          <span>Semua</span>
          <strong>{{ baseFilteredData.length }}</strong>
        </button>

        <button
          type="button"
          class="kpi-pill kpi-restock"
          :class="{ active: filterStatus === 'RESTOCK!' }"
          @click="filterStatus = filterStatus === 'RESTOCK!' ? 'Semua' : 'RESTOCK!'"
        >
          <span class="kpi-dot bg-red-darken-2"></span>
          <span>Restock!</span>
          <strong>{{ statusCounts["RESTOCK!"] }}</strong>
        </button>

        <button
          type="button"
          class="kpi-pill kpi-kurang"
          :class="{ active: filterStatus === 'KURANG' }"
          @click="filterStatus = filterStatus === 'KURANG' ? 'Semua' : 'KURANG'"
        >
          <span class="kpi-dot bg-amber-darken-3"></span>
          <span>Kurang</span>
          <strong>{{ statusCounts["KURANG"] }}</strong>
        </button>

        <button
          type="button"
          class="kpi-pill kpi-overstock"
          :class="{ active: filterStatus === 'OVERSTOCK' }"
          @click="filterStatus = filterStatus === 'OVERSTOCK' ? 'Semua' : 'OVERSTOCK'"
        >
          <span class="kpi-dot bg-orange-darken-3"></span>
          <span>Overstock</span>
          <strong>{{ statusCounts["OVERSTOCK"] }}</strong>
        </button>

        <button
          type="button"
          class="kpi-pill kpi-ok"
          :class="{ active: filterStatus === 'OK' }"
          @click="filterStatus = filterStatus === 'OK' ? 'Semua' : 'OK'"
        >
          <span class="kpi-dot bg-green-darken-2"></span>
          <span>Aman (OK)</span>
          <strong>{{ statusCounts["OK"] }}</strong>
        </button>

        <v-spacer />

        <div class="d-none d-md-flex align-center ga-3 text-caption text-medium-emphasis">
          <span>
            Total MIN:
            <strong class="text-red-darken-3">{{ totals.min.toLocaleString("id-ID") }}</strong>
          </span>
          <span>•</span>
          <span>
            Total MAX:
            <strong class="text-green-darken-3">{{ totals.max.toLocaleString("id-ID") }}</strong>
          </span>
          <span>•</span>
          <span>
            Stok Aktual:
            <strong class="text-grey-darken-4">{{ totals.real.toLocaleString("id-ID") }}</strong>
          </span>
        </div>
      </div>

      <!-- Tabel Utama -->
      <div class="table-container">
        <div class="table-scroll-area" ref="tableContainerRef">
          <AppDataTable
            :key="`table-${page}-${itemsPerPage}-${selectedCabang}-${filterGrp}-${filterStatus}-${debouncedSearch}`"
            v-model="selected"
            :headers="headers"
            :items="paginatedData"
            :loading="isLoading"
            :item-value="(item: BufferItem) => `${item.kode}||${item.ukuran}`"
            density="compact"
            class="desktop-table kaosan-red-table"
            fixed-header
            :items-per-page="Math.max(paginatedData.length, 1)"
            hide-default-footer
          >
            <template #headers="{ columns, isSorted, getSortIcon, toggleSort }">
              <tr>
                <template v-for="header in columns" :key="header.key">
                  <th
                    :style="{
                      width: header.width + 'px',
                      minWidth: header.width + 'px',
                      maxWidth: header.width + 'px',
                    }"
                    class="resizable-header"
                    :class="{
                      'text-center': header.align === 'center',
                      'text-end': header.align === 'end',
                    }"
                    @click="toggleSort(header)"
                  >
                    <div class="header-content">
                      <span>{{ header.title }}</span>
                      <v-icon v-if="isSorted(header)" size="small" class="ms-1">
                        {{ getSortIcon(header) }}
                      </v-icon>
                    </div>
                    <div
                      class="resizer"
                      @mousedown.stop="onResizeStart($event, header)"
                      @click.stop
                    ></div>
                  </th>
                </template>
              </tr>
            </template>

            <template #no-data>
              <div class="d-flex flex-column align-center justify-center py-10 text-center">
                <v-icon size="40" color="red-lighten-2" class="mb-2">
                  mdi-package-variant-closed-remove
                </v-icon>
                <div class="text-subtitle-2 font-weight-bold text-grey-darken-3">
                  Tidak ada SKU yang sesuai dengan filter
                </div>
                <div class="text-caption text-medium-emphasis mb-3">
                  Coba ubah kata kunci pencarian atau reset filter yang aktif.
                </div>
                <v-btn
                  v-if="hasActiveFilter"
                  size="small"
                  color="red-darken-3"
                  variant="tonal"
                  prepend-icon="mdi-filter-off"
                  class="text-none font-weight-bold"
                  @click="resetAllFilters"
                >
                  Reset Semua Filter
                </v-btn>
              </div>
            </template>

            <template #[`item.kode`]="{ item }">
              <span class="font-weight-bold text-grey-darken-4" style="font-family: monospace">
                {{ item.kode }}
              </span>
            </template>

            <template #[`item.ukuran`]="{ item }">
              <span class="size-badge">{{ item.ukuran }}</span>
            </template>

            <template #[`item.kategori`]="{ item }">
              <v-chip
                size="x-small"
                variant="tonal"
                :color="
                  item.kategori === 'reg'
                    ? 'red-darken-3'
                    : item.kategori === 'sea'
                    ? 'amber-darken-4'
                    : 'blue-grey-darken-2'
                "
                class="font-weight-bold"
              >
                {{
                  item.kategori === "reg"
                    ? "Reguler"
                    : item.kategori === "sea"
                    ? "Sesional"
                    : item.kategori === "ord"
                    ? "Pesanan"
                    : item.kategori
                }}
              </v-chip>
            </template>

            <template #[`item.avg_per_bulan`]="{ item }">
              <span class="font-weight-medium text-grey-darken-3">
                {{ item.avg_per_bulan !== null ? Number(item.avg_per_bulan).toFixed(1) : "—" }}
              </span>
            </template>

            <template #[`item.min`]="{ item }">
              <div
                class="font-weight-black py-1 px-2 rounded text-end"
                :class="
                  item.is_pareto
                    ? 'bg-purple-lighten-5 text-purple-darken-3'
                    : 'bg-red-lighten-5 text-red-darken-3'
                "
              >
                {{ Number(item.min).toLocaleString("id-ID") }}
              </div>
            </template>

            <template #[`item.max`]="{ item }">
              <div
                class="bg-green-lighten-5 text-green-darken-3 font-weight-black py-1 px-2 rounded text-end"
              >
                {{ Number(item.max).toLocaleString("id-ID") }}
              </div>
            </template>

            <template #[`item.rop`]="{ item }">
              <div
                class="bg-orange-lighten-5 text-orange-darken-4 font-weight-black py-1 px-2 rounded text-end"
              >
                {{ Number(item.rop).toLocaleString("id-ID") }}
              </div>
            </template>

            <template #[`item.sales_kategori`]="{ item }">
              <template v-if="item.is_pareto">
                <span style="font-size: 10px; font-weight: 800" class="text-purple-darken-2">
                  AVG+20%
                </span>
              </template>
              <v-chip
                v-else-if="item.sales_kategori"
                size="x-small"
                variant="flat"
                class="font-weight-bold text-uppercase"
                :color="
                  item.sales_kategori === 'xlarge'
                    ? 'green-darken-3'
                    : item.sales_kategori === 'large'
                    ? 'light-green-lighten-1'
                    : item.sales_kategori === 'medium'
                    ? 'amber-lighten-2'
                    : 'red-darken-1'
                "
                :style="
                  item.sales_kategori === 'medium'
                    ? 'color: #4e342e !important'
                    : item.sales_kategori === 'large'
                    ? 'color: #1b5e20 !important'
                    : ''
                "
              >
                {{ item.sales_kategori }}
              </v-chip>
              <span v-else class="text-medium-emphasis" style="font-size: 10px">—</span>
            </template>

            <template #[`item.is_pareto`]="{ item }">
              <v-chip
                v-if="item.is_pareto"
                size="x-small"
                variant="flat"
                class="font-weight-bold"
                :color="
                  item.pareto_group === 'pendek'
                    ? 'purple-darken-1'
                    : item.pareto_group === 'panjang'
                    ? 'deep-purple-darken-1'
                    : item.pareto_group === 'polo'
                    ? 'indigo-darken-1'
                    : 'purple-darken-2'
                "
              >
                {{
                  item.pareto_group === "pendek"
                    ? "▲ Pdek"
                    : item.pareto_group === "panjang"
                    ? "▼ Pjg"
                    : item.pareto_group === "polo"
                    ? "◆ Polo"
                    : "PARETO"
                }}
              </v-chip>
              <span v-else class="text-medium-emphasis" style="font-size: 11px">—</span>
            </template>

            <template #[`item.data_source`]="{ item }">
              <span
                style="font-size: 10px"
                :class="
                  item.data_source === 'pareto'
                    ? 'text-purple-darken-2 font-weight-bold'
                    : item.data_source === 'pareto_small'
                    ? 'text-purple'
                    : item.data_source === 'toko_baru'
                    ? 'text-grey-darken-1'
                    : item.data_source === 'fallback_5bln'
                    ? 'text-orange-darken-3 font-weight-medium'
                    : 'text-green-darken-2 font-weight-medium'
                "
              >
                {{
                  item.data_source === "pareto"
                    ? "Pareto+20%"
                    : item.data_source === "pareto_small"
                    ? "Pareto→Small"
                    : item.data_source === "toko_baru"
                    ? "Toko Baru"
                    : item.data_source === "fallback_5bln"
                    ? "5Bln Terakhir"
                    : item.data_source === "histori"
                    ? "Arsip Histori"
                    : "Thn Lalu"
                }}
              </span>
            </template>

            <template #[`item.real_stok`]="{ item }">
              <div v-if="item.real_stok !== null" class="d-flex flex-column align-end">
                <span class="font-weight-bold text-grey-darken-4">
                  {{ Number(item.real_stok).toLocaleString("id-ID") }}
                </span>
                <span
                  v-if="item.real_stok > item.max && selectedCabang === 'KDC'"
                  class="status-tag status-overstock clickable-link"
                  title="Klik untuk melihat sebaran stok di seluruh cabang"
                  @click="openStokCabang(item)"
                >
                  OVERSTOCK ↗
                </span>
                <span v-else-if="item.real_stok > item.max" class="status-tag status-overstock">
                  OVERSTOCK
                </span>
                <span
                  v-else-if="item.rop !== undefined && item.real_stok <= item.rop"
                  class="status-tag status-restock"
                >
                  RESTOCK!
                </span>
                <span v-else-if="item.real_stok < item.min" class="status-tag status-kurang">
                  KURANG
                </span>
                <span v-else class="status-tag status-ok">OK</span>
              </div>
              <span v-else class="text-medium-emphasis">—</span>
            </template>

            <template #[`item.spk_beredar`]="{ item }">
              <span
                v-if="(item.spk_beredar || 0) > 0"
                class="font-weight-bold text-red-darken-3 clickable-link"
                title="Klik untuk melihat daftar nomor SPK yang sedang berjalan"
                @click="openDetailSpk(item)"
              >
                {{ Number(item.spk_beredar).toLocaleString("id-ID") }} ↗
              </span>
              <span v-else class="text-medium-emphasis">0</span>
            </template>

            <template #[`body.append`]>
              <tr class="qty-footer-row" v-if="!isLoading && filteredData.length > 0">
                <td colspan="4" class="text-end font-weight-bold text-red-darken-4">
                  GRAND TOTAL ({{ filteredData.length.toLocaleString("id-ID") }} SKU):
                </td>

                <template v-if="selectedCabang !== 'KDC'">
                  <td class="text-end font-weight-bold text-grey-darken-4">
                    {{ Number(totals.avg).toFixed(1) }}
                  </td>
                  <td></td>
                  <td></td>
                  <td></td>
                </template>

                <td class="text-end font-weight-black text-red-darken-3">
                  {{ totals.min.toLocaleString("id-ID") }}
                </td>
                <td class="text-end font-weight-black text-green-darken-3">
                  {{ totals.max.toLocaleString("id-ID") }}
                </td>

                <td
                  v-if="selectedCabang !== 'KDC'"
                  class="text-end font-weight-black text-orange-darken-4"
                >
                  {{ totals.rop.toLocaleString("id-ID") }}
                </td>

                <td class="text-end font-weight-black text-grey-darken-4">
                  {{ totals.real.toLocaleString("id-ID") }}
                </td>

                <td
                  v-if="selectedCabang === 'KDC'"
                  class="text-end font-weight-black text-red-darken-3"
                >
                  {{ totals.spk.toLocaleString("id-ID") }}
                </td>
              </tr>
            </template>
          </AppDataTable>
        </div>

        <!-- Pagination manual sticky di bawah -->
        <div class="table-pagination">
          <span class="pg-info">
            <template v-if="filteredData.length > 0">
              Menampilkan {{ ((page - 1) * itemsPerPage + 1).toLocaleString("id-ID") }}–{{
                Math.min(page * itemsPerPage, filteredData.length).toLocaleString("id-ID")
              }}
              dari <strong>{{ filteredData.length.toLocaleString("id-ID") }}</strong> SKU
            </template>
            <template v-else>Menampilkan 0 SKU</template>
          </span>

          <div class="pg-buttons">
            <button class="pg-btn" :disabled="page === 1" @click="page = 1">
              <v-icon size="14">mdi-page-first</v-icon>
            </button>
            <button class="pg-btn" :disabled="page === 1" @click="page--">
              <v-icon size="14">mdi-chevron-left</v-icon>
            </button>
            <span class="pg-current">Hal. {{ page }} / {{ totalPages }}</span>
            <button class="pg-btn" :disabled="page >= totalPages" @click="page++">
              <v-icon size="14">mdi-chevron-right</v-icon>
            </button>
            <button class="pg-btn" :disabled="page >= totalPages" @click="page = totalPages">
              <v-icon size="14">mdi-page-last</v-icon>
            </button>
          </div>

          <div class="pg-perpage">
            <span class="filter-label">Tampilkan</span>
            <select class="pg-select" v-model.number="itemsPerPage" @change="page = 1">
              <option :value="50">50</option>
              <option :value="100">100</option>
              <option :value="200">200</option>
            </select>
            <span class="filter-label">baris</span>
          </div>
        </div>
      </div>
    </div>

    <!-- DIALOG PANDUAN BUFFER -->
    <v-dialog v-model="isInfoOpen" max-width="680px" scrollable>
      <v-card class="rounded-lg">
        <div class="kaosan-dialog-header">
          <div class="d-flex align-center ga-2">
            <v-icon size="16" color="white">mdi-book-open-variant</v-icon>
            <span class="text-caption font-weight-bold tracking-wide">
              PANDUAN SISTEM KALKULASI BUFFER STOK KAOSAN
            </span>
          </div>
          <v-btn
            icon="mdi-close"
            variant="text"
            size="small"
            color="white"
            @click="isInfoOpen = false"
          />
        </div>

        <v-card-text class="pa-4" style="font-size: 11px; line-height: 1.85">
          <div class="section-title text-red-darken-3">1. PERIODE REFERENSI PENJUALAN</div>
          <div class="section-body">
            Sistem mengambil data penjualan
            <strong>5 bulan mulai dari bulan berjalan di tahun lalu</strong>. Contoh: jika sekarang
            <strong>Mei 2026</strong>, maka data yang diambil adalah
            <strong>Mei – September 2025</strong>.
            <div class="info-box mt-2">
              <v-icon size="14" color="red-darken-3">mdi-calendar-sync</v-icon>
              <span>Periode ini otomatis bergeser setiap bulan mengikuti kalender berjalan.</span>
            </div>
          </div>

          <div class="section-title text-red-darken-3 mt-3">2. KONDISI TOKO &amp; SUMBER DATA</div>
          <div class="section-body">
            <table class="info-table">
              <thead>
                <tr>
                  <th>Kondisi Toko</th>
                  <th>Sumber Data</th>
                  <th>Label</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Toko baru, belum ada penjualan sama sekali</td>
                  <td>Tidak ada data → buffer <strong>Small</strong></td>
                  <td><span class="label-grey">Toko Baru</span></td>
                </tr>
                <tr>
                  <td>Toko sudah jalan tapi belum punya history tahun lalu</td>
                  <td>Penjualan <strong>5 bulan terakhir</strong></td>
                  <td><span class="label-orange">5Bln Terakhir</span></td>
                </tr>
                <tr>
                  <td>Toko normal dengan history tahun lalu</td>
                  <td>Penjualan <strong>5 bulan musiman tahun lalu</strong></td>
                  <td><span class="label-green">Thn Lalu</span></td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="section-title text-red-darken-3 mt-3">
            3. KATEGORI PENJUALAN → BUFFER STOK
          </div>
          <div class="section-body">
            Rata-rata penjualan per bulan per ukuran dikonversi ke kategori, lalu buffer diambil
            dari tabel berikut:
            <table class="info-table mt-2">
              <thead>
                <tr>
                  <th>Kategori</th>
                  <th>Avg/Bulan</th>
                  <th>S</th>
                  <th>M</th>
                  <th>L</th>
                  <th>XL</th>
                  <th>2XL</th>
                  <th>3XL</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><span class="label-red">Small</span></td>
                  <td>&lt; 10</td>
                  <td>10</td>
                  <td>10</td>
                  <td>20</td>
                  <td>20</td>
                  <td>5</td>
                  <td>5</td>
                </tr>
                <tr>
                  <td><span class="label-yellow">Medium</span></td>
                  <td>10 – &lt;15</td>
                  <td>15</td>
                  <td>15</td>
                  <td>30</td>
                  <td>30</td>
                  <td>10</td>
                  <td>10</td>
                </tr>
                <tr>
                  <td><span class="label-lightgreen">Large</span></td>
                  <td>15 – &lt;20</td>
                  <td>20</td>
                  <td>20</td>
                  <td>40</td>
                  <td>40</td>
                  <td>15</td>
                  <td>15</td>
                </tr>
                <tr>
                  <td><span class="label-green">X Large</span></td>
                  <td>≥ 20</td>
                  <td>30</td>
                  <td>30</td>
                  <td>60</td>
                  <td>60</td>
                  <td>20</td>
                  <td>20</td>
                </tr>
              </tbody>
            </table>
            <div class="info-box mt-2">
              <v-icon size="14" color="red-darken-3">mdi-calculator</v-icon>
              <span>
                <strong>MIN</strong> = Buffer &nbsp;|&nbsp; <strong>MAX</strong> = Buffer × 2
                &nbsp;|&nbsp; <strong>ROP</strong> = Buffer × 0.7 (titik alarm restock)
              </span>
            </div>
          </div>

          <div class="section-title text-purple-darken-2 mt-3">
            4. BARANG PARETO (PERHITUNGAN KHUSUS)
          </div>
          <div class="section-body">
            Barang pareto ditentukan dari <strong>top penjualan per jenis</strong> berdasarkan
            periode musiman tahun lalu:
            <table class="info-table mt-2">
              <thead>
                <tr>
                  <th>Grup Pareto</th>
                  <th>Kriteria Barang</th>
                  <th>Jumlah</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><span class="label-purple">Pendek</span></td>
                  <td>brg_lengan = PENDEK, brg_jeniskain COMBED 24S</td>
                  <td>Top 10</td>
                </tr>
                <tr>
                  <td><span class="label-deeppurple">Panjang</span></td>
                  <td>brg_lengan = PANJANG, brg_jeniskain COMBED 24S</td>
                  <td>Top 10</td>
                </tr>
                <tr>
                  <td><span class="label-indigo">Polo/Lacos</span></td>
                  <td>brg_jeniskaos = POLO/LACOS, brg_jeniskain CVC</td>
                  <td>Top 5</td>
                </tr>
              </tbody>
            </table>
            <div class="mt-2">
              <strong>Cara hitung buffer pareto:</strong>
              <code
                style="background: #f3e5f5; padding: 2px 6px; border-radius: 3px; font-size: 11px"
              >
                Buffer = Avg/Bulan (musiman) × 1.2, dibulatkan ke atas
              </code>
            </div>
            <div
              class="info-box mt-2"
              style="border-color: #ce93d8; background: #fce4ec; color: #6a1b9a"
            >
              <span>
                <strong>Pengecualian:</strong> Ukuran dengan avg/bulan &lt; 10 tetap menggunakan
                buffer tabel kategori <span class="label-red">Small</span>, meskipun kode barangnya
                masuk daftar pareto. Label sumber data akan tampil sebagai
                <span class="label-purple" style="font-size: 10px">Pareto→Small</span>.
              </span>
            </div>
          </div>

          <div class="section-title text-grey-darken-3 mt-3">5. INDIKATOR STATUS STOK AKTUAL</div>
          <div class="section-body">
            <table class="info-table">
              <tbody>
                <tr>
                  <td><span class="label-orange">OVERSTOCK</span></td>
                  <td>Stok Aktual &gt; MAX</td>
                </tr>
                <tr>
                  <td><span class="label-red">RESTOCK!</span></td>
                  <td>Stok Aktual ≤ ROP — segera ajukan pasokan ulang ke pusat</td>
                </tr>
                <tr>
                  <td><span class="label-yellow" style="color: #333">KURANG</span></td>
                  <td>Stok Aktual &lt; MIN tapi masih di atas ROP</td>
                </tr>
                <tr>
                  <td><span class="label-green">OK</span></td>
                  <td>Stok Aktual berada di antara MIN dan MAX</td>
                </tr>
              </tbody>
            </table>
          </div>
        </v-card-text>

        <v-card-actions class="pa-3 border-t bg-grey-lighten-5">
          <v-spacer />
          <v-btn
            color="red-darken-3"
            variant="flat"
            class="text-none font-weight-bold px-4"
            size="small"
            @click="isInfoOpen = false"
          >
            Saya Mengerti
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- DIALOG PARAMETER -->
    <v-dialog v-model="isSettingOpen" max-width="850px" persistent scrollable>
      <v-card class="rounded-lg">
        <v-toolbar color="red-darken-3" density="compact">
          <v-icon start class="ml-4">mdi-tune-vertical</v-icon>
          <v-toolbar-title class="text-subtitle-2 font-weight-bold">
            PARAMETER BUFFER — {{ selectedCabang }}
          </v-toolbar-title>
          <v-spacer />
          <v-btn icon="mdi-close" variant="text" @click="isSettingOpen = false" />
        </v-toolbar>

        <v-card-text class="pa-4 bg-grey-lighten-4" style="font-size: 11px">
          <v-row dense>
            <v-col cols="12" md="6">
              <v-card class="elevation-0 border h-100 pa-3">
                <div class="box-label text-red-darken-3">① Global — Lead Time (Hari Toko)</div>
                <div class="d-flex align-center ga-3 mt-3">
                  <v-text-field
                    v-model.number="settings.leadTime"
                    type="number"
                    density="compact"
                    variant="outlined"
                    color="red-darken-3"
                    hide-details
                    suffix="Hari"
                    style="max-width: 120px"
                  />
                  <v-slider
                    v-model="settings.leadTime"
                    :min="1"
                    :max="60"
                    color="red-darken-3"
                    hide-details
                    class="flex-grow-1"
                  />
                </div>
                <div class="text-caption text-medium-emphasis mt-2">
                  <v-icon size="small" color="red-darken-2">mdi-information</v-icon> Target hari
                  agar toko tidak kehabisan barang.
                </div>
              </v-card>
            </v-col>
            <v-col cols="12" md="6">
              <v-card class="elevation-0 border h-100 pa-3">
                <div class="box-label text-amber-darken-4">② Threshold & Bobot Weighted</div>
                <div class="d-flex align-center mt-2 ga-2 mb-2">
                  <span
                    class="font-weight-bold text-medium-emphasis"
                    style="width: 110px; font-size: 11px"
                  >
                    Ambang Selisih:
                  </span>
                  <v-text-field
                    v-model.number="settings.threshold"
                    type="number"
                    density="compact"
                    variant="outlined"
                    color="red-darken-3"
                    hide-details
                    suffix="%"
                  />
                </div>
                <div class="d-flex justify-space-between text-caption font-weight-bold px-1">
                  <span class="text-red-darken-3">Terkini: {{ settings.weightTerkini }}%</span>
                  <span class="text-deep-purple">
                    Thn Lalu: {{ 100 - settings.weightTerkini }}%
                  </span>
                </div>
                <v-slider
                  v-model="settings.weightTerkini"
                  :min="50"
                  :max="90"
                  step="5"
                  color="red-darken-3"
                  hide-details
                  class="mt-n2"
                />
              </v-card>
            </v-col>
            <v-col cols="12" class="mt-2">
              <v-card class="elevation-0 border pa-3">
                <div class="box-label text-grey-darken-3 mb-3">
                  ③ Safety Factor & Allowance per Kelompok
                </div>
                <v-row dense>
                  <v-col
                    cols="4"
                    v-for="grp in [
                      { k: 'Reguler', s: 'sfReg', a: 'alReg', c: '#c62828' },
                      { k: 'Seasonal', s: 'sfSea', a: 'alSea', c: '#ef6c00' },
                      { k: 'Pesanan', s: 'sfOrd', a: 'alOrd', c: '#455a64' },
                    ]"
                    :key="grp.k"
                  >
                    <div
                      class="border rounded pa-2"
                      :style="`border-top: 3px solid ${grp.c} !important`"
                    >
                      <div
                        class="font-weight-bold mb-1"
                        :style="`color: ${grp.c}; font-size: 11px`"
                      >
                        {{ grp.k }}
                      </div>
                      <v-text-field
                        v-model.number="settings[grp.s as keyof typeof settings]"
                        label="SF (x)"
                        type="number"
                        step="0.1"
                        density="compact"
                        variant="outlined"
                        hide-details
                        class="mb-1"
                      />
                      <v-text-field
                        v-model.number="settings[grp.a as keyof typeof settings]"
                        label="Allow (%)"
                        type="number"
                        density="compact"
                        variant="outlined"
                        hide-details
                      />
                    </div>
                  </v-col>
                </v-row>
              </v-card>
            </v-col>
          </v-row>
        </v-card-text>

        <v-card-actions class="pa-4 bg-white border-t">
          <v-spacer />
          <v-btn variant="text" @click="isSettingOpen = false" class="text-none font-weight-bold">
            Batal
          </v-btn>
          <v-btn
            color="red-darken-3"
            variant="flat"
            class="text-none font-weight-bold px-4"
            :loading="isConfigSaving"
            @click="saveBranchConfig"
          >
            Simpan Resep Cabang
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- DIALOG STOK PER CABANG -->
    <v-dialog v-model="isStokCabangDialogVisible" max-width="480px" scrollable>
      <v-card class="rounded-lg overflow-hidden">
        <div class="kaosan-dialog-header">
          <div class="d-flex align-center ga-2">
            <v-icon size="16" color="white">mdi-store-outline</v-icon>
            <span class="text-caption font-weight-bold">
              Stok per Cabang — {{ selectedItemStokCabang?.kode }} /
              {{ selectedItemStokCabang?.ukuran }}
            </span>
          </div>
          <v-btn
            icon="mdi-close"
            variant="text"
            size="small"
            color="white"
            @click="isStokCabangDialogVisible = false"
          />
        </div>

        <v-card-text class="pa-0 bg-white" style="overflow-y: auto; max-height: 70vh">
          <div
            class="text-caption font-weight-medium text-grey-darken-2 px-3 py-2 bg-red-lighten-5 border-b"
          >
            {{ selectedItemStokCabang?.nama }} — Size
            <strong>{{ selectedItemStokCabang?.ukuran }}</strong>
          </div>

          <div v-if="isLoadingStokCabang" class="text-center pa-6">
            <v-progress-circular indeterminate color="red-darken-3" size="32" />
          </div>

          <div v-else>
            <div
              v-for="cabang in stokPerCabang.filter((c) => c.stok > 0)"
              :key="cabang.kode_cabang"
              class="d-flex align-center justify-space-between px-3 py-2 border-b hover-row"
              style="font-size: 11px"
            >
              <div class="d-flex align-center ga-2">
                <v-icon size="14" color="red-darken-3">mdi-store</v-icon>
                <span class="font-weight-medium">{{ cabang.nama_cabang }}</span>
              </div>
              <span class="font-weight-bold text-grey-darken-4">
                {{ Number(cabang.stok).toLocaleString("id-ID") }} pcs
              </span>
            </div>

            <div
              v-if="stokPerCabang.filter((c) => c.stok > 0).length === 0"
              class="text-center text-medium-emphasis py-6"
              style="font-size: 11px"
            >
              Tidak ada cabang dengan stok tersedia.
            </div>

            <div
              class="d-flex align-center justify-space-between px-3 py-2"
              style="font-size: 11px; background: #ffebee; border-top: 2px solid #b71c1c"
            >
              <span class="font-weight-bold text-red-darken-4">TOTAL SELURUH CABANG</span>
              <span class="font-weight-black text-red-darken-4">
                {{ stokPerCabang.reduce((s, c) => s + Number(c.stok), 0).toLocaleString("id-ID") }}
                pcs
              </span>
            </div>
          </div>
        </v-card-text>
      </v-card>
    </v-dialog>

    <!-- DIALOG SETTING SESIONAL -->
    <v-dialog v-model="isSesionalDialogOpen" max-width="760px" scrollable persistent>
      <v-card class="rounded-lg">
        <v-toolbar color="red-darken-3" density="compact">
          <v-icon start class="ml-3">mdi-weather-sunset-up</v-icon>
          <v-toolbar-title class="text-subtitle-2 font-weight-bold">
            SETTING KATEGORI BARANG SESIONAL — {{ selectedCabang || "..." }}
          </v-toolbar-title>
          <v-spacer />
          <v-btn icon="mdi-close" variant="text" @click="isSesionalDialogOpen = false" />
        </v-toolbar>

        <div
          class="d-flex align-center ga-2 px-3 py-2 bg-grey-lighten-4 border-b"
          style="flex-wrap: nowrap"
        >
          <v-text-field
            v-model="sesionalSearch"
            placeholder="Cari kode / nama..."
            density="compact"
            hide-details
            variant="outlined"
            color="red-darken-3"
            prepend-inner-icon="mdi-magnify"
            clearable
            style="max-width: 240px; font-size: 11px; flex-shrink: 0"
          />

          <div class="d-flex align-center ga-1" style="flex-shrink: 0">
            <v-chip size="x-small" color="amber-darken-4" variant="tonal" class="font-weight-bold">
              {{ sesionalItems.filter((i) => !i.sales_kategori).length }} belum di-set
            </v-chip>
            <v-chip size="x-small" color="green-darken-3" variant="tonal" class="font-weight-bold">
              {{ sesionalItems.filter((i) => i.sales_kategori).length }} sudah di-set
            </v-chip>
          </div>

          <v-spacer />

          <span
            class="text-caption text-medium-emphasis"
            style="white-space: nowrap; flex-shrink: 0"
          >
            {{ filteredSesionalItems.length }} barang
          </span>
        </div>

        <v-card-text class="pa-0" style="max-height: 420px; overflow-y: auto">
          <v-table density="compact" style="font-size: 11px">
            <thead style="position: sticky; top: 0; z-index: 2">
              <tr style="background: #ffebee">
                <th style="font-size: 11px; padding: 6px 12px; color: #b71c1c">Kode</th>
                <th style="font-size: 11px; padding: 6px 12px; color: #b71c1c">Nama Barang</th>
                <th
                  style="font-size: 11px; padding: 6px 12px; width: 190px; color: #b71c1c"
                  class="text-center"
                >
                  Kategori Buffer
                  <span class="text-caption text-medium-emphasis ml-1">(all size)</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="paginatedSesionalItems.length === 0">
                <td colspan="3" class="text-center text-grey py-6" style="font-size: 11px">
                  Tidak ada barang sesional.
                </td>
              </tr>
              <tr
                v-for="item in paginatedSesionalItems"
                :key="item.kode"
                style="height: 40px"
                :style="item.sales_kategori ? '' : 'background: #fffde7'"
              >
                <td style="font-size: 11px; padding: 4px 12px; font-family: monospace">
                  {{ item.kode }}
                </td>
                <td style="font-size: 11px; padding: 4px 12px">
                  {{ item.nama }}
                  <span
                    v-if="!item.sales_kategori"
                    style="font-size: 9px; margin-left: 4px"
                    class="text-amber-darken-4 font-weight-bold"
                  >
                    • belum di-set
                  </span>
                </td>
                <td style="padding: 4px 8px">
                  <v-select
                    v-model="item.sales_kategori"
                    :items="[{ title: '— Belum di-set —', value: null }, ...kategoriOptions]"
                    item-title="title"
                    item-value="value"
                    density="compact"
                    hide-details
                    variant="outlined"
                    color="red-darken-3"
                    style="font-size: 11px"
                  >
                    <template #selection="{ item: selItem }">
                      <span v-if="selItem.value === null" class="text-medium-emphasis">
                        — Belum di-set —
                      </span>
                      <v-chip
                        v-else
                        size="x-small"
                        variant="flat"
                        class="font-weight-bold text-uppercase"
                        :color="
                          selItem.value === 'xlarge'
                            ? 'green-darken-3'
                            : selItem.value === 'large'
                            ? 'light-green-lighten-1'
                            : selItem.value === 'medium'
                            ? 'amber-lighten-2'
                            : 'red-darken-1'
                        "
                        :style="
                          selItem.value === 'medium'
                            ? 'color:#4e342e'
                            : selItem.value === 'large'
                            ? 'color:#1b5e20'
                            : ''
                        "
                      >
                        {{ selItem.title }}
                      </v-chip>
                    </template>
                  </v-select>
                </td>
              </tr>
            </tbody>
          </v-table>
        </v-card-text>

        <div
          class="d-flex align-center justify-space-between px-4 py-2 border-t"
          style="background: rgb(var(--v-theme-surface)); font-size: 11px"
        >
          <div class="d-flex align-center ga-2">
            <span class="text-medium-emphasis">Tampilkan</span>
            <select
              v-model.number="sesionalItemsPerPage"
              @change="sesionalPage = 1"
              class="pg-select"
            >
              <option :value="20">20</option>
              <option :value="50">50</option>
              <option :value="100">100</option>
            </select>
            <span class="text-medium-emphasis">baris</span>
          </div>

          <div class="d-flex align-center ga-1">
            <v-btn
              icon="mdi-page-first"
              size="x-small"
              variant="text"
              :disabled="sesionalPage === 1"
              @click="sesionalPage = 1"
            />
            <v-btn
              icon="mdi-chevron-left"
              size="x-small"
              variant="text"
              :disabled="sesionalPage === 1"
              @click="sesionalPage--"
            />
            <span class="px-2 font-weight-bold">
              {{ sesionalPage }} / {{ sesionalTotalPages || 1 }}
            </span>
            <v-btn
              icon="mdi-chevron-right"
              size="x-small"
              variant="text"
              :disabled="sesionalPage >= sesionalTotalPages"
              @click="sesionalPage++"
            />
            <v-btn
              icon="mdi-page-last"
              size="x-small"
              variant="text"
              :disabled="sesionalPage >= sesionalTotalPages"
              @click="sesionalPage = sesionalTotalPages"
            />
          </div>

          <span class="text-medium-emphasis">
            <template v-if="filteredSesionalItems.length > 0">
              {{ (sesionalPage - 1) * sesionalItemsPerPage + 1 }}–{{
                Math.min(sesionalPage * sesionalItemsPerPage, filteredSesionalItems.length)
              }}
              dari {{ filteredSesionalItems.length }} item
            </template>
            <template v-else>0 item</template>
          </span>
        </div>

        <v-card-actions class="pa-3 border-t bg-grey-lighten-5">
          <v-spacer />
          <v-btn variant="text" class="text-none" @click="isSesionalDialogOpen = false"
            >Batal</v-btn
          >
          <v-btn
            color="red-darken-3"
            variant="flat"
            class="text-none font-weight-bold px-4"
            :loading="isSavingSesional"
            @click="saveSesional"
          >
            Simpan Kategori
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- DIALOG DETAIL SPK AKTIF -->
    <v-dialog v-model="isSpkDetailOpen" max-width="860px" scrollable>
      <v-card class="rounded-lg">
        <v-toolbar color="red-darken-3" density="compact">
          <v-icon start class="ml-3">mdi-clipboard-text-clock-outline</v-icon>
          <v-toolbar-title class="text-subtitle-2 font-weight-bold">
            DETAIL SPK AKTIF — {{ selectedItemSpk?.kode }} / {{ selectedItemSpk?.ukuran }}
          </v-toolbar-title>
          <v-spacer />
          <v-btn icon="mdi-close" variant="text" @click="isSpkDetailOpen = false" />
        </v-toolbar>

        <v-card-text class="pa-0" style="font-size: 11px; max-height: 70vh">
          <div class="px-3 py-2 bg-red-lighten-5 border-b text-caption text-grey-darken-3">
            {{ selectedItemSpk?.nama }} — Size <strong>{{ selectedItemSpk?.ukuran }}</strong>
          </div>

          <div v-if="isLoadingSpk" class="text-center pa-6">
            <v-progress-circular indeterminate color="red-darken-3" size="32" />
          </div>

          <v-table v-else density="compact" class="spk-detail-table">
            <thead>
              <tr style="background: #f5f5f5">
                <th class="py-2 px-3">Nomor SPK</th>
                <th class="py-2 px-3">Nama Barang</th>
                <th class="py-2 px-3 text-end">Sisa Qty</th>
                <th class="py-2 px-3">Tgl SPK</th>
                <th class="py-2 px-3 text-red-darken-3">Dateline</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="detailSpkList.length === 0">
                <td colspan="5" class="text-center text-medium-emphasis py-6">
                  Tidak ada rincian SPK aktif ditemukan.
                </td>
              </tr>
              <tr v-for="s in detailSpkList" :key="s.spk_nomor">
                <td class="px-3 font-weight-bold text-red-darken-3" style="font-family: monospace">
                  {{ s.spk_nomor }}
                </td>
                <td class="px-3">{{ s.spk_nama }}</td>
                <td class="px-3 text-end font-weight-bold">
                  {{ Number(s.spkd_qtyorder).toLocaleString("id-ID") }}
                </td>
                <td class="px-3 text-grey-darken-2">
                  {{ new Date(s.spk_tanggal).toLocaleDateString("id-ID") }}
                </td>
                <td class="px-3 font-weight-bold text-red-darken-3">
                  {{ new Date(s.spk_dateline).toLocaleDateString("id-ID") }}
                </td>
              </tr>
            </tbody>
          </v-table>
        </v-card-text>
      </v-card>
    </v-dialog>
  </PageLayout>
</template>

<style scoped>
/* =========================================================
   KAOSAN RETAIL RED THEME TOKENS & OVERRIDES
   ========================================================= */
.kaosan-theme {
  --kaosan-red: #c62828;
  --kaosan-red-dark: #b71c1c;
  --kaosan-red-soft: #ffebee;
  --kaosan-red-border: #ef9a9a;
}

.kaosan-primary-btn {
  box-shadow: 0 2px 6px rgba(183, 28, 28, 0.28) !important;
}

.kaosan-dialog-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 14px;
  background: linear-gradient(90deg, #b71c1c 0%, #c62828 100%);
  color: #ffffff;
  flex-shrink: 0;
}

.kaosan-mode-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 12px;
  background: #ffebee;
  border-bottom: 1px solid #ffcdd2;
  color: #b71c1c;
  font-size: 11px;
  font-weight: 600;
  flex-shrink: 0;
}

/* Status KPI Strip */
.status-kpi-strip {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  background: #fafafa;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  flex-shrink: 0;
  overflow-x: auto;
}

.kpi-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px;
  border-radius: 999px;
  border: 1px solid #e0e0e0;
  background: #ffffff;
  font-size: 10.5px;
  color: #424242;
  cursor: pointer;
  transition: all 0.15s ease;
  white-space: nowrap;
}

.kpi-pill:hover {
  border-color: #c62828;
  background: #fff5f5;
}

.kpi-pill.active {
  border-color: #b71c1c;
  background: #ffebee;
  color: #b71c1c;
  font-weight: 700;
}

.kpi-pill strong {
  font-weight: 800;
}

.kpi-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  display: inline-block;
}

/* Table Header Kaosan Crimson */
.kaosan-red-table :deep(thead th) {
  background: linear-gradient(180deg, #c62828 0%, #b71c1c 100%) !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  letter-spacing: 0.3px;
  border-bottom: 2px solid #8e0000 !important;
  white-space: nowrap;
}

.kaosan-red-table :deep(tbody tr:hover td) {
  background-color: #fff8f8 !important;
}

/* Size Badge */
.size-badge {
  display: inline-block;
  min-width: 28px;
  padding: 1px 6px;
  border-radius: 4px;
  background: #f5f5f5;
  border: 1px solid #e0e0e0;
  font-weight: 800;
  font-size: 10px;
  color: #212121;
}

/* Status Badges */
.status-tag {
  font-size: 8.5px;
  font-weight: 800;
  letter-spacing: 0.2px;
  line-height: 1.2;
}
.status-overstock {
  color: #e65100;
}
.status-restock {
  color: #c62828;
}
.status-kurang {
  color: #ef6c00;
}
.status-ok {
  color: #2e7d32;
}

.clickable-link {
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.clickable-link:hover {
  opacity: 0.8;
}

/* Dialog Settings & Labels */
.box-label {
  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
  margin-bottom: 8px;
  border-bottom: 1px solid #f0f0f0;
  padding-bottom: 4px;
}

/* Table Resizer */
.resizable-header {
  position: relative;
  user-select: none;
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
  border-right: 2px solid rgba(255, 255, 255, 0.85);
}

.table-scroll-area {
  flex-grow: 1;
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
}

.browse-content :deep(.v-table__wrapper) {
  flex-grow: 1;
  overflow: auto !important;
}

/* Sticky Grand Total Footer */
.qty-footer-row td {
  position: sticky !important;
  bottom: 0 !important;
  z-index: 5;
  background-color: #ffebee !important;
  border-top: 2px solid #b71c1c !important;
  font-size: 11px !important;
  height: 36px !important;
  padding: 0 8px !important;
  white-space: nowrap;
}

/* Table font global */
.browse-content :deep(td),
.browse-content :deep(th) {
  font-size: 11px !important;
}

/* Filter section compact */
.filter-section {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  background: rgb(var(--v-theme-surface));
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  flex-shrink: 0;
  font-size: 11px;
}

.filter-label {
  font-size: 11px;
  font-weight: 700;
  color: rgba(var(--v-theme-on-surface), 0.7);
  white-space: nowrap;
}

/* Browse layout */
.browse-content {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 64px - 32px);
  overflow: hidden;
}

.table-container {
  flex-grow: 1;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.browse-content :deep(.v-data-table) {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.table-pagination {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 6px 12px;
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  background: rgb(var(--v-theme-surface));
  font-size: 11px;
}

.pg-info {
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.65);
  white-space: nowrap;
}

.pg-info strong {
  color: #b71c1c;
  font-weight: 800;
}

.pg-buttons {
  display: flex;
  align-items: center;
  gap: 4px;
}

.pg-btn {
  width: 28px;
  height: 28px;
  border-radius: 4px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  background: rgb(var(--v-theme-surface));
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.12s;
}

.pg-btn:hover:not(:disabled) {
  background: #ffebee;
  border-color: #c62828;
  color: #b71c1c;
}

.pg-btn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

.pg-current {
  font-size: 11px;
  font-weight: 700;
  padding: 0 8px;
  white-space: nowrap;
  color: #b71c1c;
}

.pg-perpage {
  display: flex;
  align-items: center;
  gap: 6px;
}

.pg-select {
  appearance: none;
  background: rgba(var(--v-theme-on-surface), 0.05);
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 4px;
  padding: 2px 20px 2px 8px;
  font-size: 11px;
  color: rgb(var(--v-theme-on-surface));
  cursor: pointer;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='5'%3E%3Cpath d='M0 0l4 5 4-5z' fill='%23b71c1c'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 5px center;
}

.buffer-filter-section {
  align-items: center !important;
  flex-wrap: nowrap !important;
  gap: 8px !important;
  padding: 6px 12px !important;
  overflow-x: auto !important;
  height: auto !important;
}

.buffer-filter-section :deep(.cabang-select) {
  flex: 0 0 auto !important;
  width: 155px !important;
  max-width: 155px !important;
}

.buffer-filter-section :deep(.search-field) {
  flex: 1 1 auto !important;
  width: 100% !important;
  max-width: 340px !important;
  min-width: 190px !important;
}

.buffer-filter-section :deep(.search-field .v-input__control),
.buffer-filter-section :deep(.search-field .v-field),
.buffer-filter-section :deep(.search-field .v-field__input),
.buffer-filter-section :deep(.search-field input) {
  width: 100% !important;
  min-width: 0 !important;
}

.buffer-filter-section :deep(.kategori-select) {
  flex: 0 0 auto !important;
  width: 135px !important;
  max-width: 135px !important;
}

/* Info Dialog Styling */
.section-title {
  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.3px;
  padding-bottom: 4px;
  border-bottom: 1px solid #ffcdd2;
  margin-bottom: 8px;
  display: flex;
  align-items: center;
}

.section-body {
  padding-left: 4px;
  color: rgba(0, 0, 0, 0.78);
}

.info-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 11px;
}

.info-table th {
  background: #ffebee;
  color: #b71c1c;
  padding: 5px 8px;
  text-align: left;
  border: 1px solid #ffcdd2;
  font-weight: 700;
}

.info-table td {
  padding: 4px 8px;
  border: 1px solid #eceff1;
  vertical-align: middle;
}

.info-box {
  background: #fff5f5;
  border: 1px solid #ef9a9a;
  border-radius: 4px;
  padding: 6px 10px;
  font-size: 10.5px;
  color: #b71c1c;
  display: flex;
  align-items: center;
  gap: 6px;
}

.hover-row:hover {
  background-color: #fff5f5;
}

/* Label chips */
.label-red {
  background: #ffebee;
  color: #c62828;
  padding: 1px 6px;
  border-radius: 10px;
  font-weight: 700;
  font-size: 10px;
}
.label-yellow {
  background: #fff9c4;
  color: #f9a825;
  padding: 1px 6px;
  border-radius: 10px;
  font-weight: 700;
  font-size: 10px;
}
.label-lightgreen {
  background: #f1f8e9;
  color: #558b2f;
  padding: 1px 6px;
  border-radius: 10px;
  font-weight: 700;
  font-size: 10px;
}
.label-green {
  background: #e8f5e9;
  color: #2e7d32;
  padding: 1px 6px;
  border-radius: 10px;
  font-weight: 700;
  font-size: 10px;
}
.label-orange {
  background: #fff3e0;
  color: #e65100;
  padding: 1px 6px;
  border-radius: 10px;
  font-weight: 700;
  font-size: 10px;
}
.label-grey {
  background: #f5f5f5;
  color: #616161;
  padding: 1px 6px;
  border-radius: 10px;
  font-weight: 700;
  font-size: 10px;
}
.label-purple {
  background: #f3e5f5;
  color: #7b1fa2;
  padding: 1px 6px;
  border-radius: 10px;
  font-weight: 700;
  font-size: 10px;
}
.label-deeppurple {
  background: #ede7f6;
  color: #4527a0;
  padding: 1px 6px;
  border-radius: 10px;
  font-weight: 700;
  font-size: 10px;
}
.label-indigo {
  background: #e8eaf6;
  color: #283593;
  padding: 1px 6px;
  border-radius: 10px;
  font-weight: 700;
  font-size: 10px;
}

.spk-detail-table :deep(th),
.spk-detail-table :deep(td) {
  font-size: 11px !important;
  padding: 8px 12px !important;
}

.spk-detail-table :deep(tbody tr:hover) {
  background-color: #fff5f5 !important;
}
</style>
