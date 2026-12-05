<script setup lang="ts">
import { ref, reactive, onMounted, computed, watch } from "vue";
import type { CSSProperties } from "vue";
import { useRouter, onBeforeRouteLeave } from "vue-router";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import api from "@/services/api";
import { format, subDays, parseISO } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import type { AxiosError } from "axios";
import axios from "axios";
import AppDataTable from "@/components/AppDataTable.vue";
import { formatRupiah } from "@/utils/formatRupiah";
import { buildStyledWorkbook } from "@/utils/excelExport";
import type { ExportColumn } from "@/utils/excelExport";

// Interface Header (Resize)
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

interface SetoranHeader {
  Nomor: string;
  // Pastikan field Tanggal didefinisikan agar bisa diakses
  Tanggal?: string;
  Otomatis: string;
  Sisa: number;
  [key: string]: unknown;
}

interface SetoranDetail {
  TglBayar: string;
  Invoice: string;
  TglInvoice: string;
  JatuhTempo: string;
  Nominal: number;
  Bayar: number;
  Keterangan: string;
}

// Baris export detail = kolom header + satu baris pembayaran
interface SetoranExportLine extends SetoranHeader {
  TglBayar: string | null;
  Invoice: string | null;
  TglInvoice: string | null;
  JatuhTempo: string | null; // sudah diformat dd/MM/yyyy dari server
  NominalInvoice: number | null;
  Bayar: number | null;
  KeteranganDetail: string | null;
}

interface CabangItem {
  kode: string;
  nama: string;
}

const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();
const MENU_ID = "51";

// --- State ---
const masterData = ref<SetoranHeader[]>([]);
const details = ref<Record<string, SetoranDetail[]>>({});
const loading = ref(true);
const loadingDetails = ref(new Set<string>());
const selected = ref<SetoranHeader[]>([]);
const expanded = ref<string[]>([]);
const cabangList = ref<CabangItem[]>([]);
const deleteLoading = ref(false);
const search = ref("");
let searchTimeout: ReturnType<typeof setTimeout>;

const SESSION_STATE_KEY = "setoran_bayar_browse_state";
const savedSession = sessionStorage.getItem(SESSION_STATE_KEY);
const parsedSession = savedSession ? JSON.parse(savedSession) : null;

const filters = reactive({
  startDate: parsedSession?.startDate ?? format(subDays(new Date(), 7), "yyyy-MM-dd"),
  endDate: parsedSession?.endDate ?? format(new Date(), "yyyy-MM-dd"),
  cabang: parsedSession?.cabang ?? ((authStore.user?.cabang || "") as string),
  search: parsedSession?.search ?? "",
});

const isConfirmDialogVisible = ref(false);
const confirmDialogText = ref("");
const isMounted = ref(false);

// --- Computed ---
const isSingleSelected = computed(() => selected.value.length === 1);
const selectedRow = computed(() => (isSingleSelected.value ? selected.value[0] : null));
const canBeEdited = computed(() => {
  if (selected.value.length !== 1) return false;
  const item = selected.value[0];
  return item.Otomatis !== "YA";
});

// --- Header Definisi (Ref & Width Angka) ---
const headers = ref<DataTableHeader[]>([
  { title: "", key: "data-table-expand", width: 50, fixed: true },
  { title: "Nomor", key: "Nomor", width: 180, fixed: true },
  { title: "Tanggal", key: "Tanggal", width: 120 },
  { title: "Jenis Bayar", key: "JenisBayar", width: 120 },
  { title: "Nominal", key: "Nominal", width: 150 },
  { title: "Dibayarkan", key: "diBayarkan", width: 150 },
  { title: "Sisa", key: "Sisa", width: 150 },
  { title: "Posting", key: "Posting", align: "center", width: 100 },
  { title: "No SO", key: "NoSO", width: 180 },
  { title: "Kd Cus", key: "KdCus", width: 120 },
  { title: "Customer", key: "Customer", width: 250 },
  { title: "Alamat", key: "Alamat", width: 350 },
  { title: "Kota", key: "Kota", width: 150 },
  { title: "Telepon", key: "Telepon", width: 150 },
  { title: "Akun", key: "Akun", width: 120 },
  { title: "No Rekening", key: "NoRekening", width: 150 },
  { title: "Nama Bank", key: "NamaBank", width: 250 },
  { title: "Tgl Transfer", key: "TglTransfer", width: 120 },
  { title: "No Giro", key: "NoGiro", width: 150 },
  { title: "Tgl Giro", key: "TglGiro", width: 120 },
  { title: "Jatuh Tempo", key: "TglJatuhTempo", width: 120 },
  { title: "Keterangan", key: "Keterangan", width: 300 },
  { title: "Otomatis", key: "Otomatis", align: "center", width: 100 },
  { title: "Closing", key: "Closing", align: "center", width: 100 },
  { title: "User Create", key: "UserCreate", width: 150 },
  { title: "Date Create", key: "DateCreate", width: 150 },
  { title: "User Modified", key: "UserModified", width: 150 },
  { title: "Date Modified", key: "DateModified", width: 150 },
]);

