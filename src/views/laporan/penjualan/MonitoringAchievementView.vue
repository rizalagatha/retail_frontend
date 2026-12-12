<script setup lang="ts">
import { ref, reactive, onMounted, computed, watch } from "vue";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import api from "@/services/api";
import { format } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import type ExcelJS from "exceljs";
import axios, { type AxiosError } from "axios";
import AppDataTable from "@/components/AppDataTable.vue";
import { formatCurrency } from "@/utils/numberUtils";
import { AppConfig } from "@/config/appConfig";

interface DataTableHeader {
  title: string;
  key: string;
  width?: string | number;
  minWidth?: string | number;
  align?: "start" | "center" | "end";
  sortable?: boolean;
  fixed?: boolean;
  cellClass?: string;
  headerProps?: Record<string, unknown>;
}

interface DailyItem {
  kode_cabang: string;
  nama_cabang: string;
  hari: string;
  tanggal: string;
  omset: number;
  total_omset: number;
  target_bulanan: number;
  retur_jual: number;
  biaya_platform: number;
  ach: number;
  so_open_today: number;
  so_open_30days: number;
  so_open_accum: number;
  piutang_today: number;
  piutang_30days: number;
  piutang_accum: number;
}

interface WeeklyItem {
  kode_cabang: string;
  nama_cabang: string;
  nominal_w1: number;
  target_w1: number;
  nominal_w2: number;
  target_w2: number;
  nominal_w3: number;
  target_w3: number;
  nominal_w4: number;
  target_w4: number;
  nominal_w5: number;
  target_w5: number;
  total_nominal: number;
  total_target: number;
  [key: string]: unknown;
}

interface MonthlyItem {
  tahun: number;
  bulan: number;
  kode_cabang: string;
  nama_cabang: string;
  nominal: number;
  target: number;
  ach: number;
}

interface YtdItem {
  tahun: number;
  bulan: number;
  kode_cabang: string;
  nama_cabang: string;
  nominal: number;
  target: number;
  ach: number;
}

type WeeklyTotals = {
  nominal_w1: number;
  target_w1: number;
  nominal_w2: number;
  target_w2: number;
  nominal_w3: number;
  target_w3: number;
  nominal_w4: number;
  target_w4: number;
  nominal_w5: number;
  target_w5: number;
  total_nominal: number;
  total_target: number;
  ach_w1: number;
  ach_w2: number;
  ach_w3: number;
  ach_w4: number;
  ach_w5: number;
  total_ach: number;
};

interface MonthlySummary {
  nominal: number;
  target: number;
  ach: number;
}

interface YtdSummary {
  nominal: number;
  target: number;
  ach: number;
}

interface TargetWeek {
  minggu: number;
  nominal: number;
  label: string;
  start_date: string;
  end_date: string;
}

interface ExistingTarget {
  minggu: number;
  nominal: number;
}

const toast = useToast();
const authStore = useAuthStore();
const MENU_ID = "705";

const activeTab = ref<"daily" | "weekly" | "monthly" | "ytd">("daily");
const isLoading = ref(false);
const cabangOptions = ref<{ kode: string; nama: string }[]>([]);

const dailyData = ref<DailyItem[]>([]);
const weeklyData = ref<WeeklyItem[]>([]);
const monthlyData = ref<MonthlyItem[]>([]);
const ytdData = ref<YtdItem[]>([]);

// Toggle Kolom Detail SO & Piutang
const expandSO = ref(false);
const expandPiutang = ref(false);

// Dialog Input Target
const showTargetDialog = ref(false);
const isSubmittingTarget = ref(false);
const isFetchingTarget = ref(false);

const currentYear = new Date().getFullYear();
const filters = reactive({
  tahun: currentYear,
  bulan: new Date().getMonth() + 1,
  cabang: (authStore.user?.cabang === "KDC" ? "ALL" : authStore.user?.cabang || "") as string,
});

const targetForm = reactive({
  tahun: currentYear,
  bulan: new Date().getMonth() + 1,
  kode_gudang: "",
  weeks: [] as TargetWeek[],
});

const yearOptions = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1];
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
const rupiah = (v: number) => formatCurrency(v || 0, AppConfig.roundingPolicy);

const pctClass = (val: number) => {
  if (val >= 100) return "pct-good";
  if (val >= 80) return "pct-warn";
  return "pct-low";
};

const showBiayaPlatform = computed(() => filters.cabang === "KON" || filters.cabang === "ALL");

// --- Headers untuk Daily, Monthly, YTD ---
const headersDaily = computed<DataTableHeader[]>(() => {
  const h: DataTableHeader[] = [
    { title: "No", key: "no", sortable: false, align: "center", width: "44px" },
    { title: "Kode", key: "kode_cabang", align: "center", width: "68px" },
    { title: "Nama Cabang", key: "nama_cabang", align: "start", width: "160px" },
    { title: "Hari", key: "hari", align: "center", width: "56px" },
    { title: "Tanggal", key: "tanggal", align: "center", width: "92px" },
    { title: "Omset", key: "omset", align: "end", width: "125px" },
    { title: "Retur", key: "retur_jual", align: "end", width: "110px" },
  ];

  if (showBiayaPlatform.value) {
    h.push({ title: "Biaya Platform", key: "biaya_platform", align: "end", width: "115px" });
  }

  h.push({ title: "Tot. Omset", key: "total_omset", align: "end", width: "135px" });

  // Group Open SO
  h.push({
    title: "Open SO (Hari Ini)",
    key: "so_open_today",
    align: "end",
    width: "145px",
    sortable: false,
  });

  if (expandSO.value) {
    h.push(
      {
        title: "SO (30 Hari)",
        key: "so_open_30days",
        align: "end",
        width: "125px",
        sortable: false,
      },
      {
        title: "SO (Akumulasi)",
        key: "so_open_accum",
        align: "end",
        width: "130px",
        sortable: false,
      }
    );
  }

  // Group Piutang
  h.push({
    title: "Sisa Piutang (Hari Ini)",
    key: "piutang_today",
    align: "end",
    width: "155px",
    sortable: false,
  });

  if (expandPiutang.value) {
    h.push(
      {
        title: "Piutang (30 Hari)",
        key: "piutang_30days",
        align: "end",
        width: "130px",
        sortable: false,
      },
      {
        title: "Piutang (Akumulasi)",
        key: "piutang_accum",
        align: "end",
        width: "135px",
        sortable: false,
      }
    );
  }

  h.push(
    { title: "Target", key: "target_bulanan", align: "end", width: "135px" },
    { title: "Ach(%)", key: "ach", align: "end", width: "86px" }
  );

  return h;
});

const headersMonthly: DataTableHeader[] = [
  { title: "No", key: "no", sortable: false, align: "center", width: "50px" },
  { title: "Tahun", key: "tahun", align: "center", width: "80px" },
  { title: "Bulan", key: "bulan", align: "center", width: "110px" },
  { title: "Kode Cabang", key: "kode_cabang", align: "center", width: "110px" },
  { title: "Nama Cabang", key: "nama_cabang", align: "start" },
  { title: "Omset Netto", key: "nominal", align: "end", width: "160px" },
  { title: "Target", key: "target", align: "end", width: "160px" },
  { title: "Ach(%)", key: "ach", align: "end", width: "100px" },
];

const headersYtd: DataTableHeader[] = [
  { title: "No", key: "no", sortable: false, align: "center", width: "50px" },
  { title: "Tahun", key: "tahun", align: "center", width: "90px" },
  { title: "Bulan", key: "bulan", align: "start", width: "140px" },
  { title: "Cabang", key: "nama_cabang", align: "start" },
  { title: "Total Omset", key: "nominal", align: "end", width: "170px" },
  { title: "Target", key: "target", align: "end", width: "170px" },
  { title: "Ach(%)", key: "ach", align: "end", width: "105px" },
];

// --- Ringkasan & Total ---
const dailyTotalSummary = computed(() => {
  if (!dailyData.value.length) {
    return {
      omset: 0,
      retur_jual: 0,
      biaya_platform: 0,
      total_omset: 0,
      so_open_today: 0,
      piutang_today: 0,
      so_open_30days: 0,
      so_open_accum: 0,
      piutang_30days: 0,
      piutang_accum: 0,
      target_bulanan: 0,
      ach: 0,
    };
  }

  const lastRow = dailyData.value[dailyData.value.length - 1];
  const sum = (key: keyof DailyItem) =>
    dailyData.value.reduce((s, i) => s + (Number(i[key]) || 0), 0);

  return {
    omset: sum("omset"),
    retur_jual: sum("retur_jual"),
    biaya_platform: sum("biaya_platform"),
    total_omset: Number(lastRow.total_omset || 0),
    so_open_today: sum("so_open_today"),
    piutang_today: sum("piutang_today"),
    so_open_30days: Number(lastRow.so_open_30days || 0),
    so_open_accum: Number(lastRow.so_open_accum || 0),
    piutang_30days: Number(lastRow.piutang_30days || 0),
    piutang_accum: Number(lastRow.piutang_accum || 0),
    target_bulanan: Number(lastRow.target_bulanan || 0),
    ach: lastRow.target_bulanan > 0 ? (lastRow.total_omset / lastRow.target_bulanan) * 100 : 0,
  };
});

