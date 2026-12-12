<script setup lang="ts">
import { ref, reactive, onMounted, computed, nextTick, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import { useUiStore } from "@/stores/uiStore";
import { useUnsavedChanges } from "@/composables/useUnsavedChanges";
import api from "@/services/api";
import { format } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import GudangSearchModal from "@/components/lookup/GudangSearchModal.vue";
import ProductSidePanel from "@/components/panel/ProductSidePanel.vue";
import type { ProductPanelSelection } from "@/components/panel/ProductSidePanel.vue";
import ReturJualOnlineSearchModal from "@/components/lookup/ReturJualOnlineSearchModal.vue";
import axios, { AxiosError } from "axios";

// --- Tipe Data ---
interface Header {
  nomor: string;
  tanggal: string;
  gudangDc: { kode: string; nama: string };
  keterangan: string;
}

interface Item {
  id: number;
  kode: string;
  nama: string;
  ukuran: string;
  stok: number;
  jumlah: number;
  harga: number;
  hargaDtf: number;
  jenis: string;
  ket: string;
  diskon: number;
  hargabaru: number;
  kodebaru: string;
  barcode: string;
  unitSerial?: string;
  unitSerials?: string[];
}

interface ReturJualLookup {
  Nomor: string;
  Tanggal: string;
  Invoice: string;
  Qty: number;
}

interface ItemFromRJ {
  kode: string;
  barcode: string;
  nama: string;
  ukuran: string;
  jumlah: number;
  stok: number;
  unitSerials?: string[];
}

interface BackendReturItem {
  kode: string;
  barcode: string;
  nama: string;
  ukuran: string;
  stok: number | string;
  jumlah: number | string;
  harga?: number | string;
}

interface UnitForRetur {
  unitSerial: string;
  kode: string;
  ukuran: string;
  nama: string;
  barcode: string;
}

interface ProductByBarcode {
  kode: string;
  barcode: string;
  nama: string;
  ukuran: string;
  stok: number | string;
}

// --- Inisialisasi & State ---
const router = useRouter();
const route = useRoute();
const toast = useToast();
const authStore = useAuthStore();
const uiStore = useUiStore();
const { markAsSaved } = useUnsavedChanges();
const MENU_ID = "32";

const isEditMode = computed(() => !!route.params.nomor);
const pageTitle = computed(() =>
  isEditMode.value ? "Ubah Retur Barang ke DC" : "Buat Retur Barang ke DC"
);
const canView = computed(() => authStore.can(MENU_ID, "view"));
const canInsert = computed(() => authStore.can(MENU_ID, "insert"));
const canEdit = computed(() => authStore.can(MENU_ID, "edit"));
const canSave = computed(() => (isEditMode.value ? canEdit.value : canInsert.value));
const isKON = computed(() => authStore.user?.cabang === "KON");
const dialogRJ = ref(false);

const header = reactive<Header>({
  nomor: "",
  tanggal: format(new Date(), "yyyy-MM-dd"),
  gudangDc: { kode: "KDC", nama: "PUSAT" },
  keterangan: "",
});

const items = ref<Item[]>([]);
const isLoading = ref(true);
const isSaving = ref(false);
const scannedBarcode = ref("");
const scannerInputRef = ref<{ focus: () => void } | null>(null);
const lastScannedInfo = ref<{ text: string; type: "success" | "warning" | "error" } | null>(null);

const dialog = reactive({ gudangSearch: false });
const isProductPanelVisible = ref(false);
const activeRowIndex = ref(0);

const dialogConfirm = reactive({
  show: false,
  title: "",
  text: "",
  isWarning: false,
  onConfirm: () => {},
});

const tableHeaders = [
  { title: "#", key: "no", width: "44px", align: "center", sortable: false },
  { title: "KODE BARANG", key: "kode", width: "145px" },
  { title: "NAMA BARANG", key: "nama", width: "290px" },
  { title: "SIZE", key: "ukuran", width: "72px", align: "center" },
  { title: "STOK", key: "stok", align: "end", width: "80px" },
  { title: "JUMLAH", key: "jumlah", align: "end", width: "105px" },
  { title: "BARCODE", key: "barcode", width: "125px" },
  { title: "AKSI", key: "actions", sortable: false, align: "center", width: "54px" },
] as const;

// --- Computed Ringkasan ---
const validItems = computed(() => items.value.filter((i) => i.kode && i.kode.trim() !== ""));

const summary = computed(() => {
  let totalQty = 0;
  let totalStok = 0;
  let unitQrCount = 0;
  let overStockCount = 0;

  for (const item of validItems.value) {
    const qty = Number(item.jumlah || 0);
    const stok = Number(item.stok || 0);
    totalQty += qty;
    totalStok += stok;

    const hasSerial = Boolean(item.unitSerial || (item.unitSerials && item.unitSerials.length > 0));
    if (hasSerial) {
      unitQrCount += item.unitSerials?.length || 1;
    } else if (qty > stok) {
      overStockCount++;
    }
  }

  return {
    totalSku: validItems.value.length,
    totalQty,
    totalStok,
    unitQrCount,
    overStockCount,
  };
});

// --- Helper Pewarnaan Baris (menggunakan getRowTextColor) ---
const isItemOverStock = (item: Item) => {
  if (!item.kode) return false;
  const hasSerial = Boolean(item.unitSerial || (item.unitSerials && item.unitSerials.length > 0));
  return !hasSerial && Number(item.jumlah || 0) > Number(item.stok || 0);
};

const getRowTextColor = (item: Item) => {
  if (!item.kode) return "";
  if (isItemOverStock(item)) return "text-amber-darken-4 font-weight-bold";
  return "";
};

const focusScanner = () => {
  nextTick(() => {
    scannerInputRef.value?.focus();
  });
};

const moveCursorToEnd = (event: Event) => {
  const target = event.target as HTMLInputElement | null;
  if (!target) return;
  requestAnimationFrame(() => {
    const len = target.value.length;
    target.setSelectionRange(len, len);
  });
};

const onJumlahInput = (item: Item, val: string | number) => {
  const digitsOnly = String(val ?? "").replace(/\D/g, "");
  item.jumlah = digitsOnly === "" ? 0 : Number(digitsOnly);
};

// --- Methods ---
const addNewRow = () => {
  const lastItem = items.value[items.value.length - 1];
  if (!lastItem || lastItem.kode) {
    items.value.push({
      id: Date.now() + Math.random(),
      kode: "",
      nama: "",
      ukuran: "",
      stok: 0,
      jumlah: 0,
      harga: 0,
      hargaDtf: 0,
      jenis: "",
      ket: "",
      diskon: 0,
      hargabaru: 0,
      kodebaru: "",
      barcode: "",
    });
  }
};

const removeRow = (id: number) => {
  items.value = items.value.filter((item) => item.id !== id);
  if (items.value.length === 0) addNewRow();
};

const showConfirmation = (
  title: string,
  text: string,
  onConfirm: () => void,
  isWarning = false
) => {
  dialogConfirm.title = title;
  dialogConfirm.text = text;
  dialogConfirm.isWarning = isWarning;
  dialogConfirm.onConfirm = onConfirm;
  dialogConfirm.show = true;
};

const resetForm = () => {
  Object.assign(header, {
    nomor: "",
    tanggal: format(new Date(), "yyyy-MM-dd"),
    gudangDc: { kode: "KDC", nama: "PUSAT" },
    keterangan: "",
  });
  items.value = [];
  lastScannedInfo.value = null;
  addNewRow();
  markAsSaved();
  toast.info("Form telah dibersihkan.");
  focusScanner();
};

const closeForm = () => router.push({ name: "ReturDc" });
const handleCancel = () => {
  showConfirmation("Konfirmasi Batal", "Batalkan semua perubahan dan kosongkan form?", resetForm);
};
const handleClose = () => showConfirmation("Konfirmasi Tutup", "Tutup form?", closeForm);

const onGudangSelected = (gudang: { kode: string; nama: string }) => {
  header.gudangDc = gudang;
  dialog.gudangSearch = false;
};

// --- SUARA SCAN ---
const BASE_URL = import.meta.env.BASE_URL;
const sfxSuccess = new Audio(`${BASE_URL}audio/beep_success.mp3`);
const sfxError = new Audio(`${BASE_URL}audio/beep_error.mp3`);

const playSound = (type: "success" | "error") => {
  const sfx = type === "success" ? sfxSuccess : sfxError;
  sfx.currentTime = 0;
  void sfx.play().catch(() => {});
};

const getErrorMessage = (error: unknown, fallback: string): string => {
  if (axios.isAxiosError<{ message?: string }>(error)) {
    return error.response?.data?.message || error.message || fallback;
  }
  if (error instanceof Error) return error.message || fallback;
  return fallback;
};

const buildItem = (
  p: Pick<Item, "kode" | "nama" | "ukuran" | "barcode"> & Partial<Item>
): Item => ({
  id: Date.now() + Math.random(),
  stok: 0,
  jumlah: 1,
  harga: 0,
  hargaDtf: 0,
  jenis: "",
  ket: "",
  diskon: 0,
  hargabaru: 0,
  kodebaru: "",
  ...p,
});

const moveToTop = (item: Item) => {
  const idx = items.value.findIndex((i) => i.id === item.id);
  if (idx === 0) return;
  if (idx > 0) items.value.splice(idx, 1);
  items.value.unshift(item);
};

const fetchUnitBySerial = async (serial: string): Promise<UnitForRetur | null> => {
  try {
    const res = await api.get<UnitForRetur>(
      `/retur-dc-form/lookup/unit-for-retur/${encodeURIComponent(serial)}`,
      { params: { gudang: authStore.user?.cabang } }
    );
    return res.data;
  } catch (error: unknown) {
    if (axios.isAxiosError(error) && error.response?.status === 404) return null;
    throw error;
  }
};

const handleBarcodeScan = async () => {
  const barcode = scannedBarcode.value?.trim();
  if (!barcode) return;

  try {
    // 1) QR per-pcs (unit_serial)
    const unit = await fetchUnitBySerial(barcode);
    if (unit) {
      if (items.value.some((i) => i.unitSerial === unit.unitSerial)) {
        const msg = `Unit QR ${unit.unitSerial} sudah ada di daftar.`;
        lastScannedInfo.value = { text: msg, type: "warning" };
        toast.info(msg);
        playSound("error");
        return;
      }
      moveToTop(
        buildItem({
          kode: unit.kode,
          nama: unit.nama,
          ukuran: unit.ukuran,
          barcode: unit.barcode,
          unitSerial: unit.unitSerial,
        })
      );
      addNewRow();
      lastScannedInfo.value = {
        text: `QR Unit: ${unit.nama} (${unit.ukuran}) ditambahkan`,
        type: "success",
      };
      playSound("success");
      return;
    }

    // 2) Barcode SKU yang sudah ada di grid: tambah qty, pindah ke atas
    const existing = items.value.find((i) => i.kode && i.barcode === barcode);
    if (existing) {
      existing.jumlah = (existing.jumlah || 0) + 1;
      moveToTop(existing);
      const msg = `${existing.nama} (${existing.ukuran}) → Qty: ${existing.jumlah}`;
      lastScannedInfo.value = { text: msg, type: "success" };
      toast.info(`Jumlah untuk ${existing.nama} ditambah.`);
      playSound("success");
      return;
    }

    // 3) Barcode SKU baru
    const { data: product } = await api.get<ProductByBarcode>(
      `/retur-dc-form/lookup/by-barcode/${encodeURIComponent(barcode)}`,
      { params: { gudang: authStore.user?.cabang } }
    );
    moveToTop(
      buildItem({
        kode: product.kode,
        nama: product.nama,
        ukuran: product.ukuran,
        barcode: product.barcode,
        stok: Number(product.stok || 0),
      })
    );
    addNewRow();
    lastScannedInfo.value = {
      text: `${product.nama} (${product.ukuran}) ditambahkan`,
      type: "success",
    };
    playSound("success");
  } catch (error: unknown) {
    const errMsg = getErrorMessage(error, `Barcode ${barcode} tidak valid atau terjadi kesalahan.`);
    lastScannedInfo.value = { text: errMsg, type: "error" };
    toast.error(errMsg);
    playSound("error");
  } finally {
    scannedBarcode.value = "";
    focusScanner();
  }
};

const openProductSearch = (index: number) => {
  activeRowIndex.value = index;
  isProductPanelVisible.value = true;
};

const onPanelProductsAdded = (selections: ProductPanelSelection[]) => {
  const productsToAdd = selections.filter(
    (p) => !items.value.some((item) => item.kode === p.kode && item.ukuran === p.ukuran)
  );

  if (productsToAdd.length === 0 && selections.length > 0) {
    return toast.info("Semua produk sudah ada di daftar.");
  }

  const newItems: Item[] = productsToAdd.map((p) => ({
    id: Date.now() + Math.random(),
    kode: p.kode,
    nama: p.nama,
    ukuran: p.ukuran || "-",
    stok: p.stok || 0,
    jumlah: p.jumlah || 1,
    harga: p.harga || 0,
    hargaDtf: p.harga || 0,
    jenis: "",
    ket: "",
    diskon: 0,
    hargabaru: 0,
    kodebaru: "",
    barcode: p.barcode || p.kode,
  }));

  const emptyIdx = items.value.findIndex((item) => !item.kode);
  if (emptyIdx !== -1 && newItems.length > 0) {
    items.value.splice(emptyIdx, 1, newItems[0]);
    items.value.splice(emptyIdx + 1, 0, ...newItems.slice(1));
  } else {
    items.value.push(...newItems);
  }

  addNewRow();
};

const onRJSelected = async (retur: ReturJualLookup) => {
  dialogRJ.value = false;
  isLoading.value = true;
  try {
    const response = await api.get<ItemFromRJ[]>(`/retur-dc-form/load-from-rj/${retur.Nomor}`);

    header.keterangan = `RETUR DARI ONLINE: ${retur.Nomor}`;

    items.value = response.data.map(
      (item: ItemFromRJ): Item => ({
        ...item,
        id: Date.now() + Math.random(),
        harga: 0,
        hargaDtf: 0,
        jenis: "",
        ket: "",
        diskon: 0,
        hargabaru: 0,
        kodebaru: "",
      })
    );

    addNewRow();
    toast.success(`Berhasil memuat ${response.data.length} item dari Retur ${retur.Nomor}`);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Terjadi kesalahan sistem";
    toast.error(`Gagal memuat barang: ${errorMessage}`);
  } finally {
    isLoading.value = false;
    focusScanner();
  }
};

const save = () => {
  if (!canSave.value) {
    toast.error("Anda tidak memiliki izin untuk menyimpan data ini.");
    return;
  }
  if (!header.keterangan || header.keterangan.trim() === "") {
    return toast.error("Keterangan wajib diisi.");
  }
  if (!isEditMode.value && new Date(header.tanggal) < new Date(format(new Date(), "yyyy-MM-dd"))) {
    return toast.error("Tanggal tidak boleh mundur dari hari ini.");
  }
  const currentValidItems = items.value.filter((i) => i.kode);
  if (currentValidItems.length === 0) {
    return toast.error("Detail barang harus diisi.");
  }
  if (currentValidItems.some((i) => (i.jumlah || 0) <= 0)) {
    return toast.error("Jumlah retur harus diisi dan lebih dari 0.");
  }

  const melebihiStok = currentValidItems.filter(
    (i) =>
      !i.unitSerial && (!i.unitSerials || i.unitSerials.length === 0) && (i.jumlah || 0) > i.stok
  );
  const hasWarning = melebihiStok.length > 0;
  const teksKonfirmasi = hasWarning
    ? `${melebihiStok.length} item memiliki jumlah retur melebihi stok yang tercatat. Tetap simpan dokumen retur ini?`
    : `Simpan dokumen retur dengan ${
        summary.value.totalSku
      } SKU (${summary.value.totalQty.toLocaleString("id-ID")} pcs)?`;

  showConfirmation("Konfirmasi Simpan Retur DC", teksKonfirmasi, executeSave, hasWarning);
};

const executeSave = async () => {
  if (isSaving.value) return;

  if (!canSave.value) {
    toast.error("Anda tidak memiliki izin untuk menyimpan data ini.");
    isSaving.value = false;
    return;
  }

  isSaving.value = true;
  const payload = {
    header,
    items: items.value.filter((i) => i.kode && (i.jumlah || 0) > 0),
    isNew: !isEditMode.value,
  };
  try {
    const response = await api.post("/retur-dc-form/save", payload);
    toast.success(response.data.message);

    markAsSaved();

    const nomorDokumen = response.data.nomor;
    if (nomorDokumen) {
      const url = router.resolve({ name: "ReturDcPrint", params: { nomor: nomorDokumen } }).href;
      window.open(url, "_blank");
    }

    router.push({ name: "ReturDc" });
  } catch (error: unknown) {
    if (error instanceof Error) {
      const axiosError = error as AxiosError<{ message: string }>;
      toast.error(axiosError.response?.data?.message || error.message || "Gagal menyimpan data.");
    } else {
      toast.error("Gagal menyimpan data.");
    }
  } finally {
    isSaving.value = false;
  }
};

const loadDataForEdit = async (nomor: string) => {
  isLoading.value = true;
  try {
    const response = await api.get(`/retur-dc-form/${nomor}`);
    Object.assign(header, response.data.header);
    header.tanggal = format(new Date(response.data.header.tanggal), "yyyy-MM-dd");

    items.value = response.data.items.map((item: BackendReturItem) => ({
      ...item,
      id: Math.random(),
      stok: Number(item.stok || 0),
      jumlah: Number(item.jumlah || 0),
      harga: Number(item.harga || 0),
      hargaDtf: 0,
      jenis: "",
      ket: "",
      diskon: 0,
      hargabaru: 0,
      kodebaru: "",
    }));

    await nextTick();
    markAsSaved();
  } catch (error: unknown) {
    if (error instanceof Error) {
      const axiosError = error as AxiosError<{ message?: string }>;
      const message = axiosError.response?.data?.message || error.message || "Gagal memuat data.";
      toast.error(message);
    } else {
      toast.error("Gagal memuat data.");
    }
    router.back();
  }
};

const handleProductKeydown = (e: KeyboardEvent, index: number) => {
  if (e.key === "F1" || e.key === "F2") {
    e.preventDefault();
    openProductSearch(index);
  }
};

// --- WATCHERS (UNSAVED CHANGES) ---
watch(
  [header, items],
  () => {
    if (isLoading.value || isSaving.value) return;
    const hasHeader = header.keterangan.trim() !== "";
    const hasItems = items.value.some((i) => i.kode !== "");
    uiStore.setUnsavedChanges(hasHeader || hasItems);
  },
  { deep: true }
);

onMounted(async () => {
  markAsSaved();

  if (!canView.value) {
    isLoading.value = false;
    toast.error("Anda tidak memiliki izin untuk mengakses halaman ini.");
    return;
  }

  isLoading.value = true;
  const nomor = route.params.nomor as string;

  if (isEditMode.value && nomor) {
    await loadDataForEdit(nomor);
  }

  addNewRow();
  isLoading.value = false;
  focusScanner();
});
</script>

<template>
  <PageLayout :title="pageTitle" desktop-mode icon="mdi-truck-minus-outline">
    <template #header-actions>
      <v-btn
        color="red-darken-3"
        variant="tonal"
        size="small"
        prepend-icon="mdi-cart-plus"
        class="text-none font-weight-bold"
        @click="isProductPanelVisible = true"
      >
        Cari Produk
      </v-btn>
      <v-btn
        size="small"
        prepend-icon="mdi-content-save"
        color="red-darken-3"
        variant="flat"
        class="text-none font-weight-bold px-4 kaosan-primary-btn"
        :loading="isSaving"
        :disabled="!canSave"
        @click="save"
      >
        Simpan
      </v-btn>
      <v-btn
        size="small"
        variant="tonal"
        color="grey-darken-2"
        prepend-icon="mdi-refresh"
        class="text-none font-weight-bold"
        @click="handleCancel"
      >
        Batal
      </v-btn>
      <v-btn
        size="small"
        variant="tonal"
        color="grey-darken-3"
        prepend-icon="mdi-close"
        class="text-none font-weight-bold"
        @click="handleClose"
      >
        Tutup
      </v-btn>
    </template>

    <div class="form-grid-container kaosan-form-theme">
      <!-- Left Column: Header Dokumen -->
      <div class="left-column">
        <div class="desktop-form-section header-section kaosan-header-card">
          <div class="d-flex align-center justify-space-between mb-2 pb-1 border-b-red">
            <div class="d-flex align-center ga-1">
              <v-icon size="15" color="red-darken-3">mdi-file-document-edit-outline</v-icon>
              <span class="section-heading">HEADER RETUR DC</span>
            </div>
            <v-chip
              :color="isEditMode ? 'amber-darken-4' : 'red-darken-3'"
              size="x-small"
              variant="flat"
              class="font-weight-bold"
            >
              {{ isEditMode ? "MODE UBAH" : "DOKUMEN BARU" }}
            </v-chip>
          </div>

          <v-text-field
            label="No. Retur"
            :model-value="header.nomor || '(Otomatis saat disimpan)'"
            readonly
            variant="filled"
            hide-details
            density="compact"
          />
          <v-text-field
            label="Tanggal"
            v-model="header.tanggal"
            type="date"
            variant="outlined"
            color="red-darken-3"
            hide-details
            density="compact"
          />
          <v-text-field
            label="Gudang DC Tujuan"
            v-model="header.gudangDc.kode"
            prepend-inner-icon="mdi-warehouse"
            append-inner-icon="mdi-magnify"
            readonly
            variant="outlined"
            color="red-darken-3"
            hide-details
            density="compact"
            class="cursor-pointer"
            @click="dialog.gudangSearch = true"
            @click:append-inner="dialog.gudangSearch = true"
          />
          <v-text-field
            label="Nama Gudang DC"
            v-model="header.gudangDc.nama"
            readonly
            variant="filled"
            hide-details
            density="compact"
          />
          <v-textarea
            label="Keterangan *"
            v-model="header.keterangan"
            placeholder="Wajib diisi (alasan retur / referensi)..."
            rows="3"
            variant="outlined"
            color="red-darken-3"
            hide-details
            density="compact"
          />

          <v-btn
            v-if="isKON"
            block
            color="orange-darken-3"
            variant="flat"
            size="small"
            class="mt-3 text-none font-weight-bold"
            prepend-icon="mdi-magnify-plus"
            :loading="isLoading"
            @click="dialogRJ = true"
          >
            Ambil dari Retur Online (KON)
          </v-btn>
        </div>
      </div>

      <!-- Right Column: Scanner & Detail Barang -->
      <div class="right-column">
        <div class="desktop-form-section d-flex flex-column fill-height kaosan-detail-card">
          <!-- KPI Summary Strip -->
          <div class="retur-kpi-bar mb-3">
            <div class="kpi-metrics">
              <div class="kpi-item">
                <span class="kpi-label">Total SKU</span>
                <span class="kpi-val text-grey-darken-4">{{ summary.totalSku }} item</span>
              </div>
              <div class="kpi-divider" />
              <div class="kpi-item">
                <span class="kpi-label">Total Qty Retur</span>
                <span class="kpi-val text-red-darken-3">
                  {{ summary.totalQty.toLocaleString("id-ID") }} pcs
                </span>
              </div>
              <template v-if="summary.unitQrCount > 0">
                <div class="kpi-divider" />
                <div class="kpi-item">
                  <span class="kpi-label">QR Unit Scan</span>
                  <span class="kpi-val text-purple-darken-2"> {{ summary.unitQrCount }} unit </span>
                </div>
              </template>
              <template v-if="summary.overStockCount > 0">
                <div class="kpi-divider" />
                <div class="kpi-item">
                  <span class="kpi-label">Melebihi Stok</span>
                  <span class="kpi-val text-amber-darken-4">
                    {{ summary.overStockCount }} SKU
                  </span>
                </div>
              </template>
            </div>

            <div class="d-flex align-center ga-1">
              <v-btn
                size="x-small"
                color="red-darken-3"
                variant="tonal"
                prepend-icon="mdi-plus"
                class="text-none font-weight-bold"
                style="height: 28px"
                @click="addNewRow"
              >
                Tambah Baris
              </v-btn>
              <v-btn
                size="x-small"
                color="red-darken-3"
                variant="flat"
                prepend-icon="mdi-magnify"
                class="text-none font-weight-bold"
                style="height: 28px"
                @click="isProductPanelVisible = true"
              >
                Pilih Produk (F1)
              </v-btn>
            </div>
          </div>

          <!-- Scanner Toolbar -->
          <div class="scanner-toolbar mb-3">
            <div class="scanner-input-group">
              <v-text-field
                ref="scannerInputRef"
                v-model="scannedBarcode"
                placeholder="Scan Barcode SKU atau QR Unit di sini..."
                variant="outlined"
                color="red-darken-3"
                density="compact"
                prepend-inner-icon="mdi-barcode-scan"
                hide-details
                clearable
                autofocus
                @keydown.enter.prevent="handleBarcodeScan"
              />
            </div>

            <div
              v-if="lastScannedInfo"
              class="last-scan-pill"
              :class="`scan-${lastScannedInfo.type}`"
            >
              <v-icon size="14">
                {{
                  lastScannedInfo.type === "success"
                    ? "mdi-check-circle"
                    : lastScannedInfo.type === "warning"
                    ? "mdi-alert"
                    : "mdi-close-circle"
                }}
              </v-icon>
              <span>{{ lastScannedInfo.text }}</span>
            </div>
          </div>

          <!-- Tabel Detail Barang -->
          <v-data-table
            :headers="tableHeaders"
            :items="items"
            :loading="isLoading"
            class="desktop-table fill-height-table kaosan-red-table"
            density="compact"
            fixed-header
            :items-per-page="-1"
            hide-default-footer
          >
            <template #item="{ item, index }">
              <tr :class="getRowTextColor(item)">
                <!-- Nomor Urut -->
                <td class="text-center text-medium-emphasis">
                  {{ index + 1 }}
                </td>

                <!-- Kode Barang -->
                <td>
                  <v-text-field
                    v-model="item.kode"
                    variant="underlined"
                    color="red-darken-3"
                    density="compact"
                    hide-details
                    placeholder="F1 / Cari..."
                    append-inner-icon="mdi-magnify"
                    @click:append-inner="openProductSearch(index)"
                    @keydown="handleProductKeydown($event, index)"
                  />
                </td>

                <!-- Nama Barang & Info QR Unit -->
                <td>
                  <div class="d-flex align-center ga-1">
                    <span>{{ item.nama }}</span>
                    <v-chip
                      v-if="item.unitSerial"
                      size="x-small"
                      color="purple-darken-2"
                      variant="tonal"
                      class="font-weight-bold flex-shrink-0"
                    >
                      QR: {{ item.unitSerial }}
                    </v-chip>
                    <v-chip
                      v-else-if="item.unitSerials && item.unitSerials.length > 0"
                      size="x-small"
                      color="purple-darken-2"
                      variant="tonal"
                      class="font-weight-bold flex-shrink-0"
                    >
                      {{ item.unitSerials.length }} QR
                    </v-chip>
                  </div>
                </td>

                <!-- Ukuran -->
                <td class="text-center">
                  <span v-if="item.ukuran" class="size-badge">{{ item.ukuran }}</span>
                </td>

                <!-- Stok -->
                <td class="text-end font-weight-medium">
                  {{ item.kode ? Number(item.stok || 0).toLocaleString("id-ID") : "" }}
                </td>

                <!-- Jumlah Retur -->
                <td class="text-end">
                  <v-text-field
                    v-if="item.kode"
                    :model-value="item.jumlah"
                    type="text"
                    inputmode="numeric"
                    variant="outlined"
                    :color="isItemOverStock(item) ? 'amber-darken-4' : 'red-darken-3'"
                    density="compact"
                    hide-details
                    class="qty-input-field"
                    @focus="moveCursorToEnd"
                    @click="moveCursorToEnd"
                    @update:model-value="(val) => onJumlahInput(item, val)"
                  />
                </td>

                <!-- Barcode -->
                <td style="font-family: monospace" class="text-grey-darken-2">
                  {{ item.barcode }}
                </td>

                <!-- Actions -->
                <td class="text-center">
                  <v-btn
                    v-if="item.kode"
                    icon="mdi-delete-outline"
                    size="x-small"
                    variant="text"
                    color="red-darken-3"
                    title="Hapus baris"
                    @click="removeRow(item.id)"
                  />
                </td>
              </tr>
            </template>

            <!-- Sticky Grand Total Footer -->
            <template #[`body.append`]>
              <tr v-if="validItems.length > 0" class="qty-footer-row">
                <td colspan="4" class="text-end font-weight-bold text-red-darken-4">
                  TOTAL ({{ summary.totalSku }} SKU):
                </td>
                <td class="text-end font-weight-black text-grey-darken-4">
                  {{ summary.totalStok.toLocaleString("id-ID") }}
                </td>
                <td class="text-end font-weight-black text-red-darken-3">
                  {{ summary.totalQty.toLocaleString("id-ID") }}
                </td>
                <td colspan="2"></td>
              </tr>
            </template>
          </v-data-table>
        </div>
      </div>
    </div>

    <GudangSearchModal
      v-if="dialog.gudangSearch"
      :user-cabang="authStore.user?.cabang || ''"
      source="retur-dc"
      @close="dialog.gudangSearch = false"
      @gudang-selected="onGudangSelected"
    />

    <ProductSidePanel
      v-model="isProductPanelVisible"
      theme="red"
      :gudang="authStore.user?.cabang || ''"
      @products-added="onPanelProductsAdded"
    />

    <ReturJualOnlineSearchModal
      v-if="dialogRJ"
      @close="dialogRJ = false"
      @selected="onRJSelected"
    />

    <!-- Dialog Konfirmasi Kaosan -->
    <v-dialog v-model="dialogConfirm.show" max-width="430px" persistent>
      <v-card class="rounded-lg overflow-hidden">
        <div
          class="kaosan-dialog-header"
          :class="{ 'dialog-header-warning': dialogConfirm.isWarning }"
        >
          <div class="d-flex align-center ga-2">
            <v-icon size="18" color="white">
              {{ dialogConfirm.isWarning ? "mdi-alert-outline" : "mdi-help-circle-outline" }}
            </v-icon>
            <span class="text-subtitle-2 font-weight-bold">{{ dialogConfirm.title }}</span>
          </div>
          <v-btn
            icon="mdi-close"
            variant="text"
            size="small"
            color="white"
            @click="dialogConfirm.show = false"
          />
        </div>

        <v-card-text class="pa-4 text-body-2 text-grey-darken-3">
          {{ dialogConfirm.text }}
        </v-card-text>

        <v-card-actions class="pa-3 bg-grey-lighten-5 border-t">
          <v-spacer />
          <v-btn
            variant="text"
            class="text-none font-weight-bold"
            @click="dialogConfirm.show = false"
          >
            Tidak
          </v-btn>
          <v-btn
            :color="dialogConfirm.isWarning ? 'amber-darken-4' : 'red-darken-3'"
            variant="flat"
            class="text-none font-weight-bold px-4"
            @click="
              dialogConfirm.onConfirm();
              dialogConfirm.show = false;
            "
          >
            Ya, Lanjutkan
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </PageLayout>
</template>

<style scoped>
/* =========================================================
   KAOSAN RETAIL RED THEME OVERRIDES
   ========================================================= */
.kaosan-primary-btn {
  box-shadow: 0 2px 6px rgba(183, 28, 28, 0.28) !important;
}

.kaosan-dialog-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  background: linear-gradient(90deg, #b71c1c 0%, #c62828 100%);
  color: #ffffff;
}

.kaosan-dialog-header.dialog-header-warning {
  background: linear-gradient(90deg, #e65100 0%, #ef6c00 100%);
}

/* Override warna biru global pada left-column & right-column */
.kaosan-form-theme .left-column .kaosan-header-card {
  background-color: #fffafa !important;
  border: 1px solid #ffcdd2 !important;
  border-top: 3px solid #c62828 !important;
  border-radius: 8px !important;
}

.kaosan-form-theme .right-column .kaosan-detail-card {
  background-color: #ffffff !important;
  border: 1px solid #e0e0e0 !important;
  border-top: 3px solid #c62828 !important;
  border-radius: 8px !important;
}

.section-heading {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.4px;
  color: #b71c1c;
}

.border-b-red {
  border-bottom: 1px solid #ffcdd2;
}

/* KPI Strip */
.retur-kpi-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px;
  background: #fff5f5;
  border: 1px solid #ffcdd2;
  border-radius: 6px;
  flex-shrink: 0;
  flex-wrap: wrap;
}

.kpi-metrics {
  display: flex;
  align-items: center;
  gap: 12px;
}

.kpi-item {
  display: flex;
  flex-direction: column;
}

.kpi-label {
  font-size: 9.5px;
  font-weight: 600;
  color: #757575;
  text-transform: uppercase;
}

.kpi-val {
  font-size: 13px;
  font-weight: 800;
}

.kpi-divider {
  width: 1px;
  height: 24px;
  background: #ef9a9a;
}

/* Scanner Toolbar (Anti-Menyempit) */
.scanner-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
  flex-wrap: wrap;
}

