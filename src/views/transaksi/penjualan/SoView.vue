<script setup lang="ts">
import { ref, onMounted, computed, watch, reactive } from "vue";
import { useRouter, useRoute, onBeforeRouteLeave } from "vue-router";
import api from "@/services/api";
import PageLayout from "@/components/PageLayout.vue";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import { format, parseISO } from "date-fns";
import ExcelJS from "exceljs";
import AppDataTable from "@/components/AppDataTable.vue";
import { formatRupiah } from "@/utils/formatRupiah";
import AuthorizationModal from "@/components/modal/AuthorizationModal.vue";
import type { AxiosError } from "axios";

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

interface SoHeader {
  Nomor: string;
  NoSalesOrder: string;
  Tanggal: string;
  Dateline: string;
  Status: string;
  StatusKirim: string;
  Aktif: string;
  AlasanClose: string;
  UserModified: string | null;
  DateModified: string | null;

  DpKurang: "Y" | "N";
  MinimalDp: number;
  DpOtorisasi: number;
  Netto: number;
  [key: string]: unknown;
}

interface SoDetail {
  NoSPK: string;
  Kode: string;
  Nama: string;
  Ukuran: string;
  QtySO: number;
  QtyInvoice: number;
  BlmJadiInvoice: number;
  Nomor: string;
  Harga: number;
  TotalSO: number;
}

interface ColumnFilter {
  type: "multi" | "custom";
  values?: (string | number)[];
  operator?: string;
  value?: string | number;
}

interface SoExportRow {
  Tanggal?: string | Date;
  [key: string]: unknown;
}

interface CabangOption {
  kode: string;
  nama: string;
}

const toast = useToast();
const authStore = useAuthStore();
const router = useRouter();
const route = useRoute();
const MENU_ID = "26";

// --- State ---
const list = ref<SoHeader[]>([]);
const details = ref<{ [key: string]: SoDetail[] }>({});
const isLoading = ref(true);
const selected = ref<SoHeader[]>([]);
const expanded = ref<string[]>([]);
const loadingDetails = ref<Set<string>>(new Set());
const isMounted = ref(false);
const cabangList = ref<CabangOption[]>([]);
const filters = reactive({
  startDate: format(new Date(), "yyyy-MM-dd"),
  endDate: format(new Date(), "yyyy-MM-dd"),
  // Logic: Jika KDC ? Default ALL : Default Cabang User
  cabang: authStore.user?.cabang === "KDC" ? "ALL" : authStore.user?.cabang || "",
  status: null as string | null, // Biarkan null agar defaultnya tampil semua status
});

const isCloseDialogVisible = ref(false);
const itemToClose = ref<SoHeader | null>(null);
const closeReason = ref("");
const isAuthCloseSoVisible = ref(false);
const authCloseSoPayload = ref<{
  transaksi: string;
  keterangan: string;
  nominal: number;
}>({ transaksi: "", keterangan: "", nominal: 0 });
const pendingCloseSoReason = ref("");

const filterOptions = ref([
  { title: "Nomor", value: "Nomor" },
  { title: "Penawaran", value: "Penawaran" },
  { title: "Nama Customer", value: "Nama" },
  { title: "Keterangan", value: "Keterangan" },
  { title: "Sales Counter", value: "SC" },
  { title: "No. Sales Order", value: "NoSalesOrder" },
]);
const selectedFilterField = ref("Nama");
const filterSearchValue = ref("");

// --- Computed Properties ---
const hasViewPermission = computed(() => authStore.can(MENU_ID, "view"));
const isSingleSelected = computed(() => selected.value.length === 1);

const filteredList = computed(() => {
  let data = [...list.value];

  // 1) FILTER HEADER
  for (const key in columnFilters.value) {
    const f = columnFilters.value[key];

    // MULTI FILTER
    if (f.type === "multi" && f.values) {
      data = data.filter((row) => f.values!.includes(row[key] as string | number));
    }

    // CUSTOM FILTER
    if (f.type === "custom" && f.value !== undefined) {
      const target = String(f.value).toLowerCase();
      data = data.filter((row) => {
        const v = row[key];
        if (v === null || v === undefined) return false;

        const s = String(v).toLowerCase();
        switch (f.operator) {
          case "=":
            return s === target;
          case "!=":
            return s !== target;
          case ">":
            return Number(s) > Number(target);
          case ">=":
            return Number(s) >= Number(target);
          case "<":
            return Number(s) < Number(target);
          case "<=":
            return Number(s) <= Number(target);
          case "contains":
            return s.includes(target);
          case "starts":
            return s.startsWith(target);
          case "ends":
            return s.endsWith(target);
        }
      });
    }
  }

  // 2) SEARCH GLOBAL (INI YANG HILANG)
  if (filterSearchValue.value) {
    const key = selectedFilterField.value;
    data = data.filter((item) => {
      const v = item[key];
      return (
        v !== null &&
        v !== undefined &&
        String(v).toLowerCase().includes(filterSearchValue.value.toLowerCase())
      );
    });
  }

  return data;
});

const isUserKon = computed(() => authStore.user?.cabang === "KON");

// --- Header Definisi (Resize) ---
const headers = computed<DataTableHeader[]>(() => {
  const list = [
    { title: "", key: "data-table-expand", width: 50, fixed: true },
    { title: "Nomor", key: "Nomor", width: 180, fixed: true },
    { title: "Tanggal", key: "Tanggal", width: 120 },
    { title: "Dateline", key: "Dateline", width: 120 },
    { title: "Dateline Pelayanan", key: "DatelinePelayanan", width: 160 },
    { title: "Kd Customer", key: "kdcus", width: 120 },
    { title: "Nama Customer", key: "Nama", width: 250 },
  ];
  if (isUserKon.value) {
    list.push({ title: "No. Resi", key: "MpResi", width: 180 });
  } else {
    list.push({ title: "Penawaran", key: "Penawaran", width: 180 });
  }
  list.push(
    { title: "No. Sales Order", key: "NoSalesOrder", width: 160 },
    { title: "No. Resi Tracking", key: "ResiTracking", width: 180 },
    { title: "TOP", key: "Top", width: 80 },
    { title: "Nominal", key: "Nominal", width: 150 },
    { title: "Diskon", key: "Diskon", width: 120 },
    { title: "DP", key: "Dp", width: 120 },
    { title: "Qty SO", key: "QtySO", width: 100 },
    { title: "Tgl Jadi/Ready", key: "TglJadi", width: 140 },
    { title: "Qty Inv", key: "QtyInv", width: 100 },
    { title: "Belum", key: "Belum", width: 150 },
    { title: "Status", key: "Status", width: 150 },
    { title: "SO DTF", key: "DipakaiDTF", width: 90 },
    { title: "Alasan Close", key: "AlasanClose", width: 250 },
    { title: "User Modified", key: "UserModified", width: 140 },
    { title: "Date Modified", key: "DateModified", width: 140 },
    { title: "Status Kirim", key: "StatusKirim", width: 150 },
    { title: "Alamat", key: "Alamat", width: 600 },
    { title: "Kota", key: "Kota", width: 150 },
    { title: "Level", key: "Level", width: 150 },
    { title: "Keterangan", key: "Keterangan", width: 300 },
    { title: "Aktif", key: "Aktif", width: 80 },
    { title: "Sales Counter", key: "SC", width: 150 }
  );
  return list;
});

const detailHeaders = [
  { title: "Nomor", key: "Nomor", width: "145px" },
  { title: "Kode", key: "Kode", width: "155px" },
  { title: "Barcode", key: "Barcode", width: "110px" },
  { title: "Nama Barang", key: "Nama", width: "340px" },
  { title: "Ukuran", key: "Ukuran", width: "75px", align: "center" },
  { title: "Qty SO", key: "QtySO", align: "end", width: "80px" },
  { title: "Harga", key: "Harga", align: "end", width: "105px" },
  { title: "Total SO", key: "TotalSO", align: "end", width: "120px" },
  { title: "Qty Invoice", key: "QtyInvoice", align: "end", width: "95px" },
  { title: "Belum Jadi Inv", key: "BlmJadiInvoice", align: "end", width: "115px" },
] as const;

// --- Logic Filtering ---
const columnFilters = ref<Record<string, ColumnFilter>>({});