const weeklyTotalSummary = computed<WeeklyTotals>(() => {
  const defaultTotals: WeeklyTotals = {
    nominal_w1: 0,
    target_w1: 0,
    ach_w1: 0,
    nominal_w2: 0,
    target_w2: 0,
    ach_w2: 0,
    nominal_w3: 0,
    target_w3: 0,
    ach_w3: 0,
    nominal_w4: 0,
    target_w4: 0,
    ach_w4: 0,
    nominal_w5: 0,
    target_w5: 0,
    ach_w5: 0,
    total_nominal: 0,
    total_target: 0,
    total_ach: 0,
  };

  if (!weeklyData.value?.length) return defaultTotals;

  const totals = weeklyData.value.reduce<WeeklyTotals>(
    (acc, item) => {
      acc.nominal_w1 += Number(item.nominal_w1 || 0);
      acc.target_w1 += Number(item.target_w1 || 0);
      acc.nominal_w2 += Number(item.nominal_w2 || 0);
      acc.target_w2 += Number(item.target_w2 || 0);
      acc.nominal_w3 += Number(item.nominal_w3 || 0);
      acc.target_w3 += Number(item.target_w3 || 0);
      acc.nominal_w4 += Number(item.nominal_w4 || 0);
      acc.target_w4 += Number(item.target_w4 || 0);
      acc.nominal_w5 += Number(item.nominal_w5 || 0);
      acc.target_w5 += Number(item.target_w5 || 0);
      acc.total_nominal += Number(item.total_nominal || 0);
      acc.total_target += Number(item.total_target || 0);
      return acc;
    },
    { ...defaultTotals }
  );

  totals.ach_w1 = totals.target_w1 > 0 ? (totals.nominal_w1 / totals.target_w1) * 100 : 0;
  totals.ach_w2 = totals.target_w2 > 0 ? (totals.nominal_w2 / totals.target_w2) * 100 : 0;
  totals.ach_w3 = totals.target_w3 > 0 ? (totals.nominal_w3 / totals.target_w3) * 100 : 0;
  totals.ach_w4 = totals.target_w4 > 0 ? (totals.nominal_w4 / totals.target_w4) * 100 : 0;
  totals.ach_w5 = totals.target_w5 > 0 ? (totals.nominal_w5 / totals.target_w5) * 100 : 0;
  totals.total_ach =
    totals.total_target > 0 ? (totals.total_nominal / totals.total_target) * 100 : 0;

  return totals;
});

const monthlyTotalSummary = computed<MonthlySummary>(() => {
  if (!monthlyData.value?.length) return { nominal: 0, target: 0, ach: 0 };
  const nominal = monthlyData.value.reduce((s, i) => s + (Number(i.nominal) || 0), 0);
  const target = monthlyData.value.reduce((s, i) => s + (Number(i.target) || 0), 0);
  return { nominal, target, ach: target > 0 ? (nominal / target) * 100 : 0 };
});

const ytdTotalSummary = computed<YtdSummary>(() => {
  if (!ytdData.value?.length) return { nominal: 0, target: 0, ach: 0 };
  const nominal = ytdData.value.reduce((s, i) => s + (Number(i.nominal) || 0), 0);
  const target = ytdData.value.reduce((s, i) => s + (Number(i.target) || 0), 0);
  return { nominal, target, ach: target > 0 ? (nominal / target) * 100 : 0 };
});

// KPI Strip Dinamis per Tab
const kpiCards = computed(() => {
  if (activeTab.value === "daily") {
    const d = dailyTotalSummary.value;
    return {
      mode: "daily" as const,
      omset: d.total_omset,
      omsetSub: `Bruto: Rp ${rupiah(d.omset)} · Retur: Rp ${rupiah(d.retur_jual)}`,
      target: d.target_bulanan,
      ach: d.ach,
      soToday: d.so_open_today,
      soAccum: d.so_open_accum,
      piutangToday: d.piutang_today,
      piutangAccum: d.piutang_accum,
    };
  }
  if (activeTab.value === "weekly") {
    const w = weeklyTotalSummary.value;
    const achievedStores = weeklyData.value.filter(
      (i) => i.total_target > 0 && i.total_nominal >= i.total_target
    ).length;
    return {
      mode: "agg" as const,
      omset: w.total_nominal,
      omsetSub: `Periode ${namaBulan(filters.bulan)} ${filters.tahun}`,
      target: w.total_target,
      ach: w.total_ach,
      selisih: w.total_nominal - w.total_target,
      countLabel: "Store Tercapai Target",
      countValue: `${achievedStores} / ${weeklyData.value.length} Store`,
    };
  }
  if (activeTab.value === "monthly") {
    const m = monthlyTotalSummary.value;
    const achievedStores = monthlyData.value.filter(
      (i) => i.target > 0 && i.nominal >= i.target
    ).length;
    return {
      mode: "agg" as const,
      omset: m.nominal,
      omsetSub: `Periode ${namaBulan(filters.bulan)} ${filters.tahun}`,
      target: m.target,
      ach: m.ach,
      selisih: m.nominal - m.target,
      countLabel: "Store Tercapai Target",
      countValue: `${achievedStores} / ${monthlyData.value.length} Store`,
    };
  }
  const y = ytdTotalSummary.value;
  const achievedMonths = ytdData.value.filter((i) => i.target > 0 && i.nominal >= i.target).length;
  return {
    mode: "agg" as const,
    omset: y.nominal,
    omsetSub: `Akumulasi Tahun ${filters.tahun} (${filters.cabang})`,
    target: y.target,
    ach: y.ach,
    selisih: y.nominal - y.target,
    countLabel: "Bulan Tercapai Target",
    countValue: `${achievedMonths} / ${ytdData.value.length} Bulan`,
  };
});

// Helper Weekly
const getWeekNominal = (item: WeeklyItem, week: number): number => {
  if (week === 1) return Number(item.nominal_w1 || 0);
  if (week === 2) return Number(item.nominal_w2 || 0);
  if (week === 3) return Number(item.nominal_w3 || 0);
  if (week === 4) return Number(item.nominal_w4 || 0);
  if (week === 5) return Number(item.nominal_w5 || 0);
  return 0;
};

const getWeekTarget = (item: WeeklyItem, week: number): number => {
  if (week === 1) return Number(item.target_w1 || 0);
  if (week === 2) return Number(item.target_w2 || 0);
  if (week === 3) return Number(item.target_w3 || 0);
  if (week === 4) return Number(item.target_w4 || 0);
  if (week === 5) return Number(item.target_w5 || 0);
  return 0;
};

const getSummaryNominal = (week: number): number => {
  if (week === 1) return Number(weeklyTotalSummary.value.nominal_w1 || 0);
  if (week === 2) return Number(weeklyTotalSummary.value.nominal_w2 || 0);
  if (week === 3) return Number(weeklyTotalSummary.value.nominal_w3 || 0);
  if (week === 4) return Number(weeklyTotalSummary.value.nominal_w4 || 0);
  if (week === 5) return Number(weeklyTotalSummary.value.nominal_w5 || 0);
  return 0;
};

const getSummaryTarget = (week: number): number => {
  if (week === 1) return Number(weeklyTotalSummary.value.target_w1 || 0);
  if (week === 2) return Number(weeklyTotalSummary.value.target_w2 || 0);
  if (week === 3) return Number(weeklyTotalSummary.value.target_w3 || 0);
  if (week === 4) return Number(weeklyTotalSummary.value.target_w4 || 0);
  if (week === 5) return Number(weeklyTotalSummary.value.target_w5 || 0);
  return 0;
};

const getSummaryAch = (week: number): number => {
  if (week === 1) return Number(weeklyTotalSummary.value.ach_w1 || 0);
  if (week === 2) return Number(weeklyTotalSummary.value.ach_w2 || 0);
  if (week === 3) return Number(weeklyTotalSummary.value.ach_w3 || 0);
  if (week === 4) return Number(weeklyTotalSummary.value.ach_w4 || 0);
  if (week === 5) return Number(weeklyTotalSummary.value.ach_w5 || 0);
  return 0;
};