const detailHeaders = [
  { title: "Tgl Bayar", key: "TglBayar", width: "120px" },
  { title: "Invoice", key: "Invoice", width: "180px" },
  { title: "Tgl Invoice", key: "TglInvoice", width: "120px" },
  { title: "Jatuh Tempo", key: "JatuhTempo", width: "120px" },
  { title: "Nominal", key: "Nominal", align: "end", width: 150 },
  { title: "Bayar", key: "Bayar", align: "end", width: 150 },
  { title: "Keterangan", key: "Keterangan", width: 200 },
] as const;

// --- Logic Resize Column ---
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

// --- Sticky header untuk kolom freeze (header kustom tidak menempel otomatis) ---
interface FixedColumnLike {
  key?: string | null;
  fixed?: boolean | string;
  fixedOffset?: number;
  width?: number | string;
}

const fixedHeaderStyle = (
  cols: FixedColumnLike[],
  key: string | null | undefined
): CSSProperties => {
  const idx = cols.findIndex((c) => c.key === key);
  const col = idx >= 0 ? cols[idx] : undefined;
  if (!col || !col.fixed) return {};

  const left =
    typeof col.fixedOffset === "number"
      ? col.fixedOffset
      : cols
          .slice(0, idx)
          .filter((c) => c.fixed)
          .reduce((sum, c) => sum + (Number(c.width) || 0), 0);

  return { position: "sticky", left: `${left}px`, zIndex: 4 };
};

// --- Logic Selected Row ---
const handleRowClick = (_event: Event, { item }: { item: SetoranHeader }) => {
  selected.value = [item];
};

// --- Methods ---
// --- Fungsi Menyimpan State ke Session Storage ---
const saveStateToSession = () => {
  const stateToSave = {
    startDate: filters.startDate,
    endDate: filters.endDate,
    cabang: filters.cabang,
    search: search.value, // Simpan teks dari field search lokal
  };
  sessionStorage.setItem(SESSION_STATE_KEY, JSON.stringify(stateToSave));
};

const fetchCabangList = async () => {
  try {
    const response = await api.get("/setoran-bayar/lookup/cabang");
    cabangList.value = response.data;
  } catch (error: unknown) {
    // [FIX] Gunakan unknown
    let msg = "Gagal memuat daftar cabang.";
    if (axios.isAxiosError(error)) msg = error.response?.data?.message || msg;
    toast.error(msg); // [FIX] Hanya kirim string
  }
};

let fetchSeq = 0;

const fetchMasterData = async () => {
  const seq = ++fetchSeq;
  loading.value = true;
  selected.value = [];
  expanded.value = [];
  details.value = {}; // cache detail lama tidak boleh ikut
  try {
    const response = await api.get("/setoran-bayar", { params: filters });
    if (seq !== fetchSeq) return; // response lama, abaikan
    masterData.value = response.data;
  } catch (error) {
    if (seq !== fetchSeq) return;
    const axiosError = error as AxiosError<{ message: string }>;
    toast.error(axiosError.response?.data?.message || "Gagal mengambil data.");
  } finally {
    if (seq === fetchSeq) loading.value = false;
  }
};

const loadDetails = async (newlyExpandedItems: SetoranHeader[]) => {
  const itemToLoad = newlyExpandedItems.find(
    (item) => !details.value[item.Nomor] && !loadingDetails.value.has(item.Nomor)
  );
  if (!itemToLoad) return;

  const nomorToLoad = itemToLoad.Nomor;
  loadingDetails.value.add(nomorToLoad);
  try {
    const response = await api.get(`/setoran-bayar/details/${nomorToLoad}`);
    details.value[nomorToLoad] = response.data;
  } catch (err: unknown) {
    if (axios.isAxiosError(err)) {
      toast.error(
        `Gagal memuat detail untuk ${nomorToLoad}: ${err.response?.data?.message || err.message}`
      );
    } else {
      toast.error(`Gagal memuat detail untuk ${nomorToLoad}`);
    }
    expanded.value = expanded.value.filter((k) => k !== nomorToLoad);
  } finally {
    loadingDetails.value.delete(nomorToLoad);
  }
};

// const showDeleteConfirmation = () => {
//   if (!selectedRow.value) return;
//   // Validasi tambahan jika perlu (misal status closing)
//   confirmDialogText.value = `Yakin ingin menghapus Setoran ${selectedRow.value.Nomor}?`;
//   isConfirmDialogVisible.value = true;
// };