const customFilterDialog = ref(false);
const customFilter = reactive({
  key: "",
  operator: "=",
  value: "",
});

const uniqueValues = (key: string): Array<string | number> => {
  return Array.from(
    new Set(
      list.value
        .map((i) => i[key] as string | number | null | undefined)
        .filter((v): v is string | number => v !== null && v !== undefined && v !== "")
    )
  ).sort((a, b) => String(a).localeCompare(String(b)));
};

const formatFilterValue = (key: string, val: string | number) => {
  if (!val) return "-";
  // Masukkan juga DatelinePelayanan dan TglJadi ke pembungkus parse Date ini:
  if (["Tanggal", "Dateline", "DateModified", "DatelinePelayanan", "TglJadi"].includes(key)) {
    try {
      return format(parseISO(String(val)), "dd/MM/yyyy");
    } catch {
      return val;
    }
  }
  return val;
};

const filterType = (key: string) => columnFilters.value[key]?.type ?? "";

const isFilterActive = (key: string) => Boolean(columnFilters.value[key]);

const clearColumnFilter = (key: string) => {
  delete columnFilters.value[key];
};

// MULTI SELECT
const toggleMultiSelectValue = (key: string, value: string | number) => {
  const f = columnFilters.value[key];

  if (!f || f.type !== "multi") {
    columnFilters.value[key] = { type: "multi", values: [value] };
    return;
  }

  const arr = f.values ?? [];

  if (arr.includes(value)) {
    f.values = arr.filter((v) => v !== value);
    if (f.values.length === 0) delete columnFilters.value[key];
  } else {
    f.values = [...arr, value];
  }
};