const canInputTarget = computed(() => {
  const user = authStore.user;
  return user?.cabang === "KDC" && user?.kode === "ADMIN";
});

// --- Fetch Data ---
let fetchSeq = 0;
const fetchData = async () => {
  const seq = ++fetchSeq;
  isLoading.value = true;
  try {
    const response = await api.get("/monitoring-achievement", {
      params: { ...filters, reportType: activeTab.value },
    });
    if (seq !== fetchSeq) return;
    if (activeTab.value === "daily") dailyData.value = response.data;
    else if (activeTab.value === "weekly") weeklyData.value = response.data;
    else if (activeTab.value === "monthly") monthlyData.value = response.data;
    else if (activeTab.value === "ytd") ytdData.value = response.data;
  } catch (err: unknown) {
    if (seq !== fetchSeq) return;
    const error = err as AxiosError<{ message?: string }>;
    if (error.response) {
      toast.error(
        error.response.data?.message || `Gagal memuat data. Status: ${error.response.status}`
      );
    } else if (error.request) {
      toast.error("Tidak ada respon dari server. Periksa koneksi.");
    } else {
      toast.error(`Terjadi kesalahan: ${error.message || "Unknown error"}`);
    }
  } finally {
    if (seq === fetchSeq) isLoading.value = false;
  }
};

const fetchCabangOptions = async () => {
  try {
    const response = await api.get("/monitoring-achievement/cabang-options");
    cabangOptions.value = response.data;
  } catch (error: unknown) {
    let msg = "Gagal memuat filter cabang.";
    if (axios.isAxiosError(error)) msg = error.response?.data?.message || msg;
    toast.error(msg);
  }
};