const executeDelete = async () => {
  if (!selectedRow.value) return;
  deleteLoading.value = true;
  try {
    const response = await api.delete(`/setoran-bayar/${selectedRow.value.Nomor}`);
    toast.success(response.data.message);
    fetchMasterData();
    selected.value = [];
  } catch (error) {
    const err = error as AxiosError<{ message: string }>;
    toast.error(err.response?.data?.message || "Gagal menghapus data.");
  } finally {
    deleteLoading.value = false;
    isConfirmDialogVisible.value = false;
  }
};

const closeConfirmDialog = () => {
  isConfirmDialogVisible.value = false;
};

// --- Fungsi Export Data ---
type CellValue = string | number;

const txt = (v: unknown): string => (v === null || v === undefined ? "" : String(v));
const numVal = (v: unknown): number => Number(v ?? 0) || 0;

const fmtDate = (v: unknown): string => {
  if (!v) return "";
  try {
    return format(parseISO(String(v)), "dd/MM/yyyy");
  } catch {
    return "";
  }
};

const fmtDateTime = (v: unknown): string => {
  if (!v) return "";
  try {
    return format(parseISO(String(v)), "dd/MM/yyyy HH:mm:ss");
  } catch {
    return "";
  }
};

const formatDateIndo = (dateString: string | Date | null | undefined) => {
  if (!dateString) return "";
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
};

// Pengganti warna baris di halaman (merah = belum lunas, biru = otomatis)
const statusLabel = (item: SetoranHeader): string => {
  if (item.Sisa !== 0) return "Belum Lunas";
  if (item.Otomatis === "YA") return "Otomatis";
  return "";
};

interface HeaderColDef {
  col: ExportColumn;
  value: (item: SetoranHeader) => CellValue;
}

const HEADER_COLS: HeaderColDef[] = [
  { col: { header: "Nomor", key: "Nomor", width: 20 }, value: (i) => txt(i.Nomor) },
  {
    col: { header: "Tanggal", key: "Tanggal", width: 13, align: "center" },
    value: (i) => fmtDate(i.Tanggal),
  },
  {
    col: { header: "Jenis Bayar", key: "JenisBayar", width: 14, align: "center" },
    value: (i) => txt(i.JenisBayar),
  },
  {
    col: { header: "Nominal", key: "Nominal", width: 16, numFmt: "#,##0", sum: true },
    value: (i) => numVal(i.Nominal),
  },
  {
    col: { header: "Dibayarkan", key: "diBayarkan", width: 16, numFmt: "#,##0", sum: true },
    value: (i) => numVal(i.diBayarkan),
  },
  {
    col: { header: "Sisa", key: "Sisa", width: 16, numFmt: "#,##0", sum: true },
    value: (i) => numVal(i.Sisa),
  },
  {
    col: { header: "Status", key: "Status", width: 14, align: "center" },
    value: (i) => statusLabel(i),
  },
  {
    col: { header: "Posting", key: "Posting", width: 12, align: "center" },
    value: (i) => txt(i.Posting),
  },
  { col: { header: "No SO", key: "NoSO", width: 18 }, value: (i) => txt(i.NoSO) },
  {
    col: { header: "Kd Cus", key: "KdCus", width: 12, align: "center" },
    value: (i) => txt(i.KdCus),
  },
  { col: { header: "Customer", key: "Customer", width: 28 }, value: (i) => txt(i.Customer) },
  {
    col: { header: "Alamat", key: "Alamat", width: 35, wrap: true },
    value: (i) => txt(i.Alamat),
  },
  { col: { header: "Kota", key: "Kota", width: 15 }, value: (i) => txt(i.Kota) },
  { col: { header: "Telepon", key: "Telepon", width: 15 }, value: (i) => txt(i.Telepon) },
  {
    col: { header: "Akun", key: "Akun", width: 12, align: "center" },
    value: (i) => txt(i.Akun),
  },
  {
    col: { header: "No Rekening", key: "NoRekening", width: 16 },
    value: (i) => txt(i.NoRekening),
  },
  { col: { header: "Nama Bank", key: "NamaBank", width: 22 }, value: (i) => txt(i.NamaBank) },
  {
    col: { header: "Tgl Transfer", key: "TglTransfer", width: 13, align: "center" },
    value: (i) => fmtDate(i.TglTransfer),
  },
  { col: { header: "No Giro", key: "NoGiro", width: 15 }, value: (i) => txt(i.NoGiro) },
  {
    col: { header: "Tgl Giro", key: "TglGiro", width: 13, align: "center" },
    value: (i) => fmtDate(i.TglGiro),
  },
  {
    col: { header: "Jatuh Tempo", key: "TglJatuhTempo", width: 13, align: "center" },
    value: (i) => fmtDate(i.TglJatuhTempo),
  },
  {
    col: { header: "Keterangan", key: "Keterangan", width: 30, wrap: true },
    value: (i) => txt(i.Keterangan),
  },
  {
    col: { header: "Otomatis", key: "Otomatis", width: 10, align: "center" },
    value: (i) => (i.Otomatis === "YA" ? "YA" : ""),
  },
  {
    col: { header: "Closing", key: "Closing", width: 10, align: "center" },
    value: (i) => (i.Closing === "Y" ? "YA" : ""),
  },
  {
    col: { header: "User Create", key: "UserCreate", width: 14, align: "center" },
    value: (i) => txt(i.UserCreate),
  },
  {
    col: { header: "Date Create", key: "DateCreate", width: 19, align: "center" },
    value: (i) => fmtDateTime(i.DateCreate),
  },
  {
    col: { header: "User Modified", key: "UserModified", width: 14, align: "center" },
    value: (i) => txt(i.UserModified),
  },
  {
    col: { header: "Date Modified", key: "DateModified", width: 19, align: "center" },
    value: (i) => fmtDateTime(i.DateModified),
  },
];

