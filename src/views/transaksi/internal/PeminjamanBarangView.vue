<script setup lang="ts">
import { ref, reactive, onMounted, computed } from "vue";
import { useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import api from "@/services/api";
import { format, subDays, parseISO, differenceInCalendarDays } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import AppDataTable from "@/components/AppDataTable.vue";
import type { AxiosError } from "axios";
import ExcelJS from "exceljs";

// --- Tipe Data ---
interface PeminjamanItem {
  idrec: string;
  nomor: string;
  tanggal: string;
  deadline: string;
  store?: string;
  pic?: string;
  keterangan?: string;
  peminjam?: string;
  statusEdit: "WAIT" | "ACC" | "TOLAK" | "";
  statusKembali: "Y" | "N";
  userCreate: string;
  sisaHari?: number;
  noKembali?: string;
  tanggalKembali?: string;
  lamaPinjam?: number;
  keteranganKembali?: string;
  totalQty?: number;
  totalNominal?: number;
}

interface DetailItem {
  kode: string;
  nama: string;
  ukuran: string;
  jumlah: number;
}

interface PeminjamanExportRow {
  "Tanggal Pinjam"?: string | Date;
  Deadline?: string | Date;
  "Tgl Kembali"?: string | Date | null;
  [key: string]: unknown;
}

// --- Inisialisasi ---
const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();
const MENU_ID = "56";

// --- State ---
const filters = reactive({
  startDate: format(subDays(new Date(), 30), "yyyy-MM-dd"),
  endDate: format(new Date(), "yyyy-MM-dd"),
  // Jika KDC default 'ALL', jika Store default cabangnya sendiri
  cabang: authStore.user?.cabang === "KDC" ? "ALL" : authStore.user?.cabang || "",
});

const cabangList = ref<{ kode: string; nama: string }[]>([]);
const isKdc = computed(() => authStore.user?.cabang === "KDC");

const loading = ref(true);
const masterData = ref<PeminjamanItem[]>([]);
const selected = ref<PeminjamanItem[]>([]);
const expanded = ref<string[]>([]);
const loadingDetails = ref(new Set<string>());
const details = ref<Record<string, DetailItem[]>>({});
const dialogConfirm = reactive({ show: false, title: "", text: "", onConfirm: () => {} });

const headers = ref([
  { title: "", key: "data-table-expand", width: 50, fixed: true },
  { title: "Nomor", key: "nomor", width: 160, fixed: true },
  { title: "No. Pengembalian", key: "noKembali", width: 160 },
  { title: "Store", key: "store", width: 80 },
  { title: "PIC Peminjam", key: "pic", width: 150 },
  { title: "Keterangan", key: "keterangan", width: 200 },
  { title: "Total Qty", key: "totalQty", align: "end", width: 100 },
  { title: "Total Nominal", key: "totalNominal", align: "end", width: 130 },
  { title: "Tanggal Pinjam", key: "tanggal", width: 120 },
  { title: "Deadline", key: "deadline", width: 120 },
  { title: "Sisa Hari", key: "sisaHari", width: 100, align: "center" },
  { title: "Tgl Kembali", key: "tanggalKembali", width: 120 }, // <-- TAMBAHAN BARU
  { title: "Lama Pinjam", key: "lamaPinjam", width: 100, align: "center" }, // <-- TAMBAHAN BARU
  { title: "Status ACC", key: "statusEdit", align: "center", width: 120 },
  { title: "Sudah Kembali", key: "statusKembali", align: "center", width: 120 },
]);

const detailHeaders = [
  { title: "Kode Barang", key: "kode", width: "120px" },
  { title: "Nama Barang", key: "nama", width: "350px" },
  { title: "Ukuran", key: "ukuran", width: "80px" },
  { title: "Jumlah", key: "jumlah", align: "end", width: "100px" },
] as const;

// --- Methods ---
const fetchCabangList = async () => {
  if (!isKdc.value) return;
  try {
    // Gunakan endpoint lookup cabang yang sudah ada di aplikasi Anda
    const response = await api.get("/minta-barang/lookup/cabang");
    cabangList.value = [{ kode: "ALL", nama: "SEMUA CABANG" }, ...response.data];
  } catch (error) {
    console.error("Gagal memuat cabang", error);
  }
};

let fetchSeq = 0;

const fetchMasterData = async () => {
  const seq = ++fetchSeq;
  loading.value = true;
  selected.value = [];
  expanded.value = [];
  try {
    const response = await api.get("/peminjaman-barang", { params: filters });
    if (seq !== fetchSeq) return; // response lama, abaikan

    const today = new Date();
    masterData.value = response.data.map((item: PeminjamanItem) => {
      const tglPinjam = parseISO(item.tanggal);
      // Selisih hari kalender (bukan 24 jam penuh) supaya tidak bergeser sehari
      const sisa = differenceInCalendarDays(parseISO(item.deadline), today);
      const durasi = item.tanggalKembali
        ? differenceInCalendarDays(parseISO(item.tanggalKembali), tglPinjam)
        : differenceInCalendarDays(today, tglPinjam);

      return {
        ...item,
        sisaHari: sisa,
        lamaPinjam: durasi < 0 ? 0 : durasi,
      };
    });
  } catch (error) {
    if (seq !== fetchSeq) return;
    const err = error as AxiosError<{ message: string }>;
    toast.error(err.response?.data?.message || "Gagal mengambil data peminjaman.");
  } finally {
    if (seq === fetchSeq) loading.value = false;
  }
};

const loadDetails = async (newlyExpandedItems: PeminjamanItem[]) => {
  const itemToLoad = newlyExpandedItems.find(
    (item) => !details.value[item.nomor] && !loadingDetails.value.has(item.nomor)
  );
  if (!itemToLoad) return;

  const nomorToLoad = itemToLoad.nomor;
  loadingDetails.value.add(nomorToLoad);
  try {
    const response = await api.get("/peminjaman-barang/details", {
      params: { nomor: nomorToLoad },
    });
    details.value[nomorToLoad] = response.data;
  } catch (err: unknown) {
    const error = err as AxiosError<{ message?: string }>;

    toast.error(error.response?.data?.message || `Gagal memuat detail untuk ${nomorToLoad}`);
  } finally {
    loadingDetails.value.delete(nomorToLoad);
  }
};

const getRowClass = (item: PeminjamanItem) => {
  if (item.statusKembali === "Y") return "text-green-darken-2 font-weight-medium"; // Hijau jika sudah beres
  if (item.sisaHari !== undefined && item.sisaHari < 0)
    return "text-red-darken-4 font-weight-bold bg-red-lighten-5"; // Merah jika telat
  if (item.sisaHari !== undefined && item.sisaHari <= 3)
    return "text-orange-darken-3 font-weight-bold"; // Oranye jika mepet
  return "";
};

// --- Actions ---
const handleNew = () => router.push({ path: "/transaksi/internal/peminjaman-barang/create" });

// const handleDelete = () => {
//   if (selected.value.length !== 1 || selected.value[0].statusEdit !== "WAIT") {
//     return toast.warning("Hanya data dengan status WAIT yang bisa dihapus.");
//   }
//   const nomor = selected.value[0].nomor;
//   dialogConfirm.title = "Konfirmasi Hapus";
//   dialogConfirm.text = `Yakin menghapus peminjaman nomor ${nomor}?`;
//   dialogConfirm.onConfirm = async () => {
//     try {
//       await api.delete(`/peminjaman-barang/${nomor}`);
//       toast.success("Peminjaman berhasil dihapus.");
//       fetchMasterData();
//     } catch (error) {
//       toast.error("Gagal menghapus data.", error);
//     }
//   };
//   dialogConfirm.show = true;
// };

const handlePrint = () => {
  if (selected.value.length !== 1) return;
  const nomor = selected.value[0].nomor;

  // Membuka tab cetak
  const routeData = router.resolve({
    name: "PeminjamanBarangPrint",
    params: { nomor: nomor },
  });
  window.open(routeData.href, "_blank");
};

const handleRowClick = (_event: MouseEvent, { item }: { item: PeminjamanItem }) => {
  // Pastikan ref 'selected' didefinisikan sebagai ref<PeminjamanItem[]>([])
  selected.value = [item];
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

interface ExportColumn {
  header: string;
  key: string;
  width: number;
  numFmt?: string;
  align?: "left" | "center" | "right";
  sum?: boolean;
}

type ExportCell = string | number;

const EXCEL_RED = "FFB71C1C";
const EXCEL_RED_SOFT = "FFFDECEA";
const EXCEL_BORDER = { style: "thin" as const, color: { argb: "FFBDBDBD" } };

const buildStyledWorkbook = async (opts: {
  sheetName: string;
  title: string;
  subtitle: string;
  columns: ExportColumn[];
  rows: Record<string, ExportCell>[];
  filename: string;
  groupIds?: number[]; // indeks dokumen per baris, untuk zebra & pemisah per dokumen
}) => {
  const { sheetName, title, subtitle, columns, rows, filename, groupIds } = opts;
  const colCount = columns.length;
  const HEADER_ROW = 4;

  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet(sheetName, {
    views: [{ state: "frozen", ySplit: HEADER_ROW }],
  });
  ws.columns = columns.map((c) => ({ key: c.key, width: c.width }));

  // Judul & periode
  ws.mergeCells(1, 1, 1, colCount);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = title;
  titleCell.font = { bold: true, size: 14, color: { argb: EXCEL_RED } };
  titleCell.alignment = { vertical: "middle", horizontal: "left" };
  ws.getRow(1).height = 24;

  ws.mergeCells(2, 1, 2, colCount);
  const subtitleCell = ws.getCell(2, 1);
  subtitleCell.value = subtitle;
  subtitleCell.font = { italic: true, size: 10, color: { argb: "FF616161" } };

  // Header kolom
  const headerRow = ws.getRow(HEADER_ROW);
  headerRow.height = 24;
  columns.forEach((c, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: EXCEL_RED } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = {
      top: EXCEL_BORDER,
      left: EXCEL_BORDER,
      bottom: EXCEL_BORDER,
      right: EXCEL_BORDER,
    };
  });

  // Data
  rows.forEach((r, idx) => {
    const row = ws.getRow(HEADER_ROW + 1 + idx);
    const group = groupIds ? groupIds[idx] : idx;
    const isGroupStart = groupIds !== undefined && idx > 0 && groupIds[idx] !== groupIds[idx - 1];

    columns.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      cell.value = r[c.key];
      if (c.numFmt) cell.numFmt = c.numFmt;
      cell.alignment = {
        vertical: "middle",
        horizontal: c.align ?? (typeof r[c.key] === "number" ? "right" : "left"),
      };
      cell.border = {
        top: isGroupStart ? { style: "thin", color: { argb: EXCEL_RED } } : EXCEL_BORDER,
        left: EXCEL_BORDER,
        bottom: EXCEL_BORDER,
        right: EXCEL_BORDER,
      };
      if (group % 2 === 1) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFAFAFA" } };
      }
    });
  });

  // Baris total (hanya kolom bertanda sum)
  const firstSum = columns.findIndex((c) => c.sum);
  if (firstSum >= 0) {
    const totalRowNum = HEADER_ROW + 1 + rows.length;
    const totalRow = ws.getRow(totalRowNum);
    columns.forEach((c, i) => {
      const cell = totalRow.getCell(i + 1);
      if (c.sum) {
        cell.value = rows.reduce((acc, r) => acc + Number(r[c.key] ?? 0), 0);
        if (c.numFmt) cell.numFmt = c.numFmt;
        cell.alignment = { vertical: "middle", horizontal: "right" };
      }
      cell.font = { bold: true, color: { argb: EXCEL_RED } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: EXCEL_RED_SOFT } };
      cell.border = {
        top: { style: "medium", color: { argb: EXCEL_RED } },
        left: EXCEL_BORDER,
        bottom: EXCEL_BORDER,
        right: EXCEL_BORDER,
      };
    });
    if (firstSum > 0) {
      ws.mergeCells(totalRowNum, 1, totalRowNum, firstSum);
      const label = ws.getCell(totalRowNum, 1);
      label.value = "TOTAL";
      label.alignment = { vertical: "middle", horizontal: "right" };
    }
  }

  ws.autoFilter = {
    from: { row: HEADER_ROW, column: 1 },
    to: { row: HEADER_ROW, column: colCount },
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

const txt = (v: unknown): string => (v === null || v === undefined ? "" : String(v));
const num = (v: unknown): number => Number(v ?? 0) || 0;

const exportData = async (type: "header" | "detail") => {
  const periode = `Periode : ${formatDateIndo(filters.startDate)} s/d ${formatDateIndo(
    filters.endDate
  )}`;

  // === EXPORT HEADER (dari data yang tampil di halaman) ===
  if (type === "header") {
    if (masterData.value.length === 0) {
      toast.warning("Tidak ada data header untuk diekspor.");
      return;
    }

    try {
      const columns: ExportColumn[] = [
        { header: "Nomor", key: "nomor", width: 20 },
        { header: "No. Pengembalian", key: "noKembali", width: 20 },
        { header: "Store", key: "store", width: 10, align: "center" },
        { header: "PIC Peminjam", key: "pic", width: 22 },
        { header: "Keterangan", key: "keterangan", width: 32 },
        { header: "Total Qty", key: "totalQty", width: 12, numFmt: "#,##0", sum: true },
        { header: "Total Nominal", key: "totalNominal", width: 18, numFmt: "#,##0", sum: true },
        { header: "Tanggal Pinjam", key: "tanggal", width: 18 },
        { header: "Deadline", key: "deadline", width: 18 },
        { header: "Sisa Hari", key: "sisaHari", width: 10, align: "center" },
        { header: "Tgl Kembali", key: "tanggalKembali", width: 18 },
        { header: "Lama Pinjam (Hari)", key: "lamaPinjam", width: 16, align: "center" },
        { header: "Status ACC", key: "statusEdit", width: 12, align: "center" },
        { header: "Sudah Kembali", key: "sudahKembali", width: 14, align: "center" },
      ];

      const rows = masterData.value.map((item) => ({
        nomor: item.nomor,
        noKembali: item.noKembali ?? "",
        store: item.store ?? "",
        pic: item.pic ?? "",
        keterangan: item.keterangan ?? "",
        totalQty: num(item.totalQty),
        totalNominal: num(item.totalNominal),
        tanggal: formatDateIndo(item.tanggal),
        deadline: formatDateIndo(item.deadline),
        sisaHari: item.statusKembali === "Y" ? "-" : item.sisaHari ?? "",
        tanggalKembali: item.tanggalKembali ? formatDateIndo(item.tanggalKembali) : "",
        lamaPinjam: item.lamaPinjam ?? "",
        statusEdit: item.statusEdit,
        sudahKembali: item.statusKembali === "Y" ? "Ya" : "Tidak",
      }));

      await buildStyledWorkbook({
        sheetName: "Peminjaman Header",
        title: "LAPORAN PEMINJAMAN BARANG",
        subtitle: periode,
        columns,
        rows,
        filename: `Export_Peminjaman_Header_${filters.startDate}_${filters.endDate}.xlsx`,
      });
      toast.success(`File Header berhasil dibuat (${rows.length} dokumen).`);
    } catch (error) {
      console.error(error);
      toast.error("Gagal membuat file Excel.");
    }
    return;
  }

  // === EXPORT DETAIL (dari server, filter sama) ===
  const loadingToastId = toast.info("Mengambil data detail dari server...", { timeout: false });

  try {
    const response = await api.get<PeminjamanExportRow[]>("/peminjaman-barang/export-details", {
      params: filters,
      timeout: 180000,
    });

    const exportRows = response.data;
    if (exportRows.length === 0) {
      toast.warning("Tidak ada data detail untuk diekspor pada filter ini.");
      return;
    }

    const columns: ExportColumn[] = [
      { header: "Nomor", key: "nomor", width: 20 },
      { header: "Tanggal Pinjam", key: "tanggal", width: 18 },
      { header: "Deadline", key: "deadline", width: 18 },
      { header: "Store", key: "store", width: 10, align: "center" },
      { header: "PIC Peminjam", key: "pic", width: 22 },
      { header: "Keterangan", key: "keterangan", width: 30 },
      { header: "Status ACC", key: "statusAcc", width: 12, align: "center" },
      { header: "Sudah Kembali", key: "sudahKembali", width: 14, align: "center" },
      { header: "No. Pengembalian", key: "noKembali", width: 20 },
      { header: "Tgl Kembali", key: "tglKembali", width: 18 },
      { header: "Kode Barang", key: "kode", width: 16 },
      { header: "Nama Barang", key: "nama", width: 38 },
      { header: "Ukuran", key: "ukuran", width: 10, align: "center" },
      { header: "Jumlah", key: "jumlah", width: 10, numFmt: "#,##0", sum: true },
      { header: "Harga", key: "harga", width: 14, numFmt: "#,##0" },
      { header: "Nominal", key: "nominal", width: 16, numFmt: "#,##0", sum: true },
    ];

    // Data sudah terurut per Nomor dari server, jadi dokumen yang sama berurutan.
    // Kolom header hanya ditulis di baris pertama tiap dokumen.
    let prevNomor = "";
    let groupNo = -1;
    const groupIds: number[] = [];

    const rows = exportRows.map((row) => {
      const nomor = txt(row["Nomor"]);
      const isFirst = nomor !== prevNomor;
      if (isFirst) {
        groupNo += 1;
        prevNomor = nomor;
      }
      groupIds.push(groupNo);

      return {
        nomor: isFirst ? nomor : "",
        tanggal: isFirst && row["Tanggal Pinjam"] ? formatDateIndo(row["Tanggal Pinjam"]) : "",
        deadline: isFirst && row["Deadline"] ? formatDateIndo(row["Deadline"]) : "",
        store: isFirst ? txt(row["Store"]) : "",
        pic: isFirst ? txt(row["PIC Peminjam"]) : "",
        keterangan: isFirst ? txt(row["Keterangan"]) : "",
        statusAcc: isFirst ? txt(row["Status ACC"]) : "",
        sudahKembali: isFirst ? (row["Sudah Kembali"] === "Y" ? "Ya" : "Tidak") : "",
        noKembali: isFirst ? txt(row["No Pengembalian"]) : "",
        tglKembali: isFirst && row["Tgl Kembali"] ? formatDateIndo(row["Tgl Kembali"]) : "",
        kode: txt(row["Kode Barang"]),
        nama: txt(row["Nama Barang"]),
        ukuran: txt(row["Ukuran"]),
        jumlah: num(row["Jumlah"]),
        harga: num(row["Harga"]),
        nominal: num(row["Nominal"]),
      };
    });

    await buildStyledWorkbook({
      sheetName: "Peminjaman Detail",
      title: "LAPORAN DETAIL PEMINJAMAN BARANG",
      subtitle: periode,
      columns,
      rows,
      groupIds,
      filename: `Export_Peminjaman_Detail_${filters.startDate}_${filters.endDate}.xlsx`,
    });

    const jmlDokumen = groupNo + 1;
    toast.success(`File Detail berhasil dibuat (${jmlDokumen} dokumen, ${rows.length} baris).`);
  } catch (error) {
    let message = "Gagal mengekspor data detail.";
    if (error instanceof Error) message = error.message;
    toast.error(message);
  } finally {
    toast.dismiss(loadingToastId);
  }
};

onMounted(() => {
  fetchCabangList();
  fetchMasterData();
});
</script>

<template>
  <PageLayout title="Monitoring Peminjaman Barang" :menu-id="MENU_ID">
    <template #header-actions>
      <v-btn
        v-if="authStore.can(MENU_ID, 'insert')"
        size="small"
        class="btn-primary-red"
        variant="flat"
        prepend-icon="mdi-plus"
        @click="handleNew"
        >Pinjam Baru</v-btn
      >
      <v-btn
        size="small"
        variant="tonal"
        class="btn-header-action"
        prepend-icon="mdi-keyboard-return"
        :disabled="selected.length !== 1 || selected[0].statusKembali === 'Y'"
        @click="router.push(`/peminjaman-barang/return/${selected[0].nomor}`)"
      >
        Kembalikan
      </v-btn>
      <v-btn
        size="small"
        variant="tonal"
        class="btn-header-action"
        prepend-icon="mdi-printer"
        @click="handlePrint"
        :disabled="selected.length !== 1"
      >
        Cetak
      </v-btn>
      <v-menu v-if="authStore.can(MENU_ID, 'view')" offset-y>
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
          <v-list-item @click="exportData('header')">
            <v-list-item-title>Export Header</v-list-item-title>
          </v-list-item>
          <v-list-item @click="exportData('detail')">
            <v-list-item-title>Export Detail</v-list-item-title>
          </v-list-item>
        </v-list>
      </v-menu>
      <!-- <v-btn v-if="authStore.can(MENU_ID, 'delete')" size="small" color="error" prepend-icon="mdi-delete"
        @click="handleDelete" :disabled="selected.length !== 1">Hapus</v-btn> -->
    </template>

    <div class="browse-content">
      <div class="filter-section">
        <v-label>Periode Pinjam:</v-label>
        <v-text-field
          v-model="filters.startDate"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          style="max-width: 160px"
          @change="fetchMasterData"
        />
        <v-label class="mx-2">s/d</v-label>
        <v-text-field
          v-model="filters.endDate"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          style="max-width: 160px"
          @change="fetchMasterData"
        />
        <template v-if="isKdc">
          <v-label class="ms-4">Cabang:</v-label>
          <v-select
            v-model="filters.cabang"
            :items="cabangList"
            item-title="nama"
            item-value="kode"
            density="compact"
            hide-details
            variant="outlined"
            style="max-width: 200px"
            class="ms-2"
            @update:model-value="fetchMasterData"
          />
        </template>
        <v-spacer />
        <v-btn
          @click="fetchMasterData"
          icon="mdi-refresh"
          variant="text"
          size="small"
          :loading="loading"
        />
      </div>

      <div class="table-container">
        <AppDataTable
          v-model="selected"
          v-model:expanded="expanded"
          :headers="headers"
          :items="masterData"
          :loading="loading"
          item-value="nomor"
          density="compact"
          class="desktop-table header-browse-blue custom-highlight-table"
          show-select
          fixed-header
          show-expand
          single-select
          return-object
          @update:expanded="loadDetails"
          @click:row="handleRowClick"
        >
          <template #[`item.nomor`]="{ item }">
            <span :class="getRowClass(item)">{{ item.nomor }}</span>
          </template>

          <template #[`item.totalNominal`]="{ item }">
            <span class="font-weight-bold text-deep-purple-darken-2">
              Rp {{ Number(item.totalNominal || 0).toLocaleString("id-ID") }}
            </span>
          </template>

          <template #[`item.noKembali`]="{ item }">
            <v-tooltip
              v-if="item.noKembali"
              location="top"
              open-delay="200"
              content-class="bg-blue-grey-darken-4"
            >
              <template #activator="{ props }">
                <v-chip
                  v-bind="props"
                  size="x-small"
                  color="green-darken-1"
                  variant="flat"
                  class="font-weight-bold cursor-pointer text-decoration-underline text-decoration-style-dashed"
                >
                  {{ item.noKembali }}
                </v-chip>
              </template>

              <div class="pa-1 text-caption" style="max-width: 250px">
                <div class="text-amber font-weight-bold mb-1">
                  <v-icon size="x-small" color="amber" class="mr-1">mdi-note-text-outline</v-icon>
                  Kondisi Barang Saat Kembali:
                </div>
                <div class="text-white text-pre-line" style="line-height: 1.3">
                  {{ item.keteranganKembali || "Tidak ada catatan." }}
                </div>
              </div>
            </v-tooltip>

            <span v-else class="text-grey-lighten-1 text-caption">Belum Kembali</span>
          </template>

          <template #[`item.tanggal`]="{ item }">
            {{ format(parseISO(item.tanggal), "dd/MM/yyyy") }}
          </template>

          <template #[`item.deadline`]="{ item }">
            {{ format(parseISO(item.deadline), "dd/MM/yyyy") }}
          </template>

          <template #[`item.sisaHari`]="{ item }">
            <v-chip
              v-if="item.statusKembali === 'N'"
              size="x-small"
              :color="item.sisaHari! < 0 ? 'red' : item.sisaHari! <= 3 ? 'orange' : 'grey'"
            >
              {{ item.sisaHari }} Hari
            </v-chip>
            <v-icon v-else color="success" size="small">mdi-check-circle</v-icon>
          </template>

          <template #[`item.statusEdit`]="{ item }">
            <v-chip
              size="x-small"
              :color="
                item.statusEdit === 'ACC' ? 'green' : item.statusEdit === 'TOLAK' ? 'red' : 'blue'
              "
            >
              {{ item.statusEdit }}
            </v-chip>
          </template>

          <template #[`item.statusKembali`]="{ item }">
            <v-icon :color="item.statusKembali === 'Y' ? 'success' : 'grey'" size="small">
              {{
                item.statusKembali === "Y" ? "mdi-checkbox-marked" : "mdi-checkbox-blank-outline"
              }}
            </v-icon>
          </template>

          <template #[`item.tanggalKembali`]="{ item }">
            <span v-if="item.tanggalKembali">
              {{ format(parseISO(item.tanggalKembali), "dd/MM/yyyy") }}
            </span>
            <span v-else class="text-grey-lighten-1">-</span>
          </template>

          <template #[`item.lamaPinjam`]="{ item }">
            <v-chip
              size="x-small"
              :color="item.statusKembali === 'Y' ? 'green-darken-2' : 'blue-grey'"
            >
              {{ item.lamaPinjam }} Hari
            </v-chip>
          </template>

          <template #expanded-row="{ columns, item }">
            <tr>
              <td :colspan="columns.length" class="pa-0">
                <div class="detail-container">
                  <div class="detail-table-wrapper shadow-sm">
                    <v-data-table
                      v-if="details[item.nomor]"
                      :headers="detailHeaders"
                      :items="details[item.nomor]"
                      density="compact"
                      hide-default-footer
                      class="detail-table"
                      :items-per-page="-1"
                    >
                      <template #[`item.jumlah`]="{ value }">
                        <div class="text-end font-weight-bold">{{ value }}</div>
                      </template>
                      <template #bottom></template>
                    </v-data-table>

                    <div v-else class="text-center pa-4 text-caption">
                      <v-progress-circular indeterminate size="20" width="2" class="me-2" />
                      Memuat detail...
                    </div>
                  </div>
                </div>
              </td>
            </tr>
          </template>
        </AppDataTable>
      </div>
    </div>

    <v-dialog v-model="dialogConfirm.show" max-width="400px" persistent>
      <v-card>
        <v-card-title class="text-h6 font-weight-bold">{{ dialogConfirm.title }}</v-card-title>
        <v-card-text class="pa-5 text-body-1 text-pre-line">
          {{ dialogConfirm.text }}
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn text @click="dialogConfirm.show = false">Batal</v-btn>
          <v-btn
            color="primary"
            variant="tonal"
            @click="
              dialogConfirm.onConfirm();
              dialogConfirm.show = false;
            "
            >Ya, Hapus</v-btn
          >
        </v-card-actions>
      </v-card>
    </v-dialog>
  </PageLayout>
</template>

<style scoped>
/* Overlay di level td supaya sel freeze tetap solid dan teks tidak tembus */
.custom-highlight-table :deep(tbody tr:nth-child(even) > td) {
  background-image: linear-gradient(rgba(183, 28, 28, 0.02), rgba(183, 28, 28, 0.02));
}

.custom-highlight-table :deep(tbody tr:hover > td) {
  background-image: linear-gradient(rgba(183, 28, 28, 0.06), rgba(183, 28, 28, 0.06));
}

.custom-highlight-table :deep(tbody tr.v-data-table__selected > td),
.custom-highlight-table :deep(tbody tr.v-data-table__tr--selected > td) {
  background-image: linear-gradient(rgba(183, 28, 28, 0.12), rgba(183, 28, 28, 0.12));
}

.custom-highlight-table :deep(tbody tr:hover) {
  cursor: pointer;
}

.custom-highlight-table :deep(tbody td.v-data-table-column--fixed),
.custom-highlight-table :deep(tbody td[style*="sticky"]) {
  background-color: rgb(var(--v-theme-surface));
}

.browse-content {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 110px);
  /* Sesuaikan agar pas satu layar */
  overflow: hidden;
}