// --- Export Excel ---
const exportData = async () => {
  const currentData =
    activeTab.value === "daily"
      ? dailyData.value
      : activeTab.value === "weekly"
      ? weeklyData.value
      : activeTab.value === "monthly"
      ? monthlyData.value
      : ytdData.value;

  if (!currentData.length) return toast.warning("Tidak ada data untuk diekspor.");
  toast.info("Menyiapkan file export...");

  try {
    const ExcelJS = (await import("exceljs")).default;
    const workbook = new ExcelJS.Workbook();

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

    const applyHeader = (cell: ExcelJS.Cell, bg = "FFFFEBEE") => {
      cell.font = { bold: true, color: { argb: "FFB71C1C" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bg } };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.border = borderThin;
    };

    const applyData = (cell: ExcelJS.Cell, align: ExcelJS.Alignment["horizontal"] = "left") => {
      cell.border = borderThin;
      cell.alignment = { horizontal: align, vertical: "middle" };
    };

    const applyTotal = (cell: ExcelJS.Cell, align: ExcelJS.Alignment["horizontal"] = "right") => {
      cell.font = { bold: true };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF5F5F5" } };
      cell.border = borderMedium;
      cell.alignment = { horizontal: align, vertical: "middle" };
    };

    const showBiaya = showBiayaPlatform.value;

    if (activeTab.value === "daily") {
      const sheet = workbook.addWorksheet("Daily");
      const cols = [
        { header: "No", width: 5, align: "center" as const },
        { header: "Kode Cabang", width: 13, align: "center" as const },
        { header: "Nama Cabang", width: 22, align: "left" as const },
        { header: "Hari", width: 10, align: "center" as const },
        { header: "Tanggal", width: 13, align: "center" as const },
        { header: "Omset Harian", width: 18, align: "right" as const, fmt: "#,##0" },
        { header: "Retur Jual", width: 16, align: "right" as const, fmt: "#,##0" },
        ...(showBiaya
          ? [{ header: "Biaya Platform", width: 16, align: "right" as const, fmt: "#,##0" }]
          : []),
        { header: "Total Omset Kumulatif", width: 22, align: "right" as const, fmt: "#,##0" },
        { header: "Open SO Hari Ini", width: 18, align: "right" as const, fmt: "#,##0" },
        { header: "SO (30 Hari)", width: 14, align: "right" as const, fmt: "#,##0" },
        { header: "SO (Akumulasi)", width: 16, align: "right" as const, fmt: "#,##0" },
        { header: "Sisa Piutang Hari Ini", width: 20, align: "right" as const, fmt: "#,##0" },
        { header: "Piutang (30 Hari)", width: 18, align: "right" as const, fmt: "#,##0" },
        { header: "Piutang (Akumulasi)", width: 18, align: "right" as const, fmt: "#,##0" },
        { header: "Target Bulanan", width: 16, align: "right" as const, fmt: "#,##0" },
        { header: "Ach (%)", width: 10, align: "right" as const, fmt: '0.00"%"' },
      ];

      sheet.columns = cols.map((c) => ({ width: c.width }));
      const headerRow = sheet.addRow(cols.map((c) => c.header));
      headerRow.height = 24;
      headerRow.eachCell({ includeEmpty: true }, (cell, i) => {
        const soIdx = showBiaya ? [10, 11, 12] : [9, 10, 11];
        const piIdx = showBiaya ? [13, 14, 15] : [12, 13, 14];
        const bg = soIdx.includes(i) ? "FFFFE0B2" : piIdx.includes(i) ? "FFFFCDD2" : "FFFFEBEE";
        applyHeader(cell, bg);
      });

      dailyData.value.forEach((item, idx) => {
        const values = [
          idx + 1,
          item.kode_cabang,
          item.nama_cabang,
          item.hari,
          item.tanggal ? format(new Date(item.tanggal), "dd-MM-yyyy") : "",
          item.omset,
          item.retur_jual,
          ...(showBiaya ? [item.biaya_platform] : []),
          item.total_omset,
          item.so_open_today,
          item.so_open_30days,
          item.so_open_accum,
          item.piutang_today,
          item.piutang_30days,
          item.piutang_accum,
          item.target_bulanan,
          Number((item.ach || 0).toFixed(2)),
        ];
        const row = sheet.addRow(values);
        row.eachCell({ includeEmpty: true }, (cell, i) => {
          applyData(cell, cols[i - 1]?.align ?? "left");
          if (cols[i - 1]?.fmt) cell.numFmt = cols[i - 1].fmt!;
        });
      });

      const dt = dailyTotalSummary.value;
      const totalValues = [
        "GRAND TOTAL :",
        "",
        "",
        "",
        "",
        dt.omset,
        dt.retur_jual,
        ...(showBiaya ? [dt.biaya_platform] : []),
        dt.total_omset,
        dt.so_open_today,
        dt.so_open_30days,
        dt.so_open_accum,
        dt.piutang_today,
        dt.piutang_30days,
        dt.piutang_accum,
        dt.target_bulanan,
        Number((dt.ach || 0).toFixed(2)),
      ];
      const totalRowNum = sheet.rowCount + 1;
      const totalRow = sheet.addRow(totalValues);
      sheet.mergeCells(`A${totalRowNum}:E${totalRowNum}`);
      totalRow.height = 22;
      totalRow.eachCell({ includeEmpty: true }, (cell, i) => {
        applyTotal(cell, i <= 5 ? "right" : cols[i - 1]?.align ?? "right");
        if (cols[i - 1]?.fmt) cell.numFmt = cols[i - 1].fmt!;
      });
      sheet.views = [{ state: "frozen", xSplit: 0, ySplit: 1 }];
    } else if (activeTab.value === "weekly") {
      const sheet = workbook.addWorksheet("Weekly");
      const weekColors = ["FFBBDEFB", "FFC8E6C9", "FFFFE0B2", "FFE1BEE7", "FFFFCDD2", "FFF5F5F5"];

      sheet.columns = [
        { width: 5 },
        { width: 13 },
        { width: 22 },
        ...Array(5)
          .fill(null)
          .flatMap(() => [{ width: 16 }, { width: 16 }, { width: 10 }]),
        { width: 16 },
        { width: 16 },
        { width: 10 },
      ];

      const row1 = sheet.addRow([
        "No",
        "Kode",
        "Nama Cabang",
        "Minggu 1",
        "",
        "",
        "Minggu 2",
        "",
        "",
        "Minggu 3",
        "",
        "",
        "Minggu 4",
        "",
        "",
        "Minggu 5",
        "",
        "",
        "Total",
        "",
        "",
      ]);
      row1.height = 24;
      row1.eachCell({ includeEmpty: true }, (cell, i) => {
        const grpIdx = Math.floor((i - 4) / 3);
        const bg = i <= 3 ? "FFFFEBEE" : weekColors[Math.min(grpIdx, 5)];
        applyHeader(cell, bg);
      });
      sheet.mergeCells("A1:A2");
      sheet.mergeCells("B1:B2");
      sheet.mergeCells("C1:C2");
      for (let w = 0; w < 6; w++) {
        const startCol = 4 + w * 3;
        const sc = String.fromCharCode(64 + startCol);
        const ec = String.fromCharCode(64 + startCol + 2);
        sheet.mergeCells(`${sc}1:${ec}1`);
      }

      const row2 = sheet.addRow([
        "",
        "",
        "",
        ...Array(6)
          .fill(null)
          .flatMap(() => ["Omset", "Target", "Ach(%)"]),
      ]);
      row2.height = 20;
      row2.eachCell({ includeEmpty: true }, (cell, i) => {
        const grpIdx = Math.floor((i - 4) / 3);
        const bg = i <= 3 ? "FFFFEBEE" : weekColors[Math.min(grpIdx, 5)];
        applyHeader(cell, bg);
      });

      const achW = (n: number, t: number) => Number((t > 0 ? (n / t) * 100 : 0).toFixed(2));
      weeklyData.value.forEach((item, idx) => {
        const row = sheet.addRow([
          idx + 1,
          item.kode_cabang,
          item.nama_cabang,
          item.nominal_w1,
          item.target_w1,
          achW(item.nominal_w1, item.target_w1),
          item.nominal_w2,
          item.target_w2,
          achW(item.nominal_w2, item.target_w2),
          item.nominal_w3,
          item.target_w3,
          achW(item.nominal_w3, item.target_w3),
          item.nominal_w4,
          item.target_w4,
          achW(item.nominal_w4, item.target_w4),
          item.nominal_w5,
          item.target_w5,
          achW(item.nominal_w5, item.target_w5),
          item.total_nominal,
          item.total_target,
          achW(item.total_nominal, item.total_target),
        ]);
        row.eachCell({ includeEmpty: true }, (cell, i) => {
          applyData(cell, i <= 3 ? (i === 1 ? "center" : "left") : "right");
          if (i > 3) {
            const posInGrp = (i - 4) % 3;
            cell.numFmt = posInGrp === 2 ? '0.00"%"' : "#,##0";
          }
        });
      });

      const wt = weeklyTotalSummary.value;
      const totalRowNum = sheet.rowCount + 1;
      const totalRow = sheet.addRow([
        "GRAND TOTAL :",
        "",
        "",
        wt.nominal_w1,
        wt.target_w1,
        achW(wt.nominal_w1, wt.target_w1),
        wt.nominal_w2,
        wt.target_w2,
        achW(wt.nominal_w2, wt.target_w2),
        wt.nominal_w3,
        wt.target_w3,
        achW(wt.nominal_w3, wt.target_w3),
        wt.nominal_w4,
        wt.target_w4,
        achW(wt.nominal_w4, wt.target_w4),
        wt.nominal_w5,
        wt.target_w5,
        achW(wt.nominal_w5, wt.target_w5),
        wt.total_nominal,
        wt.total_target,
        achW(wt.total_nominal, wt.total_target),
      ]);
      sheet.mergeCells(`A${totalRowNum}:C${totalRowNum}`);
      totalRow.height = 22;
      totalRow.eachCell({ includeEmpty: true }, (cell, i) => {
        applyTotal(cell, "right");
        if (i > 3) {
          const posInGrp = (i - 4) % 3;
          cell.numFmt = posInGrp === 2 ? '0.00"%"' : "#,##0";
        }
      });
      sheet.views = [{ state: "frozen", xSplit: 3, ySplit: 2 }];
    } else if (activeTab.value === "monthly") {
      const sheet = workbook.addWorksheet("Monthly");
      const cols = [
        { header: "Tahun", width: 8, align: "center" as const },
        { header: "Bulan", width: 12, align: "center" as const },
        { header: "Kode Cabang", width: 13, align: "center" as const },
        { header: "Nama Cabang", width: 24, align: "left" as const },
        { header: "Omset", width: 20, align: "right" as const, fmt: "#,##0" },
        { header: "Target", width: 20, align: "right" as const, fmt: "#,##0" },
        { header: "Ach (%)", width: 10, align: "right" as const, fmt: '0.00"%"' },
      ];
      sheet.columns = cols.map((c) => ({ width: c.width }));
      const headerRow = sheet.addRow(cols.map((c) => c.header));
      headerRow.height = 24;
      headerRow.eachCell({ includeEmpty: true }, (cell) => applyHeader(cell));

      monthlyData.value.forEach((item) => {
        const row = sheet.addRow([
          item.tahun,
          namaBulan(item.bulan),
          item.kode_cabang,
          item.nama_cabang,
          item.nominal,
          item.target,
          Number((item.ach || 0).toFixed(2)),
        ]);
        row.eachCell({ includeEmpty: true }, (cell, i) => {
          applyData(cell, cols[i - 1]?.align ?? "left");
          if (cols[i - 1]?.fmt) cell.numFmt = cols[i - 1].fmt!;
        });
      });

      const mt = monthlyTotalSummary.value;
      const totalRow = sheet.addRow([
        "",
        "",
        "",
        "GRAND TOTAL :",
        mt.nominal,
        mt.target,
        Number((mt.ach || 0).toFixed(2)),
      ]);
      totalRow.height = 22;
      totalRow.eachCell({ includeEmpty: true }, (cell, i) => {
        applyTotal(cell, i <= 4 ? (i === 4 ? "right" : "left") : "right");
        if (cols[i - 1]?.fmt) cell.numFmt = cols[i - 1].fmt!;
      });
      sheet.views = [{ state: "frozen", xSplit: 0, ySplit: 1 }];
    } else if (activeTab.value === "ytd") {
      const sheet = workbook.addWorksheet("Year to Date");
      const cols = [
        { header: "No", width: 5, align: "center" as const },
        { header: "Tahun", width: 8, align: "center" as const },
        { header: "Bulan", width: 14, align: "center" as const },
        { header: "Kode Cabang", width: 13, align: "center" as const },
        { header: "Nama Cabang", width: 24, align: "left" as const },
        { header: "Total Omset", width: 20, align: "right" as const, fmt: "#,##0" },
        { header: "Target", width: 20, align: "right" as const, fmt: "#,##0" },
        { header: "Ach (%)", width: 10, align: "right" as const, fmt: '0.00"%"' },
      ];
      sheet.columns = cols.map((c) => ({ width: c.width }));
      const headerRow = sheet.addRow(cols.map((c) => c.header));
      headerRow.height = 24;
      headerRow.eachCell({ includeEmpty: true }, (cell) => applyHeader(cell));

      ytdData.value.forEach((item, idx) => {
        const row = sheet.addRow([
          idx + 1,
          item.tahun,
          namaBulan(item.bulan),
          item.kode_cabang,
          item.nama_cabang,
          item.nominal,
          item.target,
          Number((item.ach || 0).toFixed(2)),
        ]);
        row.eachCell({ includeEmpty: true }, (cell, i) => {
          applyData(cell, cols[i - 1]?.align ?? "left");
          if (cols[i - 1]?.fmt) cell.numFmt = cols[i - 1].fmt!;
        });
      });

      const yt = ytdTotalSummary.value;
      const totalRow = sheet.addRow([
        "",
        "",
        "",
        "",
        "GRAND TOTAL :",
        yt.nominal,
        yt.target,
        Number((yt.ach || 0).toFixed(2)),
      ]);
      totalRow.height = 22;
      totalRow.eachCell({ includeEmpty: true }, (cell, i) => {
        applyTotal(cell, i <= 5 ? (i === 5 ? "right" : "left") : "right");
        if (cols[i - 1]?.fmt) cell.numFmt = cols[i - 1].fmt!;
      });
      sheet.views = [{ state: "frozen", xSplit: 0, ySplit: 1 }];
    }

    const tabNames: Record<string, string> = {
      daily: `Harian_${filters.cabang}_${filters.tahun}-${String(filters.bulan).padStart(2, "0")}`,
      weekly: `Mingguan_${filters.tahun}-${String(filters.bulan).padStart(2, "0")}`,
      monthly: `Bulanan_${filters.tahun}-${String(filters.bulan).padStart(2, "0")}`,
      ytd: `YTD_${filters.cabang}_${filters.tahun}`,
    };
    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Laporan_Achievement_${tabNames[activeTab.value] ?? activeTab.value}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Data berhasil diekspor.");
  } catch (error) {
    console.error(error);
    toast.error("Gagal mengekspor data.");
  }
};