.scanner-input-group {
  flex: 1 1 380px;
  min-width: 350px;
  max-width: 440px;
}

.scanner-input-group :deep(.v-input__control),
.scanner-input-group :deep(.v-field) {
  width: 100% !important;
}

.last-scan-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 700;
  max-width: 360px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.scan-success {
  background: #e8f5e9;
  color: #2e7d32;
  border: 1px solid #a5d6a7;
}

.scan-warning {
  background: #fff8e1;
  color: #e65100;
  border: 1px solid #ffe082;
}

.scan-error {
  background: #ffebee;
  color: #c62828;
  border: 1px solid #ef9a9a;
}

/* Tabel Kaosan Crimson */
.kaosan-red-table :deep(thead tr th) {
  background: linear-gradient(180deg, #c62828 0%, #b71c1c 100%) !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 36px !important;
  border-bottom: 2px solid #8e0000 !important;
  white-space: nowrap;
}

.kaosan-red-table :deep(tbody tr:hover td) {
  background-color: #fff8f8 !important;
}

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

.qty-input-field {
  max-width: 90px;
  margin-left: auto;
}

.qty-input-field :deep(.v-field) {
  height: 24px !important;
  min-height: 24px !important;
}

.qty-input-field :deep(input) {
  text-align: right;
  font-weight: 800;
  font-size: 11px !important;
  padding: 0 6px !important;
  height: 24px !important;
  min-height: 24px !important;
}

/* Sticky Grand Total Footer */
.qty-footer-row td {
  position: sticky !important;
  bottom: 0 !important;
  z-index: 5;
  background-color: #ffebee !important;
  border-top: 2px solid #b71c1c !important;
  font-size: 11px !important;
  height: 34px !important;
  padding: 0 8px !important;
  white-space: nowrap;
}
</style>