// Kolom header yang ikut di export detail (ditulis sekali per dokumen)
const DETAIL_HEADER_KEYS = [
  "Nomor",
  "Tanggal",
  "JenisBayar",
  "Nominal",
  "diBayarkan",
  "Sisa",
  "Status",
  "NoSO",
  "Customer",
  "Keterangan",
];

const buildSubtitle = (): string => {
  const cabangLabel =
    cabangList.value.find((c) => c.kode === filters.cabang)?.nama ?? filters.cabang;
  const cari = filters.search ? `   |   Pencarian : ${filters.search}` : "";
  return `Periode : ${formatDateIndo(filters.startDate)} s/d ${formatDateIndo(
    filters.endDate
  )}   |   Cabang : ${cabangLabel}${cari}`;
};

const exportHeaderData = async () => {
  if (masterData.value.length === 0) {
    toast.warning("Tidak ada data header untuk diekspor.");
    return;
  }

  try {
    const rows = masterData.value.map((item) => {
      const row: Record<string, CellValue> = {};
      for (const def of HEADER_COLS) row[def.col.key] = def.value(item);
      return row;
    });

    await buildStyledWorkbook({
      sheetName: "Setoran Header",
      title: "LAPORAN SETORAN PEMBAYARAN",
      subtitle: buildSubtitle(),
      columns: HEADER_COLS.map((d) => d.col),
      rows,
      filename: `Export_Setoran_Header_${filters.cabang}_${filters.startDate}_${filters.endDate}.xlsx`,
    });
    toast.success(`Header berhasil diekspor (${rows.length} dokumen).`);
  } catch (error: unknown) {
    console.error(error);
    toast.error("Gagal mengekspor data header.");
  }
};

const exportDetailData = async () => {
  const loadingToastId = toast.info("Mengambil data detail dari server...", { timeout: false });

  try {
    const response = await api.get<SetoranExportLine[]>("/setoran-bayar/export-details", {
      params: filters,
      timeout: 180000,
    });
    const lines = response.data;

    if (!lines?.length) {
      toast.warning("Tidak ada data detail untuk diekspor pada filter ini.");
      return;
    }

    const headerDefs = HEADER_COLS.filter((d) => DETAIL_HEADER_KEYS.includes(d.col.key));

    // Kolom dokumen hanya ditulis di baris pertama tiap dokumen
    let prevNomor = "";
    let groupNo = -1;
    const groupIds: number[] = [];

    const rows = lines.map((l) => {
      const isFirst = l.Nomor !== prevNomor;
      if (isFirst) {
        groupNo += 1;
        prevNomor = l.Nomor;
      }
      groupIds.push(groupNo);

      const row: Record<string, CellValue> = {};
      for (const def of headerDefs) row[def.col.key] = isFirst ? def.value(l) : "";

      row.TglBayar = fmtDate(l.TglBayar);
      row.Invoice = txt(l.Invoice);
      row.TglInvoice = fmtDate(l.TglInvoice);
      row.JatuhTempo = txt(l.JatuhTempo); // sudah dd/MM/yyyy dari server
      row.NominalInvoice = numVal(l.NominalInvoice);
      row.Bayar = numVal(l.Bayar);
      row.KeteranganDetail = txt(l.KeteranganDetail);
      return row;
    });

    const columns: ExportColumn[] = [
      ...headerDefs.map((d) => d.col),
      { header: "Tgl Bayar", key: "TglBayar", width: 13, align: "center" },
      { header: "Invoice", key: "Invoice", width: 20 },
      { header: "Tgl Invoice", key: "TglInvoice", width: 13, align: "center" },
      { header: "Jatuh Tempo", key: "JatuhTempo", width: 13, align: "center" },
      { header: "Nominal Invoice", key: "NominalInvoice", width: 16, numFmt: "#,##0" },
      { header: "Bayar", key: "Bayar", width: 16, numFmt: "#,##0", sum: true },
      { header: "Keterangan Detail", key: "KeteranganDetail", width: 30, wrap: true },
    ];

    await buildStyledWorkbook({
      sheetName: "Setoran Detail",
      title: "LAPORAN DETAIL SETORAN PEMBAYARAN",
      subtitle: buildSubtitle(),
      columns,
      rows,
      groupIds,
      filename: `Export_Setoran_Detail_${filters.cabang}_${filters.startDate}_${filters.endDate}.xlsx`,
    });
    toast.success(`Detail berhasil diekspor (${groupNo + 1} dokumen, ${rows.length} baris).`);
  } catch (error: unknown) {
    console.error(error);
    const err = error as AxiosError<{ message?: string }>;
    toast.error(err.response?.data?.message || "Gagal mengekspor data detail.");
  } finally {
    toast.dismiss(loadingToastId);
  }
};