// --- Input Target Dialog ---
const generateFourWeeks = (year: number, month: number) => {
  const lastDay = new Date(year, month, 0).getDate();
  const strMonth = String(month).padStart(2, "0");

  return [
    {
      minggu: 1,
      start_date: `${year}-${strMonth}-01`,
      end_date: `${year}-${strMonth}-07`,
      label: "Minggu 1 (Tgl 1 - 7)",
      nominal: 0,
    },
    {
      minggu: 2,
      start_date: `${year}-${strMonth}-08`,
      end_date: `${year}-${strMonth}-14`,
      label: "Minggu 2 (Tgl 8 - 14)",
      nominal: 0,
    },
    {
      minggu: 3,
      start_date: `${year}-${strMonth}-15`,
      end_date: `${year}-${strMonth}-21`,
      label: "Minggu 3 (Tgl 15 - 21)",
      nominal: 0,
    },
    {
      minggu: 4,
      start_date: `${year}-${strMonth}-22`,
      end_date: `${year}-${strMonth}-${String(lastDay).padStart(2, "0")}`,
      label: `Minggu 4 (Tgl 22 - ${lastDay})`,
      nominal: 0,
    },
  ];
};

const openTargetDialog = () => {
  targetForm.tahun = filters.tahun;
  targetForm.bulan = filters.bulan;
  targetForm.kode_gudang = filters.cabang !== "ALL" ? filters.cabang : "";
  targetForm.weeks = generateFourWeeks(filters.tahun, filters.bulan);
  showTargetDialog.value = true;
};

const fetchExistingTarget = async () => {
  if (!targetForm.kode_gudang) return;

  isFetchingTarget.value = true;
  try {
    const response = await api.get("/monitoring-achievement/target-detail", {
      params: {
        tahun: targetForm.tahun,
        bulan: targetForm.bulan,
        cabang: targetForm.kode_gudang,
      },
    });

    const existingData = response.data as ExistingTarget[];

    if (existingData && existingData.length > 0) {
      targetForm.weeks.forEach((w) => {
        const found = existingData.find((d) => d.minggu === w.minggu);
        w.nominal = found ? Number(found.nominal) : 0;
      });
      toast.info("Data target ditemukan. Menampilkan data tersimpan.");
    } else {
      targetForm.weeks.forEach((w) => (w.nominal = 0));
    }
  } catch (error) {
    console.error("Gagal menarik data target:", error);
    toast.error("Gagal mengecek data target sebelumnya.");
  } finally {
    isFetchingTarget.value = false;
  }
};

const saveTarget = async () => {
  if (!targetForm.kode_gudang) {
    toast.warning("Silakan pilih cabang terlebih dahulu.");
    return;
  }

  isSubmittingTarget.value = true;
  try {
    const payload = {
      tahun: targetForm.tahun,
      bulan: targetForm.bulan,
      kode_gudang: targetForm.kode_gudang,
      targets: targetForm.weeks.map((w) => ({
        minggu: w.minggu,
        nominal: w.nominal,
        start_date: w.start_date,
        end_date: w.end_date,
      })),
    };

    await api.post("/monitoring-achievement/save-target", payload);

    toast.success("Target berhasil disimpan!");
    showTargetDialog.value = false;

    if (filters.tahun === targetForm.tahun && filters.bulan === targetForm.bulan) {
      fetchData();
    }
  } catch (err: unknown) {
    const error = err as AxiosError<{ message: string }>;
    toast.error(error.response?.data?.message || "Gagal menyimpan target.");
  } finally {
    isSubmittingTarget.value = false;
  }
};

const totalTargetInput = computed(() =>
  targetForm.weeks.reduce((sum, item) => sum + (Number(item.nominal) || 0), 0)
);

onMounted(() => {
  fetchCabangOptions();
  fetchData();
});

watch(activeTab, (newTab) => {
  if ((newTab === "daily" || newTab === "ytd") && authStore.user?.cabang !== "KDC") {
    filters.cabang = authStore.user?.cabang || "";
  }
});

watch(
  () => [targetForm.tahun, targetForm.bulan, targetForm.kode_gudang],
  async ([newTahun, newBulan, newGudang], [oldTahun, oldBulan]) => {
    if (newTahun !== oldTahun || newBulan !== oldBulan) {
      targetForm.weeks = generateFourWeeks(Number(newTahun), Number(newBulan));
    }
    if (newGudang) {
      await fetchExistingTarget();
    } else {
      targetForm.weeks.forEach((w) => (w.nominal = 0));
    }
  }
);

watch([filters, activeTab], fetchData, { deep: true });
</script>