// CUSTOM FILTER
const openCustomFilter = (key: string) => {
  customFilter.key = key;
  customFilter.operator = "=";
  customFilter.value = "";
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

// RESET
const resetAllFilters = () => {
  columnFilters.value = {};
};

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

// --- Logic Selected Row ---
const handleRowClick = (_event: Event, { item }: { item: SoHeader }) => {
  selected.value = [item];
};

// --- Methods ---
const fetchCabangList = async () => {
  try {
    const response = await api.get("/so/lookup/cabang");
    cabangList.value = response.data;

    // Tambahkan opsi 'Semua Cabang' jika user KDC
    if (authStore.user?.cabang === "KDC") {
      // [FIX] Hapus '(c: any)'. TypeScript otomatis tahu 'c' adalah CabangOption
      const hasAll = cabangList.value.some((c) => c.kode === "ALL");

      if (!hasAll) {
        cabangList.value.unshift({ kode: "ALL", nama: "Semua Cabang" });
      }
    }
  } catch {
    toast.error("Gagal memuat daftar cabang.");
  }
};

const fetchData = async () => {
  isLoading.value = true;
  try {
    const response = await api.get("/so", {
      params: filters,
    });
    list.value = response.data;
  } catch {
    toast.error("Gagal memuat data Surat Pesanan.");
  } finally {
    isLoading.value = false;
  }
};

const loadDetails = async (newlyExpandedItems: SoHeader[]) => {
  const itemToLoad = newlyExpandedItems.find(
    (item) => !details.value[item.Nomor] && !loadingDetails.value.has(item.Nomor)
  );
  if (!itemToLoad) return;

  const nomorToLoad = itemToLoad.Nomor;
  loadingDetails.value.add(nomorToLoad);
  try {
    const response = await api.get(`/so/${nomorToLoad}`);
    details.value[nomorToLoad] = response.data;
  } catch {
    toast.error(`Gagal memuat detail untuk ${nomorToLoad}`);
    expanded.value = expanded.value.filter((nomor) => nomor !== nomorToLoad);
  } finally {
    loadingDetails.value.delete(nomorToLoad);
  }
};

const openCloseDialog = () => {
  if (!isSingleSelected.value) return;
  const item = selected.value[0];
  if (item.Status === "CLOSE" || item.Status === "DICLOSE") {
    toast.warning("SO ini sudah berstatus Close.");
    return;
  }
  itemToClose.value = item;
  closeReason.value = item.AlasanClose || "";
  isCloseDialogVisible.value = true;
};

// submitClose sekarang hanya buka auth modal
const submitClose = () => {
  const item = itemToClose.value;
  if (!item) return;
  if (!closeReason.value.trim()) {
    toast.error("Alasan harus diisi.");
    return;
  }

  pendingCloseSoReason.value = closeReason.value;
  isCloseDialogVisible.value = false;

  authCloseSoPayload.value = {
    transaksi: item.Nomor,
    keterangan: `Close SO: ${item.Nomor}\nCustomer: ${String(item.Nama || "-")}\nAlasan: ${
      closeReason.value
    }`,
    nominal: Number(item.Nominal || 0),
  };
  isAuthCloseSoVisible.value = true;
};

// Dipanggil setelah auth APPROVED
const doCloseSo = async ({ authNomor }: { authNomor: string; approver: string }) => {
  const item = itemToClose.value;
  if (!item || !authStore.user) return;
  isAuthCloseSoVisible.value = false;

  try {
    await api.post("/so/close", {
      nomor: item.Nomor,
      alasan: pendingCloseSoReason.value,
      user: authStore.user.kode,
      authNomor,
    });
    toast.success("SO berhasil ditutup.");

    const itemInList = list.value.find((x) => x.Nomor === item.Nomor);
    if (itemInList) {
      itemInList.Status = "DICLOSE";
      itemInList.AlasanClose = pendingCloseSoReason.value;
    }
    selected.value = [];
    itemToClose.value = null;
  } catch (error: unknown) {
    const err = error as AxiosError<{ message?: string }>;
    toast.error(err.response?.data?.message || "Gagal menutup SO.");
  }
};

const onAuthCloseSoCancelled = () => {
  isAuthCloseSoVisible.value = false;
  isCloseDialogVisible.value = true;
};

const getRowTextColor = (item: SoHeader) => {
  const toNumber = (v: unknown): number => {
    if (typeof v === "number" && !isNaN(v)) return v;

    if (typeof v === "string") {
      const cleaned = v.replaceAll(".", "").replaceAll(",", ".");
      const parsed = Number(cleaned);
      return isNaN(parsed) ? 0 : parsed;
    }

    return 0;
  };

  const nominal = toNumber(item.Nominal);
  const dp = toNumber(item.Dp);

  // 1️⃣ PRIORITAS UTAMA — Lunas tapi belum invoice sama sekali
  if (
    item.Aktif === "Y" &&
    dp >= nominal &&
    Number(item.QtyInv || 0) === 0 &&
    item.Status !== "DICLOSE"
  ) {
    return "text-magenta font-weight-bold";
  }

  // 2️⃣ SO DTF tapi sudah 0 → normal
  if (item.DipakaiDTF === "Y" && item.Belum === 0) return "";

  // 3️⃣ SO DTF belum habis
  if (item.DipakaiDTF === "Y") return "text-brown-darken-2 font-weight-bold";

  // 4️⃣ Pasif
  if (item.Aktif === "N") return "text-grey";

  // 5️⃣ Status standar
  switch (item.Status) {
    case "OPEN":
      return "text-red font-weight-bold";
    case "PROSES":
      return item.StatusKirim === "SEBAGIAN"
        ? "text-purple font-weight-bold"
        : "text-blue font-weight-bold";
    case "JADI":
      return "text-green-darken-2 font-weight-bold";
    case "CLOSE":
      return "";
    case "DICLOSE":
      return "text-grey";
    default:
      return "";
  }
};

const getDiscountSplit = (item: SoHeader) => {
  const totalDisc = Number(item.Diskon) || 0;
  if (totalDisc === 0) return { base: 0, maps: 0 };

  const disc2 = Number(item.Disc2) || 0; // Diskon Maps
  if (disc2 === 0) return { base: totalDisc, maps: 0 };

  const nominal = Number(item.Nominal) || 0; // Grand Total
  const bkrm = Number(item.Bkrm) || 0;
  const ppn = Number(item.Ppn) || 0;

  // Rumus Aljabar Reverse Engineering:
  // 1. Cari Netto (Total Harga dikurangi Ongkir & PPN)
  const netto = (nominal - bkrm) / (1 + ppn / 100);

  // 2. Karena Maps dihitung SETELAH base diskon, nilai (Subtotal - Base) itu SAMA DENGAN (Netto + Maps)
  // Berkat keajaiban matematika, kita bisa langsung cari nominal Maps hanya dari Netto!
  let mapsDisc = netto / (100 / disc2 - 1);

  mapsDisc = Math.round(mapsDisc);
  let baseDisc = totalDisc - mapsDisc;

  // Safeguard jika rounding lari sedikit
  if (baseDisc < 0) {
    baseDisc = 0;
    mapsDisc = totalDisc;
  }

  return { base: baseDisc, maps: mapsDisc };
};

const printData = () => {
  if (!isSingleSelected.value) return;
  const item = selected.value[0];

  if (item.Aktif === "N") {
    toast.warning("No. Pesanan tersebut pasif. Tidak bisa dicetak.");
    return;
  }

  // Hard block — DP belum memenuhi minimal dan belum diotorisasi
  if (item.DpKurang === "Y" && Number(item.DpOtorisasi) !== 1) {
    toast.error(
      `Tidak bisa cetak: DP belum memenuhi syarat. DP saat ini ${formatRupiah(
        Number(item.Dp || 0)
      )}, minimal ${formatRupiah(Number(item.MinimalDp || 0))}.`
    );
    return;
  }

  const url = router.resolve({
    name: "Cetak Surat Pesanan",
    params: { nomor: item.Nomor },
  }).href;
  window.open(url, "_blank");
};

const trackOrder = () => {
  if (!isSingleSelected.value) return;
  const item = selected.value[0];

  // Membuka tab baru untuk halaman tracking
  const url = router.resolve({
    path: `/transaksi/penjualan/surat-pesanan/track/${item.Nomor}`,
  }).href;
  window.open(url, "_blank");
};

// 1. Helper Format Tanggal Indonesia
// const formatDateIndo = (dateString: string | Date) => {
//   if (!dateString) return "";
//   const date = new Date(dateString);
//   return new Intl.DateTimeFormat("id-ID", {
//     day: "numeric",
//     month: "long",
//     year: "numeric",
//   }).format(date);
// };

const exportHeaderData = async () => {
  const rows = filteredList.value;
  if (rows.length === 0) return toast.warning("Tidak ada data untuk diekspor.");
  toast.info("Menyiapkan file export header...");

  try {
    const ExcelJS = (await import("exceljs")).default;
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("SO Header");

    const borderThin: Partial<ExcelJS.Borders> = {
      top: { style: "thin" },
      left: { style: "thin" },
      bottom: { style: "thin" },
      right: { style: "thin" },
    };
    // const borderMedium: Partial<ExcelJS.Borders> = {
    //   top: { style: "medium" },
    //   left: { style: "thin" },
    //   bottom: { style: "medium" },
    //   right: { style: "thin" },
    // };

    const cols = [
      { header: "Nomor", key: "Nomor", width: 20, align: "left" as const },
      { header: "Tanggal", key: "Tanggal", width: 13, align: "center" as const },
      { header: "Dateline", key: "Dateline", width: 13, align: "center" as const },
      {
        header: "Dateline Pelayanan",
        key: "DatelinePelayanan",
        width: 18,
        align: "center" as const,
      },
      { header: "Tgl Jadi/Ready", key: "TglJadi", width: 18, align: "center" as const },
      { header: "Kd Customer", key: "kdcus", width: 13, align: "center" as const },
      { header: "Nama Customer", key: "Nama", width: 28, align: "left" as const },
      { header: "Penawaran", key: "Penawaran", width: 18, align: "left" as const },
      { header: "No. Sales Order", key: "NoSalesOrder", width: 18, align: "left" as const },
      { header: "No. Resi Tracking", key: "ResiTracking", width: 20, align: "left" as const },
      { header: "TOP", key: "Top", width: 8, align: "center" as const },
      { header: "Nominal", key: "Nominal", width: 18, align: "right" as const, fmt: "#,##0" },
      { header: "Diskon", key: "Diskon", width: 16, align: "right" as const, fmt: "#,##0" },
      { header: "DP", key: "Dp", width: 16, align: "right" as const, fmt: "#,##0" },
      { header: "Qty SO", key: "QtySO", width: 10, align: "right" as const, fmt: "#,##0" },
      { header: "Qty Inv", key: "QtyInv", width: 10, align: "right" as const, fmt: "#,##0" },
      { header: "Belum", key: "Belum", width: 10, align: "right" as const, fmt: "#,##0" },
      { header: "Status", key: "Status", width: 12, align: "center" as const },
      { header: "Status Kirim", key: "StatusKirim", width: 14, align: "center" as const },
      { header: "SO DTF", key: "DipakaiDTF", width: 8, align: "center" as const },
      { header: "Aktif", key: "Aktif", width: 8, align: "center" as const },
      { header: "Alamat", key: "Alamat", width: 40, align: "left" as const },
      { header: "Kota", key: "Kota", width: 16, align: "left" as const },
      { header: "Level", key: "Level", width: 14, align: "left" as const },
      { header: "Keterangan", key: "Keterangan", width: 30, align: "left" as const },
      { header: "Sales Counter", key: "SC", width: 16, align: "left" as const },
      { header: "Alasan Close", key: "AlasanClose", width: 25, align: "left" as const },
      { header: "User Modified", key: "UserModified", width: 14, align: "center" as const },
      { header: "Date Modified", key: "DateModified", width: 18, align: "center" as const },
    ];

    sheet.columns = cols.map((c) => ({ width: c.width }));

    // Header row
    const headerRow = sheet.addRow(cols.map((c) => c.header));
    headerRow.height = 22;
    headerRow.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { bold: true, color: { argb: "FF0D47A1" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE3F2FD" } };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.border = borderThin;
    });

    // Tentukan warna baris berdasarkan status (sama dengan getRowTextColor)
    const getRowBg = (item: SoHeader): string | undefined => {
      const nominal =
        Number(
          String(item.Nominal ?? "0")
            .replace(/\./g, "")
            .replace(",", ".")
        ) || 0;
      const dp =
        Number(
          String(item.Dp ?? "0")
            .replace(/\./g, "")
            .replace(",", ".")
        ) || 0;

      if (
        item.Aktif === "Y" &&
        dp >= nominal &&
        Number(item.QtyInv || 0) === 0 &&
        item.Status !== "DICLOSE"
      )
        return "FFFCE4EC"; // magenta muda — lunas belum inv
      if (item.DipakaiDTF === "Y" && Number(item.Belum) > 0) return "FFFBE9E7"; // coklat muda — DTF
      if (item.Aktif === "N") return "FFF5F5F5"; // abu — pasif
      switch (item.Status) {
        case "OPEN":
          return "FFFFEBEE"; // merah muda
        case "PROSES":
          return item.StatusKirim === "SEBAGIAN" ? "FFF3E5F5" : "FFE3F2FD"; // ungu/biru
        case "JADI":
          return "FFE8F5E9"; // hijau muda
        case "DICLOSE":
          return "FFF5F5F5"; // abu
        default:
          return undefined;
      }
    };

    const getStatusFontColor = (item: SoHeader): string => {
      if (item.Aktif === "N") return "FF9E9E9E";
      switch (item.Status) {
        case "OPEN":
          return "FFC62828";
        case "PROSES":
          return item.StatusKirim === "SEBAGIAN" ? "FF6A1B9A" : "FF1565C0";
        case "JADI":
          return "FF2E7D32";
        case "DICLOSE":
          return "FF757575";
        default:
          return "FF212121";
      }
    };

    rows.forEach((item) => {
      const rowBg = getRowBg(item);

      const values = cols.map((c) => {
        if (["Tanggal", "Dateline", "DatelinePelayanan"].includes(c.key)) {
          const v = item[c.key as keyof SoHeader] as string;
          try {
            return v ? format(parseISO(v), "dd/MM/yyyy") : "-";
          } catch {
            return "-";
          }
        }
        if (c.key === "TglJadi") {
          const v = item.TglJadi as string;
          try {
            return v ? format(parseISO(v), "dd/MM/yyyy HH:mm") : "-";
          } catch {
            return "-";
          }
        }
        if (c.key === "DateModified") {
          const v = item.DateModified as string;
          try {
            return v ? format(parseISO(v), "dd/MM/yyyy HH:mm") : "-";
          } catch {
            return "-";
          }
        }
        if (c.key === "DipakaiDTF") return item.DipakaiDTF === "Y" ? "Y" : "N";
        if (c.key === "Aktif") return item.Aktif === "Y" ? "Aktif" : "Pasif";
        return (item[c.key as keyof SoHeader] as string | number) ?? "";
      });

      const row = sheet.addRow(values);
      row.eachCell({ includeEmpty: true }, (cell, colNum) => {
        cell.border = borderThin;
        cell.alignment = { horizontal: cols[colNum - 1]?.align ?? "left", vertical: "middle" };
        if (cols[colNum - 1]?.fmt) cell.numFmt = cols[colNum - 1].fmt!;
        if (rowBg) {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: rowBg } };
        }
        // Warnai kolom Status
        if (cols[colNum - 1]?.key === "Status") {
          cell.font = { bold: true, color: { argb: getStatusFontColor(item) } };
        }
      });
    });

    sheet.views = [{ state: "frozen", xSplit: 0, ySplit: 1 }];

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Export_SO_Header_${filters.startDate}_${filters.endDate}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`File Header berhasil diekspor (${rows.length} SO).`);
  } catch (error) {
    console.error(error);
    toast.error("Gagal mengekspor data header.");
  }
};