const getRowTextColor = (item: SetoranHeader) => {
  if (item.Sisa !== 0) return "text-red font-weight-bold";
  if (item.Otomatis === "YA") return "text-blue font-weight-bold";
  return "";
};

const printData = () => {
  const nomor = selectedRow.value?.Nomor;
  if (!nomor) {
    toast.error("Pilih data terlebih dahulu");
    return;
  }
  const url = router.resolve({ name: "CetakSetoranBayar", params: { nomor } }).href;
  window.open(url, "_blank");
};

onMounted(async () => {
  // 1. Coba baca state pencarian dari Session Storage terlebih dahulu
  const savedState = sessionStorage.getItem(SESSION_STATE_KEY);

  if (savedState) {
    try {
      const parsedState = JSON.parse(savedState);

      // Kembalikan nilai filter dari session
      if (parsedState.startDate) filters.startDate = parsedState.startDate;
      if (parsedState.endDate) filters.endDate = parsedState.endDate;
      if (parsedState.cabang) filters.cabang = parsedState.cabang;

      // Kembalikan teks pencarian
      if (parsedState.search) {
        search.value = parsedState.search;
        filters.search = parsedState.search; // Sinkronisasi ke backend request
      }
    } catch (e) {
      console.error("Gagal membaca state filter dari sessionStorage", e);
    }
  }

  // 2. Ambil daftar cabang
  await fetchCabangList();

  // 3. Ambil data
  await fetchMasterData();

  isMounted.value = true;
});

// Debounce Search
watch(search, (newVal) => {
  if (!isMounted.value) return;

  clearTimeout(searchTimeout);
  searchTimeout = setTimeout(() => {
    filters.search = newVal; // Update filter payload backend
    saveStateToSession(); // Simpan ke session saat search dieksekusi
    fetchMasterData();
  }, 500); // Jeda 500ms
});

// Watch filter lain (langsung fetch & simpan)
watch(
  () => [filters.startDate, filters.endDate, filters.cabang],
  () => {
    if (!isMounted.value) return;

    saveStateToSession(); // Simpan ke session
    fetchMasterData();
  }
);

// Deteksi saat user meninggalkan halaman ini ke menu yang TIDAK ADA HUBUNGANNYA
onBeforeRouteLeave((to, from, next) => {
  // Daftar URL yang dianggap "masih ada hubungannya" dengan Browse Setoran
  const relatedPaths = [
    "/setoran-pembayaran/create",
    "/setoran-pembayaran/edit",
    "/setoran-pembayaran", // Tambahkan route lain kalau ada
  ];

  const isRelatedPage = relatedPaths.some((p) => to.path.includes(p));

  if (!isRelatedPage) {
    // Jika pergi ke menu lain (misal: /dashboard), bersihkan memori!
    sessionStorage.removeItem(SESSION_STATE_KEY);
  }

  next(); // Lanjutkan perpindahan halaman
});
</script>