<template>
  <PageLayout
    title="Laporan Monitoring Achievement"
    icon="mdi-chart-box-outline"
    :menu-id="MENU_ID"
    desktop-mode
  >
    <template #header-actions>
      <v-btn
        v-if="canInputTarget"
        size="small"
        prepend-icon="mdi-target"
        class="btn-header-action"
        @click="openTargetDialog"
      >
        Input Target
      </v-btn>
      <v-btn
        size="small"
        prepend-icon="mdi-file-excel"
        class="btn-primary-red"
        :disabled="isLoading"
        @click="exportData"
      >
        Export Excel
      </v-btn>
    </template>

    <div class="browse-content">
      <!-- Bar Navigasi Tab (Terkunci flex-shrink: 0) -->
      <div class="tabs-bar">
        <v-tabs
          v-model="activeTab"
          density="compact"
          height="36"
          color="red-darken-4"
          slider-color="red-darken-4"
        >
          <v-tab value="daily" class="kaosan-tab">
            <v-icon start size="15">mdi-calendar-today</v-icon>
            Daily
          </v-tab>
          <v-tab value="weekly" class="kaosan-tab">
            <v-icon start size="15">mdi-calendar-week</v-icon>
            Weekly
          </v-tab>
          <v-tab value="monthly" class="kaosan-tab">
            <v-icon start size="15">mdi-calendar-month</v-icon>
            Monthly
          </v-tab>
          <v-tab value="ytd" class="kaosan-tab">
            <v-icon start size="15">mdi-chart-timeline-variant</v-icon>
            Year to Date
          </v-tab>
        </v-tabs>
      </div>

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
          v-if="activeTab !== 'ytd'"
          v-model="filters.bulan"
          :items="monthOptions"
          item-title="title"
          item-value="value"
          label="Bulan"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field field-bulan"
        />
        <v-select
          v-if="activeTab === 'daily' || activeTab === 'ytd'"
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

        <!-- Toggle Cepat Kolom Detail (Khusus Tab Daily) -->
        <template v-if="activeTab === 'daily'">
          <v-divider vertical class="mx-1" style="height: 22px; align-self: center" />
          <v-btn
            size="small"
            class="btn-header-action btn-auto-width"
            :prepend-icon="expandSO ? 'mdi-chevron-left' : 'mdi-chevron-right'"
            @click="expandSO = !expandSO"
          >
            {{ expandSO ? "Ringkas Open SO" : "Detail Open SO" }}
          </v-btn>
          <v-btn
            size="small"
            class="btn-header-action btn-auto-width"
            :prepend-icon="expandPiutang ? 'mdi-chevron-left' : 'mdi-chevron-right'"
            @click="expandPiutang = !expandPiutang"
          >
            {{ expandPiutang ? "Ringkas Piutang" : "Detail Piutang" }}
          </v-btn>
        </template>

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

      <!-- KPI Summary Strip -->
      <div class="kpi-strip">
        <div class="kpi-card">
          <div class="kpi-label">
            {{ kpiCards.mode === "daily" ? "Total Omset Netto" : "Realisasi Omset Netto" }}
          </div>
          <div class="kpi-value tabular-num">Rp {{ rupiah(kpiCards.omset) }}</div>
          <div class="kpi-sub tabular-num">{{ kpiCards.omsetSub }}</div>
        </div>

        <div class="kpi-card">
          <div class="kpi-label">Target & Pencapaian</div>
          <div class="kpi-value tabular-num">Rp {{ rupiah(kpiCards.target) }}</div>
          <div class="kpi-progress-wrap">
            <div class="kpi-progress-bar">
              <div
                class="kpi-progress-fill"
                :class="pctClass(kpiCards.ach)"
                :style="{ width: `${Math.min(100, Math.max(0, kpiCards.ach))}%` }"
              />
            </div>
            <span class="kpi-pct-badge tabular-num" :class="pctClass(kpiCards.ach)">
              {{ kpiCards.ach.toFixed(2) }}%
            </span>
          </div>
        </div>

        <template v-if="kpiCards.mode === 'daily'">
          <div class="kpi-card">
            <div class="kpi-label">Open SO (Akumulasi Akhir)</div>
            <div class="kpi-value tabular-num text-orange-darken-4">
              Rp {{ rupiah(kpiCards.soAccum) }}
            </div>
            <div class="kpi-sub tabular-num">
              Total SO Harian Bulan Ini: <strong>Rp {{ rupiah(kpiCards.soToday) }}</strong>
            </div>
          </div>

          <div class="kpi-card">
            <div class="kpi-label">Sisa Piutang (Akumulasi Akhir)</div>
            <div class="kpi-value tabular-num text-red-darken-4">
              Rp {{ rupiah(kpiCards.piutangAccum) }}
            </div>
            <div class="kpi-sub tabular-num">
              Piutang Baru Bulan Ini: <strong>Rp {{ rupiah(kpiCards.piutangToday) }}</strong>
            </div>
          </div>
        </template>

        <template v-else>
          <div class="kpi-card">
            <div class="kpi-label">Selisih Realisasi vs Target</div>
            <div
              class="kpi-value tabular-num"
              :class="kpiCards.selisih >= 0 ? 'pct-good' : 'pct-low'"
            >
              {{ kpiCards.selisih >= 0 ? "+" : "-" }}Rp {{ rupiah(Math.abs(kpiCards.selisih)) }}
            </div>
            <div class="kpi-sub">
              {{ kpiCards.selisih >= 0 ? "Melampaui target" : "Kurang dari target" }}
            </div>
          </div>

          <div class="kpi-card">
            <div class="kpi-label">{{ kpiCards.countLabel }}</div>
            <div class="kpi-value tabular-num">{{ kpiCards.countValue }}</div>
            <div class="kpi-sub">Pencapaian minimal 100%</div>
          </div>
        </template>
      </div>

      <!-- Tabel Utama -->
      <div class="table-container">
        <!-- TAB 1: DAILY -->
        <AppDataTable
          v-if="activeTab === 'daily'"
          :headers="headersDaily"
          :items="dailyData"
          :loading="isLoading"
          class="desktop-table kaosan-table daily-table fill-height-table"
          density="compact"
          fixed-header
          :items-per-page="-1"
          hide-default-footer
        >
          <template #[`header.so_open_today`]="{ column }">
            <div
              class="d-flex align-center justify-end cursor-pointer"
              title="Klik untuk tampilkan/sembunyikan 30 Hari & Akumulasi"
              @click.stop="expandSO = !expandSO"
            >
              <v-icon
                size="14"
                :icon="expandSO ? 'mdi-chevron-left' : 'mdi-chevron-right'"
                class="mr-1"
              />
              <span>{{ column.title }}</span>
            </div>
          </template>

          <template #[`header.piutang_today`]="{ column }">
            <div
              class="d-flex align-center justify-end cursor-pointer"
              title="Klik untuk tampilkan/sembunyikan 30 Hari & Akumulasi"
              @click.stop="expandPiutang = !expandPiutang"
            >
              <v-icon
                size="14"
                :icon="expandPiutang ? 'mdi-chevron-left' : 'mdi-chevron-right'"
                class="mr-1"
              />
              <span>{{ column.title }}</span>
            </div>
          </template>

          <template #[`item.no`]="{ index }">
            <span class="tabular-num">{{ index + 1 }}</span>
          </template>

          <template #[`item.kode_cabang`]="{ item }">
            <span class="font-weight-bold text-red-darken-4 tabular-num">
              {{ item.kode_cabang }}
            </span>
          </template>

          <template #[`item.tanggal`]="{ item }">
            <span class="font-weight-medium tabular-num">
              {{ format(new Date(item.tanggal), "dd-MM-yyyy") }}
            </span>
          </template>

          <template
            v-for="key in [
              'omset',
              'retur_jual',
              'biaya_platform',
              'total_omset',
              'target_bulanan',
            ]"
            :key="key"
            #[`item.${key}`]="{ item }"
          >
            <span
              class="tabular-num"
              :class="{
                'font-weight-bold': key === 'total_omset',
                'text-red-darken-2':
                  (key === 'retur_jual' || key === 'biaya_platform') && Number(item[key]) > 0,
              }"
            >
              {{ rupiah(Number(item[key])) }}
            </span>
          </template>

          <template
            v-for="key in ['so_open_today', 'so_open_30days', 'so_open_accum']"
            :key="key"
            #[`item.${key}`]="{ item }"
          >
            <span class="tabular-num text-orange-darken-4 font-weight-medium">
              {{ rupiah(Number(item[key])) }}
            </span>
          </template>

          <template
            v-for="key in ['piutang_today', 'piutang_30days', 'piutang_accum']"
            :key="key"
            #[`item.${key}`]="{ item }"
          >
            <span class="tabular-num text-red-darken-4 font-weight-medium">
              {{ rupiah(Number(item[key])) }}
            </span>
          </template>

          <template #[`item.ach`]="{ item }">
            <span class="tabular-num font-weight-bold" :class="pctClass(Number(item.ach || 0))">
              {{ (Number(item.ach) || 0).toFixed(2) }}%
            </span>
          </template>

          <template v-if="dailyData.length > 0" #[`body.append`]>
            <tr class="subtotal-row font-weight-bold">
              <td colspan="5" class="text-end sticky-col-left">GRAND TOTAL :</td>
              <td class="text-end tabular-num">{{ rupiah(dailyTotalSummary.omset) }}</td>
              <td class="text-end tabular-num text-red-darken-2">
                {{ rupiah(dailyTotalSummary.retur_jual) }}
              </td>
              <td v-if="showBiayaPlatform" class="text-end tabular-num text-red-darken-2">
                {{ rupiah(dailyTotalSummary.biaya_platform) }}
              </td>
              <td class="text-end tabular-num">{{ rupiah(dailyTotalSummary.total_omset) }}</td>
              <td class="text-end tabular-num text-orange-darken-4">
                {{ rupiah(dailyTotalSummary.so_open_today) }}
              </td>
              <td v-if="expandSO" class="text-end tabular-num text-orange-darken-4">
                {{ rupiah(dailyTotalSummary.so_open_30days) }}
              </td>
              <td v-if="expandSO" class="text-end tabular-num text-orange-darken-4">
                {{ rupiah(dailyTotalSummary.so_open_accum) }}
              </td>
              <td class="text-end tabular-num text-red-darken-4">
                {{ rupiah(dailyTotalSummary.piutang_today) }}
              </td>
              <td v-if="expandPiutang" class="text-end tabular-num text-red-darken-4">
                {{ rupiah(dailyTotalSummary.piutang_30days) }}
              </td>
              <td v-if="expandPiutang" class="text-end tabular-num text-red-darken-4">
                {{ rupiah(dailyTotalSummary.piutang_accum) }}
              </td>
              <td class="text-end tabular-num">{{ rupiah(dailyTotalSummary.target_bulanan) }}</td>
              <td class="text-end tabular-num" :class="pctClass(dailyTotalSummary.ach)">
                {{ (dailyTotalSummary.ach || 0).toFixed(2) }}%
              </td>
            </tr>
          </template>
        </AppDataTable>

        <!-- TAB 2: WEEKLY -->
        <div v-else-if="activeTab === 'weekly'" class="weekly-wrapper">
          <table class="weekly-table">
            <thead>
              <tr class="header-row-1">
                <th rowspan="2" class="th-ident sticky-col col-w-no">No</th>
                <th rowspan="2" class="th-ident sticky-col col-w-kode">Kode</th>
                <th rowspan="2" class="th-ident sticky-col col-w-nama text-left">Nama Cabang</th>
                <th colspan="3" class="th-grp-w1 text-center">Minggu 1</th>
                <th colspan="3" class="th-grp-w2 text-center">Minggu 2</th>
                <th colspan="3" class="th-grp-w3 text-center">Minggu 3</th>
                <th colspan="3" class="th-grp-w4 text-center">Minggu 4</th>
                <th colspan="3" class="th-grp-w5 text-center">Minggu 5</th>
                <th colspan="3" class="th-grp-wtot text-center">Total</th>
              </tr>
              <tr class="header-row-2">
                <template v-for="w in 6" :key="w">
                  <th :class="`th-sub-w${w} text-end`" style="min-width: 105px">Omset</th>
                  <th :class="`th-sub-w${w} text-end`" style="min-width: 105px">Target</th>
                  <th :class="`th-sub-w${w} text-center`" style="min-width: 66px">Ach(%)</th>
                </template>
              </tr>
            </thead>
            <tbody>
              <tr v-if="isLoading">
                <td colspan="21" class="text-center py-6">Memuat data mingguan...</td>
              </tr>
              <tr v-else-if="weeklyData.length === 0">
                <td colspan="21" class="text-center py-6">Tidak ada data pada periode ini.</td>
              </tr>
              <template v-else>
                <tr v-for="(item, index) in weeklyData" :key="item.kode_cabang" class="data-row">
                  <td class="text-center sticky-col col-w-no tabular-num">{{ index + 1 }}</td>
                  <td
                    class="text-center sticky-col col-w-kode font-weight-bold text-red-darken-4 tabular-num"
                  >
                    {{ item.kode_cabang }}
                  </td>
                  <td class="sticky-col col-w-nama font-weight-medium">{{ item.nama_cabang }}</td>

                  <template v-for="w in 5" :key="w">
                    <td class="text-end tabular-num">{{ rupiah(getWeekNominal(item, w)) }}</td>
                    <td class="text-end tabular-num">{{ rupiah(getWeekTarget(item, w)) }}</td>
                    <td class="text-center tabular-num font-weight-bold">
                      <span
                        :class="
                          pctClass(
                            getWeekTarget(item, w) > 0
                              ? (getWeekNominal(item, w) / getWeekTarget(item, w)) * 100
                              : 0
                          )
                        "
                      >
                        {{
                          (getWeekTarget(item, w) > 0
                            ? (getWeekNominal(item, w) / getWeekTarget(item, w)) * 100
                            : 0
                          ).toFixed(2)
                        }}%
                      </span>
                    </td>
                  </template>

                  <td class="text-end font-weight-bold tabular-num">
                    {{ rupiah(item.total_nominal) }}
                  </td>
                  <td class="text-end font-weight-bold tabular-num">
                    {{ rupiah(item.total_target) }}
                  </td>
                  <td class="text-center font-weight-bold tabular-num">
                    <span
                      :class="
                        pctClass(
                          item.total_target > 0 ? (item.total_nominal / item.total_target) * 100 : 0
                        )
                      "
                    >
                      {{
                        (item.total_target > 0
                          ? (item.total_nominal / item.total_target) * 100
                          : 0
                        ).toFixed(2)
                      }}%
                    </span>
                  </td>
                </tr>
              </template>
            </tbody>
            <tfoot v-if="weeklyData.length > 0">
              <tr class="subtotal-row font-weight-bold">
                <td colspan="3" class="text-end sticky-col col-w-total-left">GRAND TOTAL :</td>
                <template v-for="w in 5" :key="w">
                  <td class="text-end tabular-num">{{ rupiah(getSummaryNominal(w)) }}</td>
                  <td class="text-end tabular-num">{{ rupiah(getSummaryTarget(w)) }}</td>
                  <td class="text-center tabular-num" :class="pctClass(getSummaryAch(w))">
                    {{ getSummaryAch(w).toFixed(2) }}%
                  </td>
                </template>
                <td class="text-end tabular-num">{{ rupiah(weeklyTotalSummary.total_nominal) }}</td>
                <td class="text-end tabular-num">{{ rupiah(weeklyTotalSummary.total_target) }}</td>
                <td
                  class="text-center tabular-num"
                  :class="pctClass(weeklyTotalSummary.total_ach || 0)"
                >
                  {{ (weeklyTotalSummary.total_ach || 0).toFixed(2) }}%
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        <!-- TAB 3: MONTHLY -->
        <AppDataTable
          v-else-if="activeTab === 'monthly'"
          :headers="headersMonthly"
          :items="monthlyData"
          :loading="isLoading"
          class="desktop-table kaosan-table fill-height-table"
          density="compact"
          fixed-header
          :items-per-page="-1"
          hide-default-footer
        >
          <template #[`item.no`]="{ index }">
            <span class="tabular-num">{{ index + 1 }}</span>
          </template>
          <template #[`item.bulan`]="{ item }">
            {{ namaBulan(item.bulan) }}
          </template>
          <template #[`item.kode_cabang`]="{ item }">
            <span class="font-weight-bold text-red-darken-4 tabular-num">
              {{ item.kode_cabang }}
            </span>
          </template>
          <template #[`item.nominal`]="{ item }">
            <span class="tabular-num font-weight-medium">{{ rupiah(item.nominal) }}</span>
          </template>
          <template #[`item.target`]="{ item }">
            <span class="tabular-num">{{ rupiah(item.target) }}</span>
          </template>
          <template #[`item.ach`]="{ item }">
            <span class="tabular-num font-weight-bold" :class="pctClass(Number(item.ach || 0))">
              {{ (Number(item.ach) || 0).toFixed(2) }}%
            </span>
          </template>

          <template v-if="monthlyData.length > 0" #[`body.append`]>
            <tr class="subtotal-row font-weight-bold">
              <td colspan="5" class="text-end">GRAND TOTAL :</td>
              <td class="text-end tabular-num">{{ rupiah(monthlyTotalSummary.nominal) }}</td>
              <td class="text-end tabular-num">{{ rupiah(monthlyTotalSummary.target) }}</td>
              <td class="text-end tabular-num" :class="pctClass(monthlyTotalSummary.ach)">
                {{ (monthlyTotalSummary.ach || 0).toFixed(2) }}%
              </td>
            </tr>
          </template>
        </AppDataTable>

        <!-- TAB 4: YEAR TO DATE -->
        <AppDataTable
          v-else
          :headers="headersYtd"
          :items="ytdData"
          :loading="isLoading"
          class="desktop-table kaosan-table fill-height-table"
          density="compact"
          fixed-header
          :items-per-page="-1"
          hide-default-footer
        >
          <template #[`item.no`]="{ index }">
            <span class="tabular-num">{{ index + 1 }}</span>
          </template>
          <template #[`item.bulan`]="{ item }">
            <span class="font-weight-medium">{{ namaBulan(item.bulan) }}</span>
          </template>
          <template #[`item.nominal`]="{ item }">
            <span class="tabular-num font-weight-medium">{{ rupiah(item.nominal) }}</span>
          </template>
          <template #[`item.target`]="{ item }">
            <span class="tabular-num">{{ rupiah(item.target) }}</span>
          </template>
          <template #[`item.ach`]="{ item }">
            <span class="tabular-num font-weight-bold" :class="pctClass(Number(item.ach || 0))">
              {{ (Number(item.ach) || 0).toFixed(2) }}%
            </span>
          </template>

          <template v-if="ytdData.length > 0" #[`body.append`]>
            <tr class="subtotal-row font-weight-bold">
              <td colspan="4" class="text-end">GRAND TOTAL :</td>
              <td class="text-end tabular-num">{{ rupiah(ytdTotalSummary.nominal) }}</td>
              <td class="text-end tabular-num">{{ rupiah(ytdTotalSummary.target) }}</td>
              <td class="text-end tabular-num" :class="pctClass(ytdTotalSummary.ach)">
                {{ (ytdTotalSummary.ach || 0).toFixed(2) }}%
              </td>
            </tr>
          </template>
        </AppDataTable>
      </div>
    </div>

    <!-- Dialog Input Target Store -->
    <v-dialog v-model="showTargetDialog" max-width="540px" persistent>
      <v-card class="dialog-card rounded-lg overflow-hidden">
        <div class="dialog-header">
          <div class="d-flex align-center ga-2">
            <v-icon size="18" color="white">mdi-target</v-icon>
            <span>Input Target Omset Store</span>
          </div>
          <v-btn
            icon="mdi-close"
            variant="text"
            size="small"
            color="white"
            :disabled="isSubmittingTarget"
            @click="showTargetDialog = false"
          />
        </div>

        <v-card-text class="pa-4">
          <v-row dense>
            <v-col cols="3">
              <v-select
                v-model="targetForm.tahun"
                :items="yearOptions"
                label="Tahun"
                density="compact"
                variant="outlined"
                hide-details
                class="form-field"
              />
            </v-col>
            <v-col cols="4">
              <v-select
                v-model="targetForm.bulan"
                :items="monthOptions"
                item-title="title"
                item-value="value"
                label="Bulan"
                density="compact"
                variant="outlined"
                hide-details
                class="form-field"
              />
            </v-col>
            <v-col cols="5">
              <v-select
                v-model="targetForm.kode_gudang"
                :items="cabangOptions.filter((c) => c.kode !== 'ALL')"
                item-title="nama"
                item-value="kode"
                label="Cabang / Store *"
                density="compact"
                variant="outlined"
                hide-details
                class="form-field"
              />
            </v-col>
          </v-row>

          <div class="d-flex align-center justify-space-between mt-4 mb-2">
            <span class="section-label">Rincian Target Mingguan</span>
            <v-progress-circular
              v-if="isFetchingTarget"
              indeterminate
              size="16"
              width="2"
              color="red-darken-4"
            />
          </div>

          <div class="week-list">
            <div v-for="(week, index) in targetForm.weeks" :key="index" class="week-row">
              <span class="week-label">{{ week.label }}</span>
              <v-text-field
                :model-value="week.nominal ? week.nominal.toLocaleString('id-ID') : ''"
                prefix="Rp"
                placeholder="0"
                density="compact"
                variant="outlined"
                hide-details
                :disabled="isFetchingTarget"
                class="form-field text-right-input"
                style="width: 220px"
                @update:model-value="
                  (val) => (week.nominal = Number(String(val).replace(/[^0-9]/g, '')) || 0)
                "
              />
            </div>
          </div>

          <div class="total-target-box mt-3">
            <span>Total Target Bulan {{ namaBulan(targetForm.bulan) }} {{ targetForm.tahun }}</span>
            <span class="total-target-val tabular-num">Rp {{ rupiah(totalTargetInput) }}</span>
          </div>
        </v-card-text>

        <v-card-actions class="pa-3 dialog-actions">
          <v-spacer />
          <v-btn
            size="small"
            class="btn-header-action"
            :disabled="isSubmittingTarget"
            @click="showTargetDialog = false"
          >
            Batal
          </v-btn>
          <v-btn
            size="small"
            class="btn-primary-red"
            prepend-icon="mdi-content-save"
            :loading="isSubmittingTarget"
            :disabled="isFetchingTarget"
            @click="saveTarget"
          >
            Simpan Target
          </v-btn>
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