const soIdentityKeys = new Set([
  // Variasi nama kolom yang mungkin dari backend
  "Nomor SO",
  "Nomor",
  "nomor_so",
  "Tanggal",
  "tanggal",
  "Customer",
  "customer",
  "Nama Customer",
  "nama_customer",
  "Kd Customer",
  "kd_customer",
  "kdcus",
  "Status",
  "status",
  "Penawaran",
  "penawaran",
]);

const exportDetailData = async () => {
  if (filteredList.value.length === 0) return toast.warning("Tidak ada data untuk diekspor.");
  toast.info("Mengambil data detail dari server...");
  try {
    const response = await api.get<SoExportRow[]>("/so/export-details", {
      params: {
        startDate: filters.startDate,
        endDate: filters.endDate,
        cabang: filters.cabang,
      },
    });

    if (!response.data?.length) return toast.warning("Tidak ada data detail untuk diekspor.");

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

    // ── Sheet 1: Detail Flat ───────────────────────────
    const sheet1 = workbook.addWorksheet("SO Detail");

    // Ambil kolom dari data pertama
    type DetailRow = Record<string, string | number | null | undefined>;
    // Hanya SO yang tampil di tabel (sesuai filter tanggal, cabang, status, kolom, dan search)
    const headerMap = new Map(filteredList.value.map((h) => [h.Nomor, h]));
    const data: DetailRow[] = (response.data as DetailRow[]).filter((r) =>
      headerMap.has(String(r["Nomor SO"] ?? ""))
    );
    if (data.length === 0) return toast.warning("Tidak ada data detail untuk diekspor.");
    const firstRow = data[0];
    const keys = Object.keys(firstRow);

    // Definisi lebar & alignment per kolom berdasarkan nama
    const getColDef = (key: string) => {
      if (key.toLowerCase().includes("nomor")) return { width: 20, align: "left" as const };
      if (key.toLowerCase().includes("tanggal") || key.toLowerCase().includes("tgl"))
        return { width: 14, align: "center" as const };
      if (key.toLowerCase().includes("nama")) return { width: 28, align: "left" as const };
      if (key.toLowerCase().includes("kode") || key.toLowerCase().includes("kd"))
        return { width: 14, align: "left" as const };
      if (
        ["qty", "jumlah", "harga", "total", "nominal", "diskon", "dp", "belum"].some((k) =>
          key.toLowerCase().includes(k)
        )
      )
        return { width: 16, align: "right" as const, fmt: "#,##0" };
      if (key.toLowerCase().includes("status")) return { width: 14, align: "center" as const };
      if (key.toLowerCase().includes("ukuran")) return { width: 10, align: "center" as const };
      return { width: 16, align: "left" as const };
    };

    sheet1.columns = keys.map((k) => ({ width: getColDef(k).width }));

    // Header row
    const headerRow1 = sheet1.addRow(keys);
    headerRow1.height = 22;
    headerRow1.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { bold: true, color: { argb: "FF0D47A1" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE3F2FD" } };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.border = borderThin;
    });

    // Cari kolom nomor SO untuk alternating color
    const nomorKey = keys.find((k) => k.toLowerCase() === "nomor") ?? keys[0];
    const nomorColors: Record<string, string> = {};
    let toggle = false;
    let prevNomor = "";

    // Kolom identitas yang hanya tampil di baris pertama per nomor
    const identityKeys = new Set(keys.filter((k) => soIdentityKeys.has(k)));

    data.forEach((row) => {
      const nomor = String(row[nomorKey] ?? "");
      if (!(nomor in nomorColors)) {
        nomorColors[nomor] = toggle ? "FFF3F8FD" : "FFFAFAFA";
        toggle = !toggle;
      }
      const isNewNomor = nomor !== prevNomor;
      prevNomor = nomor;

      const values = keys.map((k) => {
        if (identityKeys.has(k) && !isNewNomor) return "";
        // Format tanggal
        const v = row[k];
        if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) {
          try {
            return format(parseISO(v), "dd/MM/yyyy");
          } catch {
            return v;
          }
        }
        return v ?? "";
      });

      const dataRow = sheet1.addRow(values);
      dataRow.eachCell({ includeEmpty: true }, (cell, colNum) => {
        const colDef = getColDef(keys[colNum - 1] ?? "");
        cell.border = {
          left: { style: "thin" },
          right: { style: "thin" },
          bottom: { style: "thin" },
          top: isNewNomor ? { style: "medium" } : { style: "thin" },
        };
        cell.alignment = { horizontal: colDef.align, vertical: "middle" };
        if ("fmt" in colDef && colDef.fmt) cell.numFmt = colDef.fmt;
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: nomorColors[nomor] } };
      });
    });

    // ── Sheet 2: Ringkasan per Nomor SO ───────────────
    const sheet2 = workbook.addWorksheet("Ringkasan per Nomor");

    const sumCols = [
      { header: "Nomor", width: 20, align: "left" as const },
      { header: "Tanggal", width: 13, align: "center" as const },
      { header: "Nama Customer", width: 28, align: "left" as const },
      { header: "Total Item", width: 10, align: "right" as const, fmt: "#,##0" },
      { header: "Total Qty SO", width: 13, align: "right" as const, fmt: "#,##0" },
      { header: "Status", width: 12, align: "center" as const },
    ];

    sheet2.columns = sumCols.map((c) => ({ width: c.width }));

    const sumHeader = sheet2.addRow(sumCols.map((c) => c.header));
    sumHeader.height = 22;
    sumHeader.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { bold: true, color: { argb: "FF0D47A1" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE3F2FD" } };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.border = borderThin;
    });

    // Group per nomor
    const grouped = new Map<string, { rows: DetailRow[]; totalQty: number }>();
    data.forEach((row) => {
      const nomor = String(row[nomorKey] ?? "");
      if (!grouped.has(nomor)) grouped.set(nomor, { rows: [], totalQty: 0 });
      const grp = grouped.get(nomor)!;
      grp.rows.push(row);
      // Cari kolom qty
      const qtyKey = keys.find(
        (k) => k.toLowerCase().includes("qty") || k.toLowerCase().includes("jumlah")
      );
      if (qtyKey) grp.totalQty += Number(row[qtyKey] ?? 0);
    });

    // Cari key tanggal, nama, status
    const tglKey = keys.find((k) => k.toLowerCase() === "tanggal") ?? "";

    let grandQty = 0;
    grouped.forEach((grp, nomor) => {
      const first = grp.rows[0];
      grandQty += grp.totalQty;
      const tglVal = first[tglKey];
      const tglStr =
        typeof tglVal === "string" && /^\d{4}-\d{2}-\d{2}/.test(tglVal)
          ? format(parseISO(tglVal), "dd/MM/yyyy")
          : String(tglVal ?? "-");

      const header = headerMap.get(nomor);
      const row = sheet2.addRow([
        nomor,
        tglStr,
        header?.Nama ?? "",
        grp.rows.length,
        grp.totalQty,
        header?.Status ?? "",
      ]);
      row.eachCell({ includeEmpty: true }, (cell, i) => {
        cell.border = borderThin;
        cell.alignment = { horizontal: sumCols[i - 1]?.align ?? "left", vertical: "middle" };
        if (sumCols[i - 1]?.fmt) cell.numFmt = sumCols[i - 1].fmt!;
      });
    });

    // Grand total
    const totalRowNum = sheet2.rowCount + 1;
    const gtRow = sheet2.addRow(["GRAND TOTAL :", "", "", grouped.size, grandQty, ""]);
    sheet2.mergeCells(`A${totalRowNum}:C${totalRowNum}`);
    gtRow.height = 22;
    gtRow.eachCell({ includeEmpty: true }, (cell, i) => {
      cell.font = { bold: true };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF5F5F5" } };
      cell.border = borderMedium;
      cell.alignment = { horizontal: sumCols[i - 1]?.align ?? "right", vertical: "middle" };
      if (sumCols[i - 1]?.fmt) cell.numFmt = sumCols[i - 1].fmt!;
    });

    sheet1.views = [{ state: "frozen", xSplit: 0, ySplit: 1 }];
    sheet2.views = [{ state: "frozen", xSplit: 0, ySplit: 1 }];

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Export_SO_Detail_${filters.startDate}_${filters.endDate}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Export detail berhasil: ${grouped.size} SO, ${data.length} baris.`);
  } catch (error) {
    console.error(error);
    toast.error("Gagal mengekspor data detail.");
  }
};

// Buat key unik untuk halaman ini agar tidak bentrok dengan halaman browse lain
const STORAGE_KEY = "so_browse_filters";

onMounted(async () => {
  if (hasViewPermission.value) {
    // =========================================================================
    // [PERBAIKAN BUG CACHE]
    // Paksa kembalikan cabang ke default user JIKA user BUKAN KDC.
    // Ini memastikan user toko tidak bisa 'mencuri' akses melihat cabang lain
    // hanya karena nyangkut dari sessionStorage user sebelumnya.
    // =========================================================================
    if (authStore.user?.cabang !== "KDC") {
      filters.cabang = authStore.user?.cabang || "";
    } else {
      // Jika KDC dan baru pertama kali buka, default ALL
      if (!filters.cabang) filters.cabang = "ALL";
    }

    // 1. Coba baca state filter dari Session Storage
    const savedFilters = sessionStorage.getItem(STORAGE_KEY);

    if (savedFilters) {
      const parsedFilters = JSON.parse(savedFilters);

      // [PERBAIKAN BUG CACHE]
      // Hanya izinkan 'menimpa' filter cabang dari storage JIKA user adalah KDC.
      // Kalau user Toko, cabang hasil parse dari storage dibuang (pakai yang sudah di-set di atas)
      if (authStore.user?.cabang !== "KDC") {
        delete parsedFilters.cabang;
      }

      // Timpa state 'filters' dengan data yang tersimpan
      Object.assign(filters, parsedFilters);

      // Jika Anda juga menyimpan filterSearchValue dan selectedFilterField
      if (parsedFilters.search) filterSearchValue.value = parsedFilters.search;
      if (parsedFilters.filterField) selectedFilterField.value = parsedFilters.filterField;
    } else {
      // Jika tidak ada (baru pertama kali buka), cek query params
      const queryStartDate = route.query.startDate as string;
      const queryEndDate = route.query.endDate as string;
      const queryStatus = route.query.status as string;

      if (queryStartDate && queryEndDate) {
        filters.startDate = queryStartDate;
        filters.endDate = queryEndDate;
      }
      if (queryStatus) {
        filters.status = queryStatus;
      }
    }

    await fetchCabangList();
    await fetchData();
    isMounted.value = true;
  }
});

watch(
  filters,
  () => {
    // 2. Setiap kali user mengubah filter (tanggal, cabang, dll), simpan ke Session Storage
    sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...filters,
        search: filterSearchValue.value,
        filterField: selectedFilterField.value,
      })
    );

    if (isMounted.value && hasViewPermission.value) {
      fetchData();
    }
  },
  { deep: true }
);

// Watch khusus pencarian agar juga memicu save (Jika blm ada)
watch([filterSearchValue, selectedFilterField], () => {
  sessionStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      ...filters,
      search: filterSearchValue.value,
      filterField: selectedFilterField.value,
    })
  );
});

// Deteksi saat user meninggalkan halaman ini
onBeforeRouteLeave((to, from, next) => {
  // Cek apakah halaman tujuan MASIH berhubungan dengan modul SO.
  // Asumsi form tambah/ubah Anda ada di bawah '/transaksi/penjualan/surat-pesanan'
  const isRelatedPage = to.path.includes("/surat-pesanan");

  if (!isRelatedPage) {
    // Jika pergi ke menu lain (misal: /dashboard atau /invoice), bersihkan memori!
    sessionStorage.removeItem(STORAGE_KEY);
  }

  next(); // Lanjutkan perpindahan halaman
});
</script>

<template>
  <PageLayout title="Surat Pesanan" desktop-mode icon="mdi-file-document-multiple-outline">
    <template #header-actions>
      <v-btn
        v-if="authStore.can(MENU_ID, 'insert')"
        size="small"
        class="btn-primary-red"
        variant="flat"
        prepend-icon="mdi-plus"
        @click="router.push('/transaksi/penjualan/surat-pesanan/new')"
        >Baru</v-btn
      >
      <v-btn
        v-if="authStore.can(MENU_ID, 'edit')"
        size="small"
        variant="tonal"
        class="btn-header-action"
        :disabled="!isSingleSelected"
        prepend-icon="mdi-pencil"
        @click="router.push(`/transaksi/penjualan/surat-pesanan/ubah/${selected[0].Nomor}`)"
        >Ubah</v-btn
      >
      <v-btn
        v-if="authStore.can(MENU_ID, 'view')"
        size="small"
        variant="tonal"
        class="btn-header-action"
        :disabled="!isSingleSelected"
        prepend-icon="mdi-printer"
        @click="printData"
        >Cetak</v-btn
      >
      <v-btn
        v-if="authStore.can(MENU_ID, 'view')"
        size="small"
        color="deep-purple"
        :disabled="!isSingleSelected"
        prepend-icon="mdi-map-marker-path"
        @click="trackOrder"
      >
        Lacak
      </v-btn>
      <v-menu offset-y v-if="authStore.can(MENU_ID, 'view')">
        <template v-slot:activator="{ props }">
          <v-btn
            variant="tonal"
            class="btn-header-action"
            size="small"
            prepend-icon="mdi-file-excel"
            v-bind="props"
          >
            Export Data
          </v-btn>
        </template>
        <v-list density="compact">
          <v-list-item @click="exportHeaderData" value="header">
            <template v-slot:prepend>
              <v-icon icon="mdi-table-headers-eye" size="small" class="mr-2"></v-icon>
            </template>
            <v-list-item-title>Export Header</v-list-item-title>
          </v-list-item>
          <v-list-item @click="exportDetailData" value="detail">
            <template v-slot:prepend>
              <v-icon icon="mdi-file-document-multiple-outline" size="small" class="mr-2"></v-icon>
            </template>
            <v-list-item-title>Export Detail</v-list-item-title>
          </v-list-item>
        </v-list>
      </v-menu>
      <v-divider vertical class="mx-2"></v-divider>
      <v-btn
        v-if="authStore.can(MENU_ID, 'edit')"
        size="small"
        :disabled="!isSingleSelected"
        class="btn-primary-red"
        variant="flat"
        prepend-icon="mdi-lock-outline"
        @click="openCloseDialog"
      >
        Close SO
      </v-btn>
    </template>

    <div v-if="!hasViewPermission" class="state-container">
      <v-icon size="64" class="mb-4">mdi-lock-outline</v-icon>
      <h3 class="text-h6">Akses Ditolak</h3>
    </div>

    <div v-else class="browse-content">
      <div class="filter-section px-2">
        <div class="d-flex align-center ga-1" style="flex-wrap: nowrap">
          <v-text-field
            v-model="filters.startDate"
            type="date"
            label="Dari"
            density="compact"
            hide-details
            variant="outlined"
            class="periode-field"
          />
          <v-text-field
            v-model="filters.endDate"
            type="date"
            label="S/D"
            density="compact"
            hide-details
            variant="outlined"
            class="periode-field"
          />
          <v-select
            v-model="filters.cabang"
            :items="cabangList"
            item-title="nama"
            item-value="kode"
            label="Cabang"
            density="compact"
            hide-details
            variant="outlined"
            class="cabang-select"
            :menu-props="{ class: 'so-filter-menu' }"
          />
        </div>

        <v-divider vertical class="mx-1" />

        <div class="d-flex align-center ga-1" style="flex-shrink: 0">
          <v-select
            v-model="selectedFilterField"
            :items="filterOptions"
            density="compact"
            hide-details
            variant="outlined"
            class="filterby-select"
            :menu-props="{ class: 'so-filter-menu' }"
          />
          <v-text-field
            v-model="filterSearchValue"
            label="Cari..."
            density="compact"
            hide-details
            variant="outlined"
            class="so-search-field"
            clearable
            prepend-inner-icon="mdi-magnify"
          />
        </div>

        <v-btn
          variant="tonal"
          size="small"
          icon="mdi-filter-off"
          class="reset-filter-btn ms-1"
          title="Reset Filter"
          @click="resetAllFilters"
        />

        <v-spacer />

        <div class="legend-group d-flex align-center ga-1">
          <div class="legend-badge legend-open"><v-icon size="12">mdi-circle</v-icon> Open</div>
          <div class="legend-badge legend-proc"><v-icon size="12">mdi-circle</v-icon> Proc</div>
          <div class="legend-badge legend-part"><v-icon size="12">mdi-circle</v-icon> Part</div>
          <div class="legend-badge legend-lunas"><v-icon size="12">mdi-circle</v-icon> Lunas</div>
          <div class="legend-badge legend-jadi"><v-icon size="12">mdi-circle</v-icon> Jadi</div>
          <div class="legend-badge legend-dtf"><v-icon size="12">mdi-circle</v-icon> DTF</div>
          <div class="legend-badge legend-grey">
            <v-icon size="12">mdi-circle</v-icon> Pasif / Close
          </div>
        </div>

        <v-btn @click="fetchData" icon="mdi-refresh" variant="text" size="small" />
      </div>

      <div class="table-container">
        <AppDataTable
          v-model="selected"
          v-model:expanded="expanded"
          :headers="headers"
          :items="filteredList"
          :loading="isLoading"
          :item-class="getRowTextColor"
          item-value="Nomor"
          density="compact"
          class="desktop-table header-browse-blue"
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
                <!-- ❌ Kolom tanpa filter -->
                <th
                  v-if="['data-table-expand', 'data-table-select'].includes(header.key)"
                  :style="{ width: header.width + 'px' }"
                  class="resizable-header"
                >
                  <div class="header-content">
                    <span>{{ header.title }}</span>
                  </div>
                  <div class="resizer" @mousedown.stop="onResizeStart($event, header)" />
                </th>

                <!-- ✅ Kolom dengan filter -->
                <th
                  v-else
                  :style="{ width: header.width + 'px' }"
                  class="resizable-header"
                  @click="toggleSort(header)"
                >
                  <div class="header-content">
                    <!-- Nama kolom -->
                    <span>{{ header.title }}</span>

                    <!-- Sort icon -->
                    <v-icon v-if="isSorted(header)" size="14">{{ getSortIcon(header) }}</v-icon>

                    <!-- FILTER ICON -->
                    <v-menu location="bottom start">
                      <template #activator="{ props }">
                        <v-icon
                          v-bind="props"
                          size="16"
                          class="ms-1"
                          @click.stop
                          :color="isFilterActive(header.key) ? 'blue' : ''"
                          :icon="
                            filterType(header.key) === 'custom'
                              ? 'mdi-filter-cog'
                              : filterType(header.key) === 'multi'
                              ? 'mdi-filter-multiple'
                              : 'mdi-filter-variant'
                          "
                        />
                      </template>

                      <v-list class="filter-menu">
                        <v-list-item @click.stop="clearColumnFilter(header.key)">
                          <v-list-item-title>(Select All)</v-list-item-title>
                        </v-list-item>

                        <v-divider />

                        <!-- MULTI SELECT -->
                        <v-list-item
                          v-for="val in uniqueValues(header.key)"
                          :key="val"
                          @click.stop="toggleMultiSelectValue(header.key, val)"
                        >
                          <template #prepend>
                            <v-checkbox
                              density="compact"
                              :model-value="columnFilters[header.key]?.values?.includes(val)"
                            />
                          </template>
                          <v-list-item-title>
                            {{ formatFilterValue(header.key, val) }}
                          </v-list-item-title>
                        </v-list-item>

                        <v-divider />

                        <!-- CUSTOM FILTER -->
                        <v-list-item @click.stop="openCustomFilter(header.key)">
                          <v-list-item-title class="custom-filter-item"
                            >(Custom Filter…)</v-list-item-title
                          >
                        </v-list-item>
                      </v-list>
                    </v-menu>
                  </div>

                  <div class="resizer" @mousedown.stop="onResizeStart($event, header)" />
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
            <td :class="getRowTextColor(item)">
              <template v-if="['Tanggal', 'Dateline', 'DatelinePelayanan'].includes(header.key)">
                {{
                  item[header.key]
                    ? format(parseISO(item[header.key] as string), "dd/MM/yyyy")
                    : "-"
                }}
              </template>

              <template v-else-if="header.key === 'TglJadi'">
                <span v-if="item.TglJadi" class="text-green-darken-2 font-weight-bold">
                  {{ format(parseISO(item.TglJadi as string), "dd/MM/yyyy HH:mm") }}
                </span>
                <span v-else>-</span>
              </template>

              <template v-else-if="header.key === 'ResiTracking'">
                <div class="d-flex align-center">
                  <v-icon size="small" class="mr-1 text-grey">mdi-barcode</v-icon>
                  <span class="font-weight-black text-teal-darken-3">{{ item.ResiTracking }}</span>
                </div>
              </template>

              <template v-else-if="header.key === 'Diskon'">
                <v-tooltip location="top" open-delay="200" content-class="bg-blue-grey-darken-4">
                  <template #activator="{ props }">
                    <span
                      v-bind="props"
                      :class="
                        item.Diskon > 0
                          ? 'cursor-pointer text-decoration-underline text-decoration-style-dashed'
                          : ''
                      "
                    >
                      {{ formatRupiah(Number(item.Diskon || 0)) }}
                    </span>
                  </template>

                  <div class="text-caption pa-2" v-if="item.Diskon > 0" style="min-width: 200px">
                    <div class="font-weight-black mb-2 text-yellow">RINCIAN KOMPONEN DISKON:</div>

                    <div
                      class="d-flex justify-space-between mb-1"
                      v-if="item.Promo && item.Promo.replace(/,?PRO-2026-003,?/g, '') !== ''"
                    >
                      <span>🎫 {{ item.Promo.replace(/,?PRO-2026-003,?/g, "") }}</span>
                      <span class="font-weight-bold text-green-accent-2 ms-3"
                        >- {{ formatRupiah(getDiscountSplit(item).base) }}</span
                      >
                    </div>

                    <div class="d-flex justify-space-between mb-1" v-if="item.Disc1 > 0">
                      <span>👤 Member ({{ item.Disc1 }}%)</span>
                      <span class="font-weight-bold text-green-accent-2 ms-3"
                        >- {{ formatRupiah(getDiscountSplit(item).base) }}</span
                      >
                    </div>

                    <div class="d-flex justify-space-between mb-1" v-if="item.Disc2 > 0">
                      <span>📍 G-Maps ({{ item.Disc2 }}%)</span>
                      <span class="font-weight-bold text-green-accent-2 ms-3"
                        >- {{ formatRupiah(getDiscountSplit(item).maps) }}</span
                      >
                    </div>

                    <div
                      class="d-flex justify-space-between mb-1"
                      v-if="!item.Promo && !item.Disc1 && !item.Disc2"
                    >
                      <span>📝 Manual / Otorisasi Khusus</span>
                      <span class="font-weight-bold text-green-accent-2 ms-3"
                        >- {{ formatRupiah(item.Diskon) }}</span
                      >
                    </div>

                    <v-divider class="my-1 border-opacity-50"></v-divider>
                    <div class="d-flex justify-space-between mt-1">
                      <span class="font-weight-bold">Total Diskon</span>
                      <span class="font-weight-black text-error"
                        >- {{ formatRupiah(item.Diskon) }}</span
                      >
                    </div>
                  </div>
                </v-tooltip>
              </template>

              <template
                v-else-if="['Nominal', 'Dp', 'QtySO', 'QtyInv', 'Belum'].includes(header.key)"
              >
                {{ formatRupiah(Number(item[header.key] || 0)) }}
              </template>
              <template v-else-if="header.key === 'StatusKirim'">
                <v-chip size="x-small" :color="item.StatusKirim === 'BELUM' ? 'orange' : 'indigo'">
                  {{ item.StatusKirim }}
                </v-chip>
              </template>
              <template v-else-if="header.key === 'UserModified'">
                {{ item.UserModified || "-" }}
              </template>
              <template v-else-if="header.key === 'DateModified'">
                {{
                  item.DateModified
                    ? format(parseISO(item.DateModified as string), "dd/MM/yyyy HH:mm")
                    : "-"
                }}
              </template>
              <template v-else-if="header.key === 'MpPesanan'">
                <span class="text-primary font-weight-bold" style="font-size: 11px">
                  {{ item.MpPesanan || "-" }}
                </span>
              </template>

              <template v-else-if="header.key === 'MpResi'">
                <div class="d-flex align-center">
                  <v-icon size="small" class="mr-1 text-grey" v-if="item.MpResi"
                    >mdi-barcode</v-icon
                  >
                  <span style="font-size: 11px">{{ item.MpResi || "-" }}</span>
                </div>
              </template>
              <template v-else-if="header.key === 'Aktif'">
                <v-chip size="x-small" :color="item.Aktif === 'Y' ? 'success' : 'grey'">
                  {{ item.Aktif === "Y" ? "Aktif" : "Pasif" }}
                </v-chip>
              </template>
              <template v-else-if="header.key === 'DipakaiDTF'">
                <v-chip
                  size="x-small"
                  :color="item.DipakaiDTF === 'Y' && item.Belum > 0 ? 'brown-darken-2' : 'grey'"
                  variant="tonal"
                >
                  {{ item.DipakaiDTF === "Y" && item.Belum > 0 ? "DTF" : "-" }}
                </v-chip>
              </template>

              <template v-else-if="header.key === 'Status'">
                <div class="d-flex align-center ga-1">
                  <span>{{ item.Status }}</span>
                  <v-tooltip
                    v-if="item.DpKurang === 'Y'"
                    :text="
                      Number(item.DpOtorisasi) === 1
                        ? 'DP kurang, sudah diotorisasi'
                        : 'DP belum memenuhi minimal'
                    "
                    location="top"
                  >
                    <template #activator="{ props }">
                      <v-icon
                        v-bind="props"
                        size="14"
                        :color="
                          Number(item.DpOtorisasi) === 1 ? 'green-darken-2' : 'orange-darken-2'
                        "
                        >{{
                          Number(item.DpOtorisasi) === 1 ? "mdi-check-circle" : "mdi-alert-circle"
                        }}</v-icon
                      >
                    </template>
                  </v-tooltip>
                </div>
              </template>

              <template v-else>
                {{ item[header.key] }}
              </template>
            </td>
          </template>

          <template #expanded-row="{ columns, item }">
            <tr>
              <td :colspan="columns.length" class="pa-0">
                <div class="detail-container">
                  <div class="detail-table-wrapper">
                    <div v-if="loadingDetails.has(item.Nomor)" class="text-center py-2">
                      Memuat detail...
                    </div>
                    <v-data-table
                      v-else-if="details[item.Nomor]"
                      :headers="detailHeaders"
                      :items="details[item.Nomor]"
                      item-value="Kode"
                      density="compact"
                      class="detail-table"
                      :items-per-page="-1"
                      hide-default-footer
                    >
                      <template #[`item.Nomor`]="{ item: detailItem }">{{
                        detailItem.Nomor
                      }}</template>

                      <template #[`item.Harga`]="{ item: detailItem }">{{
                        formatRupiah(Number(detailItem.Harga || 0))
                      }}</template>
                      <template #[`item.TotalSO`]="{ item: detailItem }">{{
                        formatRupiah(Number(detailItem.TotalSO || 0))
                      }}</template>
                      <template #bottom></template>
                    </v-data-table>
                    <div v-else class="text-center text-caption py-2">
                      Tidak ada data detail untuk nomor ini.
                    </div>
                  </div>
                </div>
              </td>
            </tr>
          </template>
        </AppDataTable>
      </div>
    </div>

    <v-dialog v-model="isCloseDialogVisible" max-width="500px" persistent>
      <v-card>
        <v-card-title class="text-subtitle-1">Isi Alasan Close SO</v-card-title>
        <v-card-text class="pa-4">
          <p class="text-caption mb-2">
            Anda akan menutup SO Nomor: <strong>{{ itemToClose?.Nomor }}</strong>
          </p>
          <v-textarea
            v-model="closeReason"
            label="Alasan"
            rows="3"
            variant="outlined"
            autofocus
          ></v-textarea>
        </v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn @click="isCloseDialogVisible = false">Batal</v-btn>
          <v-btn color="primary" @click="submitClose">Simpan</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="customFilterDialog" max-width="350px">
      <v-card>
        <v-card-title class="text-h6"> Custom Filter — {{ customFilter.key }} </v-card-title>

        <v-card-text>
          <v-select
            v-model="customFilter.operator"
            :items="[
              { title: '= (sama dengan)', value: '=' },
              { title: '≠ (tidak sama)', value: '!=' },
              { title: '>', value: '>' },
              { title: '≥', value: '>=' },
              { title: '<', value: '<' },
              { title: '≤', value: '<=' },
              { title: 'contains', value: 'contains' },
              { title: 'starts with', value: 'starts' },
              { title: 'ends with', value: 'ends' },
            ]"
            density="compact"
          />

          <v-text-field v-model="customFilter.value" density="compact" autofocus />
        </v-card-text>

        <v-card-actions>
          <v-spacer />
          <v-btn text @click="customFilterDialog = false">Cancel</v-btn>
          <v-btn color="primary" @click="applyCustomFilter">OK</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- AuthorizationModal untuk Close SO -->
    <AuthorizationModal
      v-if="isAuthCloseSoVisible"
      title="Otorisasi Close Surat Pesanan"
      jenis="CLOSE_SO"
      :transaksi="authCloseSoPayload.transaksi"
      :keterangan="authCloseSoPayload.keterangan"
      :nominal="authCloseSoPayload.nominal"
      @success="doCloseSo"
      @close="onAuthCloseSoCancelled"
    />
  </PageLayout>
</template>

<style scoped>
/* Layout Full Height */
.browse-content {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 64px - 32px);
  overflow: hidden;
}

.filter-section {
  flex-shrink: 0;
  padding: 8px;
  display: flex;
  align-items: center;
  gap: 12px;

  background-color: rgb(var(--v-theme-surface));
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.12);
}

.filter-section {
  flex-shrink: 0;
  padding: 8px;
  display: flex;
  align-items: center;
  gap: 12px;

  background-color: rgb(var(--v-theme-surface));
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.12);
}

.table-container {
  flex-grow: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* Table Style */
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

.desktop-table :deep(table) {
  width: max-content;
  min-width: 100%;
}

/* Header Resize */
.resizable-header {
  position: relative;
  background-color: #e3f2fd !important;
  color: #0d47a1 !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 40px !important;
  border-bottom: 2px solid #1976d2 !important;
  padding: 0 8px !important;
  user-select: none;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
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
  border-right: 2px solid #1565c0;
}

/* Detail Sticky */
.detail-container {
  position: sticky;
  left: 0;
  z-index: 2;

  display: flex;
  justify-content: flex-start;
  align-items: flex-start;

  background-color: rgb(var(--v-theme-surface));
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.12);

  padding: 12px 16px 12px 48px; /* Perkecil dari 64px ke 48px */
  width: fit-content;
  min-width: 100%;
  box-sizing: border-box;
}

.detail-table-wrapper {
  width: 100%;
  max-width: 1350px; /* Ubah dari 800px */

  background-color: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  border-radius: 4px;
  overflow: hidden;
}

/* Pewarnaan Teks Baris (TD) */
:deep(td.text-red) {
  color: red !important;
}

:deep(td.text-blue) {
  color: blue !important;
}

:deep(td.text-purple) {
  color: purple !important;
}

:deep(td.text-green-darken-2) {
  color: #388e3c !important;
}

/* Green Darken 2 */
:deep(td.text-grey) {
  color: grey !important;
}

.state-container {
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
}

.legend-group {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
}

.legend-item :deep(.v-icon) {
  opacity: 1 !important;
}

.legend-open :deep(.v-icon) {
  color: #d32f2f !important;
}

.legend-proc :deep(.v-icon) {
  color: #1976d2 !important;
}

.legend-part :deep(.v-icon) {
  color: #7b1fa2 !important;
}

.legend-lunas :deep(.v-icon) {
  color: #c51162 !important;
}

.legend-jadi :deep(.v-icon) {
  color: #2e7d32 !important;
}

.legend-dtf :deep(.v-icon) {
  color: #5d4037 !important;
}

:deep(td.text-magenta),
:deep(td.text-magenta *) {
  color: #c51162 !important;
  /* magenta cerah */
  font-weight: 700 !important;
}

:deep(td.text-brown-darken-2),
:deep(td.text-brown-darken-2 *) {
  color: #5d4037 !important;
  font-weight: 700 !important;
}

.legend-item {
  display: flex;
  align-items: center;
  gap: 4px;
  font-weight: 600;
  color: #444;
  /* Pastikan teks legenda terbaca */
}

.filter-section .btn-detail {
  height: 36px !important;
  width: auto !important;
  min-width: 120px !important;
  padding: 0 16px !important;
  font-size: 0.875rem !important;
  text-transform: none !important;
  /* supaya tidak kapital semua */
}

/* khusus warna merah Reset Filter */
.reset-filter-btn {
  color: #d32f2f !important;
  background-color: rgba(211, 47, 47, 0.15) !important;
}

.reset-filter-btn:hover {
  background-color: rgba(211, 47, 47, 0.25) !important;
}

/* ══════════════ TOMBOL HEADER TEMA MERAH ══════════════ */
.btn-primary-red {
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
}
.btn-primary-red:hover {
  filter: brightness(1.08);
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

/* ══════════════ FILTER SECTION AKSEN MERAH ══════════════ */
.filter-section {
  border-bottom: 2px solid rgba(183, 28, 28, 0.15) !important;
  background: linear-gradient(180deg, rgba(183, 28, 28, 0.03) 0%, transparent 100%);
}

/* --- Search bar diperpanjang, samakan dengan OfferView (FIX flex-shrink total) --- */
.filter-section .so-search-field {
  flex: 0 0 420px !important;
  width: 420px !important;
  min-width: 420px !important;
  max-width: 420px !important;
  flex-shrink: 0 !important;
}

.filter-section .so-search-field :deep(.v-input__control) {
  width: 100% !important;
}

.filter-section .so-search-field :deep(.v-field) {
  width: 100% !important;
  border-radius: 8px !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
  border: 1px solid rgba(183, 28, 28, 0.25) !important;
  box-shadow: none !important;
}

.filter-section .filterby-select :deep(.v-field),
.filter-section .cabang-select :deep(.v-field),
.filter-section .periode-field :deep(.v-field) {
  border-radius: 8px !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
  border: 1px solid rgba(183, 28, 28, 0.25) !important;
  box-shadow: none !important;
}

.filter-section .so-search-field :deep(.v-field__outline),
.filter-section .filterby-select :deep(.v-field__outline),
.filter-section .cabang-select :deep(.v-field__outline),
.filter-section .periode-field :deep(.v-field__outline) {
  display: none !important;
}

.filter-section .so-search-field :deep(.v-field--focused),
.filter-section .filterby-select :deep(.v-field--focused),
.filter-section .cabang-select :deep(.v-field--focused),
.filter-section .periode-field :deep(.v-field--focused) {
  border-color: #b71c1c !important;
  background-color: rgba(183, 28, 28, 0.07) !important;
}

.filter-section .so-search-field :deep(.v-field__prepend-inner .v-icon) {
  color: #b71c1c !important;
  opacity: 1 !important;
}

.filter-section .filterby-select :deep(.v-select__menu-icon),
.filter-section .cabang-select :deep(.v-select__menu-icon) {
  color: #b71c1c !important;
  opacity: 0.8 !important;
}

.filter-section .filterby-select {
  width: 190px;
}

/* --- Reset filter --- */
.reset-filter-btn {
  background-color: rgba(183, 28, 28, 0.1) !important;
  color: #b71c1c !important;
  border: 1px solid rgba(183, 28, 28, 0.25);
}
.reset-filter-btn:hover {
  background-color: rgba(183, 28, 28, 0.2) !important;
}

/* ══════════════ HEADER TABEL GRADIENT MERAH ══════════════ */
.resizable-header {
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
  box-shadow: 0 2px 6px rgba(183, 28, 28, 0.35);
  border-bottom: none !important;
}

.resizable-header .header-content span,
.resizable-header .v-icon {
  color: #ffffff !important;
}

.resizer:hover,
.resizable-header:hover .resizer {
  border-right: 2px solid #ffd54f !important;
}

/* ══════════════ ROW HOVER / STRIPE MERAH ══════════════ */
.desktop-table :deep(tbody tr:nth-child(even)) {
  background-color: rgba(183, 28, 28, 0.02);
}

.desktop-table :deep(tbody tr:hover) {
  background-color: rgba(183, 28, 28, 0.06) !important;
}

/* ══════════════ LEGEND BADGE ══════════════ */
.legend-group {
  font-size: 10.5px;
}

.legend-badge {
  display: flex;
  align-items: center;
  gap: 3px;
  padding: 3px 8px;
  border-radius: 10px;
  font-weight: 700;
  background-color: rgba(0, 0, 0, 0.04);
  color: rgba(0, 0, 0, 0.65);
}

.legend-open :deep(.v-icon) {
  color: #d32f2f !important;
}
.legend-proc :deep(.v-icon) {
  color: #1976d2 !important;
}
.legend-part :deep(.v-icon) {
  color: #7b1fa2 !important;
}
.legend-lunas :deep(.v-icon) {
  color: #c51162 !important;
}
.legend-jadi :deep(.v-icon) {
  color: #2e7d32 !important;
}
.legend-dtf :deep(.v-icon) {
  color: #5d4037 !important;
}

/* ══════════════ DETAIL TABLE (expanded row) ══════════════ */
.detail-table-wrapper {
  border-left: 3px solid #b71c1c !important;
}

.detail-table :deep(thead tr th) {
  background: linear-gradient(
    135deg,
    rgba(183, 28, 28, 0.85) 0%,
    rgba(142, 0, 0, 0.85) 100%
  ) !important;
  color: #ffffff !important;
}

/* ══════════════ PAGINATION FOOTER MERAH ══════════════ */
.desktop-table :deep(.v-data-table-footer) {
  padding: 8px 16px !important;
  border-top: 2px solid rgba(183, 28, 28, 0.15);
  background: linear-gradient(180deg, rgba(183, 28, 28, 0.03) 0%, transparent 100%);
}

.desktop-table :deep(.v-data-table-footer__items-per-page .v-field) {
  border-radius: 8px;
  background-color: rgba(183, 28, 28, 0.05);
}

.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon) {
  background-color: rgba(183, 28, 28, 0.06);
  border-radius: 8px !important;
  min-width: 32px !important;
  width: 32px;
  height: 32px;
}

.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon .v-icon) {
  color: #b71c1c;
}

.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon:not(.v-btn--disabled):hover) {
  background-color: #b71c1c;
}

.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon:not(.v-btn--disabled):hover .v-icon) {
  color: #ffffff !important;
}

.desktop-table :deep(.v-pagination .v-btn--active) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
}
</style>

<style>
.so-filter-menu .v-list-item--active {
  background-color: rgba(183, 28, 28, 0.1) !important;
  color: #b71c1c !important;
}
.so-filter-menu .v-list-item:hover {
  background-color: rgba(183, 28, 28, 0.06) !important;
}
</style>