<template>
  <PageLayout title="Browse Setoran Pembayaran" icon="mdi-cash-multiple">
    <template #header-actions>
      <v-btn
        v-if="authStore.can(MENU_ID, 'insert')"
        size="small"
        variant="flat"
        class="btn-primary-red"
        prepend-icon="mdi-plus"
        @click="router.push({ name: 'SetoranBayarCreate' })"
        >Baru</v-btn
      >
      <v-btn
        v-if="authStore.can(MENU_ID, 'edit')"
        size="small"
        variant="tonal"
        class="btn-header-action"
        :disabled="!canBeEdited"
        prepend-icon="mdi-pencil"
        @click="router.push({ name: 'SetoranBayarEdit', params: { nomor: selected[0].Nomor } })"
      >
        Ubah
      </v-btn>
      <!-- <v-btn size="small" color="error" prepend-icon="mdi-delete" :loading="deleteLoading" :disabled="!isSingleSelected"
        @click="showDeleteConfirmation">
        Hapus
      </v-btn> -->
      <v-btn
        v-if="authStore.can(MENU_ID, 'view')"
        size="small"
        variant="tonal"
        class="btn-header-action"
        :disabled="!isSingleSelected"
        @click="printData"
        prepend-icon="mdi-printer"
      >
        Cetak
      </v-btn>
      <v-menu offset-y>
        <template v-slot:activator="{ props }">
          <v-btn
            size="small"
            variant="tonal"
            class="btn-header-action"
            prepend-icon="mdi-file-excel"
            v-bind="props"
          >
            Export
          </v-btn>
        </template>
        <v-list density="compact">
          <v-list-item @click="exportHeaderData">
            <v-list-item-title>Export Header</v-list-item-title>
          </v-list-item>
          <v-list-item @click="exportDetailData">
            <v-list-item-title>Export Detail</v-list-item-title>
          </v-list-item>
        </v-list>
      </v-menu>
    </template>

    <div class="browse-content">
      <div class="filter-section">
        <v-label class="filter-label">Periode:</v-label>
        <v-text-field
          v-model="filters.startDate"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          style="max-width: 140px"
        />
        <v-label class="mx-2">s/d</v-label>
        <v-text-field
          v-model="filters.endDate"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          style="max-width: 140px"
        />
        <v-select
          label="Cabang"
          v-model="filters.cabang"
          :items="cabangList"
          item-title="nama"
          item-value="kode"
          density="compact"
          hide-details
          variant="outlined"
          class="ms-4"
          style="max-width: 200px"
        />
        <v-text-field
          v-model="search"
          label="Cari nomor, customer..."
          density="compact"
          hide-details
          variant="outlined"
          clearable
          class="search-field"
          prepend-inner-icon="mdi-magnify"
        />
        <v-spacer />
        <div class="d-flex align-center ga-2 text-caption">
          <v-icon color="blue" icon="mdi-square-rounded" size="small"></v-icon> Otomatis
          <v-icon color="red" icon="mdi-square-rounded" size="small"></v-icon> Belum Lunas
        </div>
        <v-btn @click="fetchMasterData" icon="mdi-refresh" variant="text" size="small" />
      </div>

      <div class="table-container">
        <AppDataTable
          v-model="selected"
          v-model:expanded="expanded"
          :headers="headers"
          :items="masterData"
          :loading="loading"
          item-value="Nomor"
          density="compact"
          class="desktop-table"
          fixed-header
          show-select
          return-object
          show-expand
          @update:expanded="loadDetails"
          @click:row="handleRowClick"
        >
          <template #headers="{ columns, isSorted, getSortIcon, toggleSort }">
            <tr>
              <template v-for="header in columns" :key="header.key">
                <th
                  :style="{
                    width: header.width + 'px',
                    minWidth: header.width + 'px',
                    maxWidth: header.width + 'px',
                    ...fixedHeaderStyle(columns, header.key),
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

          <template #[`item.data-table-expand`]="{ internalItem, toggleExpand, isExpanded }">
            <v-btn
              icon="mdi-chevron-down"
              :class="{ 'rotate-180': isExpanded(internalItem) }"
              size="x-small"
              variant="text"
              @click.stop="toggleExpand(internalItem)"
            />
          </template>

          <template
            v-for="header in headers.filter((h) => h.key !== 'data-table-expand')"
            #[`item.${header.key}`]="{ item }"
            :key="header.key"
          >
            <td
              :class="[
                getRowTextColor(item),
                header.align === 'end'
                  ? 'text-end'
                  : header.align === 'center'
                  ? 'text-center'
                  : '',
              ]"
            >
              <template v-if="['DateCreate', 'DateModified'].includes(header.key)">
                {{
                  item[header.key]
                    ? format(parseISO(item[header.key] as string), "dd/MM/yyyy HH:mm:ss")
                    : "-"
                }}
              </template>
              <template
                v-else-if="
                  ['Tanggal', 'TglTerima', 'TglTransfer', 'TglGiro', 'TglJatuhTempo'].includes(
                    header.key
                  )
                "
              >
                {{
                  item[header.key]
                    ? format(parseISO(item[header.key] as string), "dd/MM/yyyy")
                    : "-"
                }}
              </template>
              <template v-else-if="['Nominal', 'diBayarkan', 'Sisa'].includes(header.key)">
                {{ formatRupiah(item[header.key] as number) }}
              </template>
              <template v-else-if="header.key === 'Posting'">
                <v-chip size="x-small" :color="item.Posting === 'SUDAH' ? 'green' : 'grey'">{{
                  item.Posting
                }}</v-chip>
              </template>
              <template v-else-if="header.key === 'Otomatis'">
                <v-chip
                  v-if="item.Otomatis === 'YA'"
                  size="x-small"
                  color="blue-darken-2"
                  variant="tonal"
                  >YA</v-chip
                >
              </template>
              <template v-else-if="header.key === 'Closing'">
                <v-chip v-if="item.Closing === 'Y'" size="x-small" color="success" variant="tonal"
                  >YA</v-chip
                >
              </template>
              <template v-else>
                {{ item[header.key] }}
              </template>
            </td>
          </template>

          <template #expanded-row="{ columns, item }">
            <tr>
              <td :colspan="columns.length" class="pa-0 expanded-cell">
                <div class="detail-container">
                  <div class="detail-table-wrapper">
                    <div
                      v-if="loadingDetails.has(item.Nomor)"
                      class="text-center pa-4 text-caption"
                    >
                      Memuat detail...
                    </div>
                    <v-data-table
                      v-else
                      :headers="detailHeaders"
                      :items="details[item.Nomor]"
                      density="compact"
                      class="detail-table"
                      :items-per-page="-1"
                      hide-default-footer
                    >
                      <template #[`item.TglBayar`]="{ value }">
                        {{ value ? format(parseISO(value as string), "dd/MM/yyyy") : "" }}
                      </template>
                      <template #[`item.TglInvoice`]="{ value }">
                        {{ value ? format(parseISO(value as string), "dd/MM/yyyy") : "" }}
                      </template>
                      <template #[`item.Nominal`]="{ value }">
                        {{ formatRupiah(value as number) }}
                      </template>
                      <template #[`item.Bayar`]="{ value }">
                        {{ formatRupiah(value as number) }}
                      </template>
                      <template #bottom></template>
                    </v-data-table>
                  </div>
                </div>
              </td>
            </tr>
          </template>
        </AppDataTable>
      </div>
    </div>

    <v-dialog v-model="isConfirmDialogVisible" max-width="400px" persistent>
      <v-card class="dlg-red">
        <v-card-title class="text-h6 font-weight-bold">Konfirmasi Hapus</v-card-title>
        <v-card-text>{{ confirmDialogText }}</v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn text @click="closeConfirmDialog">Batal</v-btn>
          <v-btn color="error" variant="tonal" @click="executeDelete" :loading="deleteLoading"
            >Ya, Hapus</v-btn
          >
        </v-card-actions>
      </v-card>
    </v-dialog>
  </PageLayout>