.filter-section {
  padding: 12px;
  display: flex;
  align-items: center;
  gap: 8px;
  border-bottom: 2px solid rgba(183, 28, 28, 0.15);
  background: linear-gradient(180deg, rgba(183, 28, 28, 0.03) 0%, transparent 100%);
}

.table-container {
  flex-grow: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  /* Mencegah scrollbar ganda di luar */
  margin: 0 12px 12px 12px;
  border: 1px solid rgba(183, 28, 28, 0.2);
  border-radius: 8px;
}

.desktop-table {
  flex-grow: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  /* ⭐ WAJIB */
}

.desktop-table :deep(.v-table__wrapper) {
  flex: 1 1 auto;
  /* ⭐ BUKAN height */
  min-height: 0;
  /* ⭐ WAJIB */
  overflow-y: auto;
  overflow-x: auto;
}

.desktop-table :deep(table) {
  width: max-content;
  min-width: 100%;
}

.detail-container {
  position: sticky;
  left: 0;
  z-index: 2;

  display: flex;
  justify-content: flex-start;
  align-items: flex-start;

  background-color: #f8f9fa;
  border-bottom: 1px solid rgba(0, 0, 0, 0.12);

  padding: 12px 12px 12px 64px;
  min-width: 100%;
  width: fit-content;
  box-sizing: border-box;
}