/* Tab Navigasi (Terkunci flex-shrink: 0) */
.tabs-bar {
  flex-shrink: 0;
  padding: 0 12px;
  background-color: rgb(var(--v-theme-surface));
  border-bottom: 1px solid rgba(183, 28, 28, 0.15);
}

.kaosan-tab {
  font-size: 11.5px !important;
  font-weight: 700 !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  min-height: 36px !important;
}

/* Filter Bar (Rapat & Presisi) */
.filter-section {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 6px !important;
  padding: 6px 12px !important;
  min-height: 38px !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
  border-bottom: 1px solid rgba(183, 28, 28, 0.15) !important;
}

.filter-section :deep(.field-tahun) {
  width: 92px !important;
  min-width: 92px !important;
  flex: 0 0 92px !important;
}

.filter-section :deep(.field-bulan) {
  width: 125px !important;
  min-width: 125px !important;
  flex: 0 0 125px !important;
}

.filter-section :deep(.field-cabang) {
  width: 195px !important;
  min-width: 195px !important;
  flex: 0 0 195px !important;
}

/* Pastikan inner control & field mengikuti lebar penuh agar tidak menyisakan gap kosong */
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

.form-field :deep(input),
.form-field :deep(.v-label) {
  font-size: 11px !important;
}

.text-right-input :deep(input) {
  text-align: right !important;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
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
}