</template>

<style scoped>
/* --- Layout Full Height + tema merah lokal --- */
.browse-content {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 64px - 32px);
  overflow: hidden;

  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;
}

/* ══════════ TOMBOL HEADER ══════════ */
.btn-primary-red {
  background-color: #b71c1c !important;
  color: #ffffff !important;
}
.btn-primary-red:hover {
  background-color: #9b1717 !important;
}
.btn-header-action {
  background-color: rgba(183, 28, 28, 0.08) !important;
  color: #b71c1c !important;
  font-weight: 700;
  border: 1px solid rgba(183, 28, 28, 0.2);
}
.btn-header-action:hover:not(:disabled) {
  background-color: rgba(183, 28, 28, 0.14) !important;
}
.btn-header-action:disabled {
  opacity: 0.4;
}

/* ══════════ FILTER ══════════ */
.filter-section {
  flex-shrink: 0;
  padding: 8px;
  display: flex;
  align-items: center;
  gap: 12px;
  border-bottom: 2px solid rgba(183, 28, 28, 0.15);
  background-color: rgba(183, 28, 28, 0.03);
}
.filter-section > .v-label {
  color: #b71c1c !important;
  font-weight: 600;
}
.filter-section :deep(.v-field) {
  border-radius: 8px !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
  border: 1px solid rgba(183, 28, 28, 0.25) !important;
  box-shadow: none !important;
}
.filter-section :deep(.v-field__outline) {
  display: none !important;
}
.filter-section :deep(.v-field--focused) {
  border-color: #b71c1c !important;
  background-color: rgba(183, 28, 28, 0.07) !important;
}
.filter-section :deep(.v-select__menu-icon),
.filter-section :deep(.v-field__append-inner .v-icon),
.filter-section :deep(.v-field__prepend-inner .v-icon) {
  color: #b71c1c !important;
}