.detail-table :deep(.v-table__wrapper) {
  overflow: visible !important;
}

.detail-table :deep(thead) {
  position: sticky;
  top: 0;
  z-index: 5;
}

.detail-table-wrapper {
  width: 100%;
  max-width: 900px;
  background-color: white;
  border: 1px solid rgba(0, 0, 0, 0.12);
  border-left: 3px solid #b71c1c;
  border-radius: 4px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);

  /* biarkan parent yang scroll */
  overflow: visible;
}

.detail-table :deep(thead tr th) {
  background: linear-gradient(
    135deg,
    rgba(183, 28, 28, 0.85) 0%,
    rgba(142, 0, 0, 0.85) 100%
  ) !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  height: 32px !important;
  font-size: 10px !important;
  text-transform: none !important;
  box-shadow: none !important;
  position: sticky;
  top: 0;
  z-index: 5;
}

.detail-table :deep(tbody tr td) {
  height: 32px !important;
  font-size: 11px !important;
}

.text-pre-line {
  white-space: pre-line !important;
}

/* ══════════════ HEADER TABEL UTAMA MERAH ══════════════ */
.desktop-table :deep(thead th) {
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
  box-shadow: 0 2px 6px rgba(183, 28, 28, 0.35);
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 40px !important;
  border-bottom: none !important;
}
.desktop-table :deep(thead th .v-icon),
.desktop-table :deep(thead th .v-data-table-header__content),
.desktop-table :deep(thead th .v-data-table-header__sort-icon) {
  color: #ffffff !important;
}

/* ══════════════ FILTER ══════════════ */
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
.filter-section :deep(.v-select__menu-icon) {
  color: #b71c1c !important;
  opacity: 0.8 !important;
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