.kaosan-table :deep(thead) {
  position: sticky;
  top: 0;
  z-index: 10 !important;
}

.kaosan-table :deep(thead tr th) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 34px !important;
  border-bottom: 2px solid #8e0000 !important;
  border-right: 1px solid rgba(255, 255, 255, 0.18) !important;
  white-space: nowrap;
}

.kaosan-table :deep(tbody tr td) {
  font-size: 11px !important;
  height: 28px !important;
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

/* Sticky Left 5 Kolom di Daily Table */
.daily-table :deep(thead th:nth-child(1)),
.daily-table :deep(tbody td:nth-child(1)) {
  position: sticky !important;
  left: 0;
  min-width: 44px;
  max-width: 44px;
}
.daily-table :deep(thead th:nth-child(2)),
.daily-table :deep(tbody td:nth-child(2)) {
  position: sticky !important;
  left: 44px;
  min-width: 68px;
  max-width: 68px;
}
.daily-table :deep(thead th:nth-child(3)),
.daily-table :deep(tbody td:nth-child(3)) {
  position: sticky !important;
  left: 112px;
  min-width: 160px;
  max-width: 160px;
}
.daily-table :deep(thead th:nth-child(4)),
.daily-table :deep(tbody td:nth-child(4)) {
  position: sticky !important;
  left: 272px;
  min-width: 56px;
  max-width: 56px;
}
.daily-table :deep(thead th:nth-child(5)),
.daily-table :deep(tbody td:nth-child(5)) {
  position: sticky !important;
  left: 328px;
  min-width: 92px;
  max-width: 92px;
  border-right: 2px solid rgba(183, 28, 28, 0.25) !important;
}

.daily-table :deep(tbody td:nth-child(-n + 5)) {
  z-index: 2;
  background-color: rgb(var(--v-theme-surface));
}

.daily-table :deep(thead th:nth-child(-n + 5)) {
  z-index: 12 !important;
}

/* Sticky Footer Grand Total */
.kaosan-table :deep(tr.subtotal-row td),
.weekly-table tfoot tr.subtotal-row td {
  position: sticky !important;
  bottom: 0;
  z-index: 5;
  background-color: #f3f4f6 !important;
  box-shadow: 0 -2px 4px rgba(0, 0, 0, 0.08);
  border-top: 1.5px solid rgba(183, 28, 28, 0.35) !important;
  border-bottom: 1.5px solid rgba(183, 28, 28, 0.35) !important;
  height: 30px !important;
  font-size: 11px !important;
}

.daily-table :deep(tr.subtotal-row td.sticky-col-left),
.weekly-table tfoot tr.subtotal-row td.col-w-total-left {
  left: 0;
  z-index: 7 !important;
  border-right: 2px solid rgba(183, 28, 28, 0.25) !important;
}

/* Tabel Weekly */
.weekly-wrapper {
  flex: 1 1 0;
  min-height: 0;
  overflow: auto;
  border: 1px solid rgba(183, 28, 28, 0.22);
  border-radius: 8px;
  background-color: rgb(var(--v-theme-surface));
}

.weekly-table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 11px;
}

.weekly-table th,
.weekly-table td {
  padding: 0 8px;
  height: 28px;
  border-right: 1px solid rgba(var(--v-theme-on-surface), 0.1);
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.1);
  white-space: nowrap;
}

.weekly-table thead {
  position: sticky;
  top: 0;
  z-index: 10;
}

.weekly-table thead tr.header-row-1 th {
  position: sticky;
  top: 0;
  height: 30px;
  color: #ffffff;
  font-weight: 700;
  text-transform: uppercase;
  border-right: 1px solid rgba(255, 255, 255, 0.25);
  border-bottom: 1px solid rgba(255, 255, 255, 0.25);
}

.weekly-table thead tr.header-row-2 th {
  position: sticky;
  top: 30px;
  height: 28px;
  color: #ffffff;
  font-weight: 700;
  text-transform: uppercase;
  border-right: 1px solid rgba(255, 255, 255, 0.25);
  border-bottom: 2px solid rgba(0, 0, 0, 0.15);
}

.weekly-table th.th-ident {
  background-color: #b71c1c !important;
  z-index: 12 !important;
}

.th-grp-w1 {
  background-color: #1565c0;
}
.th-sub-w1 {
  background-color: #1e88e5;
}
.th-grp-w2 {
  background-color: #2e7d32;
}
.th-sub-w2 {
  background-color: #43a047;
}
.th-grp-w3 {
  background-color: #ef6c00;
}
.th-sub-w3 {
  background-color: #fb8c00;
}
.th-grp-w4 {
  background-color: #6a1b9a;
}
.th-sub-w4 {
  background-color: #8e24aa;
}
.th-grp-w5 {
  background-color: #00695c;
}
.th-sub-w5 {
  background-color: #00897b;
}
.th-grp-wtot {
  background-color: #8e0000;
}
.th-sub-w6 {
  background-color: #c62828;
}

.weekly-table .sticky-col {
  position: sticky;
  z-index: 2;
  background-color: rgb(var(--v-theme-surface));
}

.col-w-no {
  left: 0;
  width: 42px;
  min-width: 42px;
}
.col-w-kode {
  left: 42px;
  width: 68px;
  min-width: 68px;
}
.col-w-nama {
  left: 110px;
  width: 170px;
  min-width: 170px;
  border-right: 2px solid rgba(183, 28, 28, 0.25) !important;
}

.weekly-table tbody tr.data-row:nth-child(even) td {
  background-color: #fafafa;
}

.weekly-table tbody tr.data-row:hover td {
  background-color: #ffebee !important;
}

/* Status Persentase */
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

/* Dialog Input Target */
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

.section-label {
  font-size: 11.5px;
  font-weight: 700;
  color: #b71c1c;
}

.week-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.week-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid rgba(183, 28, 28, 0.14);
  background-color: rgba(183, 28, 28, 0.02);
}

.week-label {
  font-size: 11.5px;
  font-weight: 600;
}

.total-target-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  border-radius: 8px;
  background-color: rgba(183, 28, 28, 0.08);
  border-left: 3px solid #b71c1c;
  font-size: 11.5px;
  font-weight: 700;
}

.total-target-val {
  font-size: 14px;
  font-weight: 800;
  color: #b71c1c;
}

.dialog-actions {
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  background-color: rgba(183, 28, 28, 0.03);
}
</style>