.table-container {
  flex-grow: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* --- Tabel Style --- */
.desktop-table {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.desktop-table :deep(.v-table__wrapper) {
  flex-grow: 1;
  height: 100% !important;
  overflow-x: auto !important;
  overflow-y: auto !important;
}

.desktop-table :deep(.v-table__wrapper table) {
  width: max-content;
  min-width: 100%;
}

/* Samakan padding td dengan th agar align rata kanan lurus */
.desktop-table :deep(td) {
  padding: 0 8px !important;
}

/* Loading bar tabel (merah) */
.desktop-table :deep(.v-data-table__progress th) {
  background-color: rgba(183, 28, 28, 0.06) !important;
}
.desktop-table :deep(.v-progress-linear) {
  color: #b71c1c !important;
}
.desktop-table :deep(.v-progress-linear__background) {
  background-color: #b71c1c !important;
}

/* Belang/hover/terpilih lewat overlay di td supaya sel freeze tetap solid
   (tidak tembus saat scroll horizontal) */
.desktop-table :deep(tbody tr:nth-child(even) > td:not(.expanded-cell)) {
  background-image: linear-gradient(rgba(183, 28, 28, 0.025), rgba(183, 28, 28, 0.025));
}
.desktop-table :deep(tbody tr:hover > td:not(.expanded-cell)) {
  background-image: linear-gradient(rgba(183, 28, 28, 0.07), rgba(183, 28, 28, 0.07));
}
.desktop-table :deep(tbody tr.v-data-table__selected > td:not(.expanded-cell)),
.desktop-table :deep(tbody tr.v-data-table__tr--selected > td:not(.expanded-cell)) {
  background-image: linear-gradient(rgba(183, 28, 28, 0.12), rgba(183, 28, 28, 0.12));
}
.desktop-table :deep(tbody td.v-data-table-column--fixed),
.desktop-table :deep(tbody td[style*="sticky"]) {
  background-color: rgb(var(--v-theme-surface));
}

/* --- Header Resize (merah polos) --- */
.resizable-header {
  position: relative;

  background-color: #b71c1c !important;
  color: #ffffff !important;

  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 40px !important;

  border-bottom: none !important;
  padding: 0 8px !important;

  user-select: none;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.resizable-header .v-icon {
  color: #ffffff !important;
}

.resizable-header .header-content,
.resizable-header .header-content * {
  color: #ffffff !important;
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
  border-right: 2px solid rgba(255, 255, 255, 0.6);
}

/* --- Detail Sticky --- */
.detail-container {
  position: sticky;
  left: 0;
  z-index: 2;

  display: flex;
  justify-content: flex-start;
  align-items: flex-start;

  background-color: rgb(var(--v-theme-surface));
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.12);

  padding: 16px 16px 16px 64px;
  width: fit-content;
  min-width: 100%;
  box-sizing: border-box;
}

/* Total lebar kolom detail = 1040px, jadi wrapper harus lebih lebar agar tidak scroll */
.detail-table-wrapper {
  width: 100%;
  max-width: 1100px;

  background-color: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  border-left: 3px solid #b71c1c;
  border-radius: 4px;
  overflow: hidden;
}

.detail-table :deep(thead tr th) {
  background-color: #c62828 !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 32px !important;
  box-shadow: none !important;
}
.detail-table :deep(thead tr th .v-icon) {
  color: #ffffff !important;
}

/* Pewarnaan Baris: belum lunas (merah) dan otomatis (biru eksplisit,
   karena primary sudah di-override jadi merah) */
:deep(td.text-red) {
  color: rgb(var(--v-theme-error)) !important;
}
:deep(td.text-blue) {
  color: #1565c0 !important;
}

/* ══════════ FOOTER PAGING (milik AppDataTable) ══════════ */
.desktop-table :deep(.custom-pagination-footer) {
  border-top: 2px solid rgba(183, 28, 28, 0.15);
  background-color: rgba(183, 28, 28, 0.03);
}
.desktop-table :deep(.items-per-page-select .v-field) {
  border-radius: 8px;
  background-color: rgba(183, 28, 28, 0.05);
}
.desktop-table :deep(.items-per-page-select .v-field__outline) {
  color: rgba(183, 28, 28, 0.25) !important;
}
.desktop-table :deep(.pagination-text) {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.desktop-table :deep(.custom-pagination-footer .v-pagination__item),
.desktop-table :deep(.custom-pagination-footer .v-pagination__prev),
.desktop-table :deep(.custom-pagination-footer .v-pagination__next) {
  background-color: rgba(183, 28, 28, 0.06) !important;
  border: none !important;
}
.desktop-table :deep(.custom-pagination-footer .v-pagination__item .v-btn),
.desktop-table :deep(.custom-pagination-footer .v-pagination__prev .v-btn),
.desktop-table :deep(.custom-pagination-footer .v-pagination__next .v-btn) {
  color: #b71c1c !important;
}
.desktop-table :deep(.custom-pagination-footer .v-pagination__item--is-active),
.desktop-table :deep(.custom-pagination-footer .v-pagination__item--is-active .v-btn) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
}

/* ══════════ DIALOG BERTEMA MERAH (v-dialog ter-teleport, variabel dipasang di card) ══════════ */
.dlg-red {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;
}
.dlg-red :deep(.v-card-title) {
  background-color: #b71c1c;
  color: #ffffff;
}
</style>
