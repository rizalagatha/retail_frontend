<script setup lang="ts">
import { ref, reactive, onMounted, computed, nextTick, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import { useUiStore } from "@/stores/uiStore";
import { useUnsavedChanges } from "@/composables/useUnsavedChanges";
import api from "@/services/api";
import { format, parseISO } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import GudangSearchModal from "@/components/lookup/GudangSearchModal.vue";
import ProductSidePanel from "@/components/panel/ProductSidePanel.vue";
import type { ProductPanelSelection } from "@/components/panel/ProductSidePanel.vue";
import BahanPenolongSearchModal from "@/components/lookup/BahanPenolongSearchModal.vue";
import type { AxiosError } from "axios";
import { formatRupiah } from "@/utils/formatRupiah";

// --- Tipe Data ---
interface Header {
  nomor: string;
  tanggal: string;
  keterangan: string;
}

interface Item {
  id: number;
  kode: string;
  nama: string;
  ukuran: string;
  stok: number; // Stok sistem (awal)
  jumlah: number; // Stok fisik (input)
  selisih: number;
  hpp: number;
  total: number;
  keterangan: string;
  barcode: string;
}

interface ProductLookup {
  kode: string;
  nama: string;
  ukuran: string;
  stok: number;
  hpp: number;
  barcode: string;
}

interface ProductItem {
  kode: string;
  nama: string;
  ukuran: string;
  stok: number;
  jumlah: number;
  selisih: number;
  hpp: number;
  total: number;
  keterangan: string;
  barcode: string;
}

const router = useRouter();
const route = useRoute();
const toast = useToast();
const authStore = useAuthStore();
const uiStore = useUiStore();
const { markAsSaved } = useUnsavedChanges();
const MENU_ID = "25";

const isEditMode = computed(() => !!route.params.nomor);
const pageTitle = computed(() => (isEditMode.value ? "Ubah Koreksi Stok" : "Buat Koreksi Stok"));

// --- State ---
const header = reactive<Header>({
  nomor: "",
  tanggal: format(new Date(), "yyyy-MM-dd"),
  keterangan: "",
});
const items = ref<Item[]>([]);
const isLoading = ref(true);
const isSaving = ref(false);
const dialog = reactive({ bahanPenolongSearch: false });
const isProductPanelVisible = ref(false);
const activeRowIndex = ref(0);
const isGudangSearchVisible = ref(false);

const scannedBarcode = ref("");
const scannerInputRef = ref<{ focus: () => void } | null>(null);
const lastScanFeedback = ref<{ text: string; type: "success" | "warning" | "error" } | null>(null);

// --- State Dialog Konfirmasi ---
const dialogConfirm = reactive({
  show: false,
  title: "",
  text: "",
  isWarning: false,
  onConfirm: () => {},
});

const validItems = computed(() => items.value.filter((i) => i.kode && i.kode.trim() !== ""));

const totals = computed(() => {
  return validItems.value.reduce(
    (acc, item) => {
      const stok = Number(item.stok) || 0;
      const jumlah = Number(item.jumlah) || 0;
      const selisih = Number(item.selisih) || 0;
      const nominal = Number(item.total) || 0;

      return {
        sku: acc.sku + 1,
        stok: acc.stok + stok,
        jumlah: acc.jumlah + jumlah,
        selisih: acc.selisih + selisih,
        nominal: acc.nominal + nominal,
      };
    },
    { sku: 0, stok: 0, jumlah: 0, selisih: 0, nominal: 0 }
  );
});

const tableHeaders = [
  { title: "#", key: "no", align: "center", width: "42px", sortable: false },
  { title: "KODE BARANG", key: "kode", width: "165px" },
  { title: "NAMA BARANG", key: "nama", width: "260px" },
  { title: "SIZE", key: "ukuran", align: "center", width: "68px" },
  { title: "STOK AWAL", key: "stok", align: "end", width: "86px" },
  { title: "JML FISIK", key: "jumlah", align: "end", width: "96px" },
  { title: "SELISIH", key: "selisih", align: "end", width: "80px" },
  { title: "HPP", key: "hpp", align: "end", width: "96px" },
  { title: "NOMINAL", key: "total", align: "end", width: "112px" },
  { title: "KETERANGAN", key: "keterangan", width: "150px" },
  { title: "BARCODE", key: "barcode", width: "115px" },
  { title: "AKSI", key: "actions", align: "center", sortable: false, width: "48px" },
] as const;

// --- Helpers UI & Pewarnaan Baris (getRowTextColor) ---
const getRowTextColor = (item: Item) => {
  if (!item.kode) return "";
  if ((item.selisih || 0) < 0) return "row-selisih-kurang";
  if ((item.selisih || 0) > 0) return "row-selisih-lebih";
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

const onJumlahFisikInput = (item: Item, val: string | number) => {
  const digitsOnly = String(val ?? "").replace(/\D/g, "");
  item.jumlah = digitsOnly === "" ? 0 : Number(digitsOnly);
  calculateRow(item);
};

// --- Methods ---
const addNewRow = () => {
  const lastItem = items.value[items.value.length - 1];
  if (!lastItem || lastItem.kode) {
    items.value.push({
      id: -(Date.now() + Math.floor(Math.random() * 10000)),
      kode: "",
      nama: "",
      ukuran: "",
      stok: 0,
      jumlah: 0,
      selisih: 0,
      hpp: 0,
      total: 0,
      keterangan: "",
      barcode: "",
    });
  }
};

const removeRow = (id: number) => {
  items.value = items.value.filter((item) => item.id !== id);
  if (items.value.length === 0) addNewRow();
};

const calculateRow = (item: Item) => {
  item.selisih = (Number(item.jumlah) || 0) - (Number(item.stok) || 0);
  item.total = item.selisih * (Number(item.hpp) || 0);
};

const openProductSearch = (index: number) => {
  activeRowIndex.value = index;
  isProductPanelVisible.value = true;
};

const onPanelProductsAdded = async (selections: ProductPanelSelection[]) => {
  const productsToAdd = selections.filter(
    (p) => !items.value.some((item) => item.kode === p.kode && item.ukuran === p.ukuran)
  );

  if (productsToAdd.length === 0) {
    return toast.info("Semua produk yang dipilih sudah ada di daftar.");
  }

  try {
    const detailPromises = productsToAdd.map((p) =>
      api.get<ProductLookup>("/koreksi-stok-form/lookup/product-details", {
        params: {
          kode: p.kode,
          ukuran: p.ukuran,
          gudang: authStore.user?.cabang,
          tanggal: header.tanggal,
        },
      })
    );

    const responses = await Promise.all(detailPromises);

    const newItems: Item[] = responses.map((res, idx) => {
      const newItem: Item = {
        ...res.data,
        id: -(Date.now() + idx + 1),
        jumlah: 0,
        selisih: 0,
        total: 0,
        keterangan: "",
      };
      calculateRow(newItem);
      return newItem;
    });

    const emptyIdx = items.value.findIndex((item) => !item.kode);
    if (emptyIdx !== -1) {
      items.value.splice(emptyIdx, 1, ...newItems);
    } else {
      items.value.push(...newItems);
    }
    addNewRow();
  } catch (error: unknown) {
    const axiosError = error as AxiosError<{ message?: string }>;
    toast.error(axiosError.response?.data?.message || "Gagal memuat detail produk.");
  }
};

const openBahanPenolongSearch = (index: number) => {
  activeRowIndex.value = index;
  dialog.bahanPenolongSearch = true;
};

const onBahanPenolongSelected = async (bahan: {
  kode: string;
  nama: string;
  satuan: string;
  jenis: string;
  stok: number;
}) => {
  dialog.bahanPenolongSearch = false;

  const isExist = items.value.some((item) => item.kode === bahan.kode);
  if (isExist) return toast.info("Bahan penolong sudah ada di daftar.");

  const newItem: Item = {
    id: -(Date.now() + Math.floor(Math.random() * 10000)),
    kode: bahan.kode,
    nama: `[${bahan.jenis}] ${bahan.nama}`,
    ukuran: bahan.satuan,
    stok: Number(bahan.stok) || 0,
    jumlah: 0,
    selisih: 0,
    hpp: 0,
    total: 0,
    keterangan: "",
    barcode: "",
  };

  calculateRow(newItem);

  const emptyRowIndex = items.value.findIndex((item) => !item.kode);
  if (emptyRowIndex !== -1) {
    items.value.splice(emptyRowIndex, 1, newItem);
  } else {
    items.value.push(newItem);
  }
  addNewRow();
};

const onGudangSelected = () => {
  isGudangSearchVisible.value = false;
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
  Object.assign(header, { nomor: "", tanggal: format(new Date(), "yyyy-MM-dd"), keterangan: "" });
  items.value = [];
  lastScanFeedback.value = null;
  addNewRow();
  markAsSaved();
  toast.info("Form telah dibersihkan.");
  focusScanner();
};

const closeForm = () => router.push({ name: "KoreksiStok" });
const handleCancel = () =>
  showConfirmation("Konfirmasi Batal", "Batalkan semua perubahan dan kosongkan form?", resetForm);
const handleClose = () =>
  showConfirmation(
    "Konfirmasi Tutup",
    "Tutup form? Perubahan yang belum disimpan akan hilang.",
    closeForm,
    true
  );

const save = () => {
  if (!isEditMode.value && new Date(header.tanggal) < new Date(format(new Date(), "yyyy-MM-dd"))) {
    return toast.error("Tanggal tidak boleh mundur dari hari ini.");
  }
  if (!header.keterangan.trim()) {
    return toast.error("Keterangan harus diisi.");
  }
  const currentValidItems = items.value.filter((i) => i.kode);
  if (currentValidItems.length === 0) {
    return toast.error("Detail barang harus diisi minimal 1 baris.");
  }

  const hasSelisih = totals.value.selisih !== 0;
  const confirmText = hasSelisih
    ? `Terdapat selisih stok bersih ${
        totals.value.selisih > 0 ? "+" : ""
      }${totals.value.selisih.toLocaleString("id-ID")} pcs (${formatRupiah(
        totals.value.nominal
      )}) dari ${currentValidItems.length} item. Simpan koreksi stok ini?`
    : `Simpan dokumen Koreksi Stok dengan ${currentValidItems.length} item?`;

  showConfirmation("Konfirmasi Simpan Koreksi Stok", confirmText, executeSave, hasSelisih);
};

const executeSave = async () => {
  isSaving.value = true;
  const payload = {
    header: {
      nomor: header.nomor,
      tanggal: header.tanggal,
      keterangan: header.keterangan,
    },
    items: items.value.filter((i) => i.kode),
    isNew: !isEditMode.value,
  };
  try {
    const response = await api.post("/koreksi-stok-form/save", payload);
    toast.success(response.data.message);
    markAsSaved();
    const nomorDokumen = response.data.nomor;
    if (nomorDokumen) {
      const url = router.resolve({
        name: "KoreksiStokPrint",
        params: { nomor: nomorDokumen },
      }).href;
      window.open(url, "_blank");
    }
    router.push({ name: "KoreksiStok" });
  } catch (error: unknown) {
    const axiosError = error as AxiosError<{ message?: string }>;
    toast.error(axiosError.response?.data?.message || "Gagal menyimpan data.");
  } finally {
    isSaving.value = false;
  }
};

const loadDataForEdit = async (nomor: string) => {
  try {
    const response = await api.get<{ header: Header; items: ProductItem[] }>(
      `/koreksi-stok-form/${nomor}`
    );
    header.nomor = response.data.header.nomor || "";
    header.tanggal = format(parseISO(response.data.header.tanggal), "yyyy-MM-dd");
    header.keterangan = response.data.header.keterangan || "";

    items.value = response.data.items.map((item, idx) => {
      const newItem: Item = {
        ...item,
        id: -(Date.now() + idx + 1),
        stok: Number(item.stok) || 0,
        jumlah: Number(item.jumlah) || 0,
        hpp: Number(item.hpp) || 0,
        selisih: 0,
        total: 0,
      };
      calculateRow(newItem);
      return newItem;
    });
    await nextTick();
    markAsSaved();
  } catch (error: unknown) {
    const axiosError = error as AxiosError<{ message?: string }>;
    toast.error(axiosError.response?.data?.message || "Gagal memuat data.");
    router.back();
  }
};

const handleBarcodeScan = async () => {
  const barcode = scannedBarcode.value?.trim();
  if (!barcode) return;

  const existingItem = items.value.find((item) => item.barcode === barcode && item.kode);
  if (existingItem) {
    const msg = `${existingItem.nama} (${existingItem.ukuran}) sudah ada di daftar.`;
    lastScanFeedback.value = { text: msg, type: "warning" };
    toast.warning(msg);
    scannedBarcode.value = "";
    focusScanner();
    return;
  }

  try {
    const response = await api.get(
      `/koreksi-stok-form/lookup/by-barcode/${encodeURIComponent(barcode)}`,
      {
        params: {
          gudang: authStore.user?.cabang,
          tanggal: header.tanggal,
        },
      }
    );
    const product = response.data;

    const emptyRowIndex = items.value.findIndex((item) => !item.kode);
    if (emptyRowIndex !== -1) {
      const newItem: Item = {
        ...product,
        id: -(Date.now() + Math.floor(Math.random() * 10000)),
        stok: Number(product.stok) || 0,
        jumlah: Number(product.stok) || 0,
        hpp: Number(product.hpp) || 0,
        selisih: 0,
        total: 0,
        keterangan: "",
      };
      calculateRow(newItem);
      items.value.splice(emptyRowIndex, 1, newItem);
      addNewRow();
      lastScanFeedback.value = {
        text: `${product.nama} (${product.ukuran}) ditambahkan`,
        type: "success",
      };
    } else {
      toast.error("Tidak ada baris kosong untuk menambahkan item.");
    }
  } catch (error: unknown) {
    const axiosError = error as AxiosError<{ message?: string }>;
    const msg = axiosError.response?.data?.message || `Barcode ${barcode} tidak valid.`;
    lastScanFeedback.value = { text: msg, type: "error" };
    toast.error(msg);
  } finally {
    scannedBarcode.value = "";
    focusScanner();
  }
};

const handleKodeKeydown = (e: KeyboardEvent, index: number) => {
  switch (e.key) {
    case "F1":
    case "F2":
      e.preventDefault();
      openProductSearch(index);
      break;

    case "F3":
      e.preventDefault();
      openBahanPenolongSearch(index);
      break;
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

  if (!authStore.can(MENU_ID, isEditMode.value ? "edit" : "insert")) {
    toast.error(
      `Anda tidak memiliki izin untuk ${isEditMode.value ? "mengubah" : "membuat"} data ini.`
    );
    return router.back();
  }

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
  <PageLayout :title="pageTitle" desktop-mode icon="mdi-file-check-outline">
    <template #header-actions>
      <v-btn
        size="small"
        prepend-icon="mdi-cart-plus"
        class="btn-header-action"
        @click="isProductPanelVisible = true"
      >
        Cari Produk
      </v-btn>
      <v-btn
        size="small"
        prepend-icon="mdi-tag-outline"
        class="btn-header-action"
        @click="dialog.bahanPenolongSearch = true"
      >
        Cari Aksesoris
      </v-btn>
      <v-btn
        size="small"
        prepend-icon="mdi-content-save"
        class="btn-primary-red"
        :loading="isSaving"
        @click="save"
      >
        Simpan
      </v-btn>
      <v-btn
        size="small"
        prepend-icon="mdi-refresh"
        class="btn-header-action"
        @click="handleCancel"
      >
        Batal
      </v-btn>
      <v-btn size="small" prepend-icon="mdi-close" class="btn-header-action" @click="handleClose">
        Tutup
      </v-btn>
    </template>

    <div class="form-grid-container">
      <!-- Kolom Kiri: Dokumen & Keterangan -->
      <div class="left-column">
        <div class="desktop-form-section header-section panel-card">
          <div class="panel-heading">
            <span>Dokumen Koreksi</span>
            <v-chip
              size="x-small"
              :color="isEditMode ? 'orange-darken-4' : 'grey-darken-1'"
              variant="tonal"
              class="font-weight-bold"
            >
              {{ isEditMode ? "Mode Ubah" : "Baru" }}
            </v-chip>
          </div>

          <!-- Informasi Baca-Saja (blok kv, bukan input disabled) -->
          <div class="kv-grid mb-3">
            <div class="kv-box">
              <span class="kv-label">No. Koreksi</span>
              <span class="kv-value doc-number">
                {{ header.nomor || "Otomatis saat simpan" }}
              </span>
            </div>
            <div class="kv-box">
              <span class="kv-label">Gudang / Cabang</span>
              <div class="d-flex align-center justify-space-between">
                <span class="kv-value">
                  {{ authStore.user?.cabang }} — {{ authStore.user?.cabangNama }}
                </span>
                <v-btn
                  icon="mdi-magnify"
                  size="x-small"
                  variant="text"
                  density="compact"
                  title="Lihat daftar gudang DC"
                  @click="isGudangSearchVisible = true"
                />
              </div>
            </div>
          </div>

          <!-- Field Editable -->
          <div class="d-flex flex-column ga-2">
            <v-text-field
              v-model="header.tanggal"
              label="Tanggal Koreksi"
              type="date"
              variant="outlined"
              density="compact"
              hide-details
              class="form-field"
            />
            <v-textarea
              v-model="header.keterangan"
              label="Keterangan *"
              placeholder="Tuliskan alasan penyesuaian stok..."
              variant="outlined"
              rows="3"
              density="compact"
              hide-details
              class="form-field"
            />
          </div>

          <div class="amber-note mt-3">
            <strong>Catatan:</strong> <em>Jumlah Fisik</em> adalah jumlah stok awal fisik aktual
            pada tanggal koreksi yang dipilih.
          </div>
        </div>
      </div>

      <!-- Kolom Kanan: Scanner, Detail Barang & Ringkasan -->
      <div class="right-column">
        <!-- Toolbar Scan & Aksi Cepat -->
        <div class="scanner-bar">
          <v-text-field
            ref="scannerInputRef"
            v-model="scannedBarcode"
            label="Scan Barcode Produk"
            placeholder="Scan atau ketik barcode lalu tekan Enter..."
            variant="outlined"
            density="compact"
            prepend-inner-icon="mdi-barcode-scan"
            hide-details
            clearable
            autofocus
            class="form-field scan-field"
            @keydown.enter.prevent="handleBarcodeScan"
          />

          <div
            v-if="lastScanFeedback"
            class="scan-feedback"
            :class="`feedback-${lastScanFeedback.type}`"
          >
            {{ lastScanFeedback.text }}
          </div>

          <v-spacer />

          <div class="d-flex align-center ga-2 flex-shrink-0">
            <v-btn
              size="small"
              prepend-icon="mdi-plus"
              class="btn-header-action"
              @click="addNewRow"
            >
              Tambah Baris
            </v-btn>
          </div>
        </div>

        <!-- Panel Tabel Detail (tinggi mengikuti isi, scroll internal) -->
        <div class="desktop-form-section detail-panel">
          <v-data-table
            :headers="tableHeaders"
            :items="items"
            :loading="isLoading"
            density="compact"
            class="desktop-table detail-table-grid"
            fixed-header
            :items-per-page="-1"
            hide-default-footer
          >
            <template #item="{ item, index }">
              <tr :class="getRowTextColor(item)">
                <td class="text-center text-medium-emphasis tabular-num">
                  {{ index + 1 }}
                </td>

                <td>
                  <v-text-field
                    v-model="item.kode"
                    variant="underlined"
                    density="compact"
                    hide-details
                    placeholder="F1 produk / F3 aksesoris"
                    class="cell-input"
                    @keydown="handleKodeKeydown($event, index)"
                  >
                    <template #append-inner>
                      <v-icon
                        size="15"
                        class="mr-1 cursor-pointer"
                        title="Cari Produk (F1/F2)"
                        @click.stop="openProductSearch(index)"
                      >
                        mdi-magnify
                      </v-icon>
                      <v-icon
                        size="15"
                        class="cursor-pointer"
                        title="Cari Bahan Penolong / Aksesoris (F3)"
                        @click.stop="openBahanPenolongSearch(index)"
                      >
                        mdi-tag-outline
                      </v-icon>
                    </template>
                  </v-text-field>
                </td>

                <td class="item-name-cell">{{ item.nama }}</td>

                <td class="text-center">
                  <span v-if="item.ukuran" class="size-tag">{{ item.ukuran }}</span>
                </td>

                <td class="text-end tabular-num">
                  {{ item.kode ? Number(item.stok || 0).toLocaleString("id-ID") : "" }}
                </td>

                <td class="text-end">
                  <v-text-field
                    v-if="item.kode"
                    :model-value="item.jumlah"
                    type="text"
                    inputmode="numeric"
                    variant="underlined"
                    density="compact"
                    hide-details
                    class="cell-input cell-input-num"
                    @focus="moveCursorToEnd"
                    @click="moveCursorToEnd"
                    @update:model-value="(val) => onJumlahFisikInput(item, val)"
                  />
                </td>

                <td
                  class="text-end tabular-num font-weight-bold"
                  :class="
                    item.selisih < 0
                      ? 'text-selisih-kurang'
                      : item.selisih > 0
                      ? 'text-selisih-lebih'
                      : ''
                  "
                >
                  <template v-if="item.kode">
                    {{ item.selisih > 0 ? `+${item.selisih}` : item.selisih }}
                  </template>
                </td>

                <td class="text-end tabular-num">
                  {{ item.kode ? formatRupiah(item.hpp || 0) : "" }}
                </td>

                <td
                  class="text-end tabular-num font-weight-bold"
                  :class="
                    item.total < 0
                      ? 'text-selisih-kurang'
                      : item.total > 0
                      ? 'text-selisih-lebih'
                      : ''
                  "
                >
                  {{ item.kode ? formatRupiah(item.total || 0) : "" }}
                </td>

                <td>
                  <v-text-field
                    v-if="item.kode"
                    v-model="item.keterangan"
                    variant="underlined"
                    density="compact"
                    hide-details
                    placeholder="Catatan baris..."
                    class="cell-input"
                  />
                </td>

                <td class="tabular-num text-medium-emphasis">{{ item.barcode }}</td>

                <td class="text-center">
                  <v-btn
                    v-if="item.kode"
                    icon="mdi-delete-outline"
                    size="x-small"
                    variant="text"
                    color="red-darken-4"
                    title="Hapus baris"
                    @click="removeRow(item.id)"
                  />
                </td>
              </tr>
            </template>
          </v-data-table>
        </div>

        <!-- Ringkasan & Bar Grand Total (selalu terlihat di bawah tabel) -->
        <div class="summary-footer-bar">
          <div class="summary-metrics">
            <div class="sum-cell" title="Jumlah item barang yang dikoreksi">
              <span class="sum-label">Total Item</span>
              <span class="sum-val tabular-num">{{ totals.sku.toLocaleString("id-ID") }} SKU</span>
            </div>
            <div class="sum-cell" title="Total stok tercatat sistem sebelum koreksi">
              <span class="sum-label">Stok Awal</span>
              <span class="sum-val tabular-num">{{ totals.stok.toLocaleString("id-ID") }} pcs</span>
            </div>
            <div class="sum-cell" title="Total stok fisik hasil penghitungan">
              <span class="sum-label">Jml Fisik</span>
              <span class="sum-val tabular-num">
                {{ totals.jumlah.toLocaleString("id-ID") }} pcs
              </span>
            </div>
            <div class="sum-cell" title="Selisih bersih antara jumlah fisik dan stok sistem">
              <span class="sum-label">Selisih Qty</span>
              <span
                class="sum-val tabular-num"
                :class="
                  totals.selisih < 0
                    ? 'text-selisih-kurang'
                    : totals.selisih > 0
                    ? 'text-selisih-lebih'
                    : ''
                "
              >
                {{ totals.selisih > 0 ? `+${totals.selisih}` : totals.selisih }} pcs
              </span>
            </div>
          </div>

          <div class="grand-total-box">
            <span class="gt-label">Grand Total Nominal</span>
            <span class="gt-amount tabular-num" :class="{ 'gt-negative': totals.nominal < 0 }">
              {{ formatRupiah(totals.nominal) }}
            </span>
          </div>
        </div>
      </div>
    </div>

    <ProductSidePanel
      v-model="isProductPanelVisible"
      theme="red"
      :gudang="authStore.user?.cabang || ''"
      @products-added="onPanelProductsAdded"
    />

    <BahanPenolongSearchModal
      v-if="dialog.bahanPenolongSearch"
      :cabang="authStore.user?.cabang || ''"
      @close="dialog.bahanPenolongSearch = false"
      @selected="onBahanPenolongSelected"
    />

    <GudangSearchModal
      v-if="isGudangSearchVisible"
      :user-cabang="authStore.user?.cabang || ''"
      :only-dc="true"
      @close="isGudangSearchVisible = false"
      @gudang-selected="onGudangSelected"
    />

    <!-- Dialog Konfirmasi (judul merah tetap sesuai 10.5.1) -->
    <v-dialog v-model="dialogConfirm.show" max-width="420px" persistent>
      <v-card class="dialog-card rounded-lg overflow-hidden">
        <div class="confirm-title">
          <div class="d-flex align-center ga-2">
            <v-icon size="18" color="white">
              {{ dialogConfirm.isWarning ? "mdi-alert-outline" : "mdi-help-circle-outline" }}
            </v-icon>
            <span>{{ dialogConfirm.title }}</span>
          </div>
          <v-btn
            icon="mdi-close"
            variant="text"
            size="small"
            color="white"
            @click="dialogConfirm.show = false"
          />
        </div>
        <v-card-text class="pa-4 confirm-body">
          {{ dialogConfirm.text }}
        </v-card-text>
        <v-card-actions class="pa-3 confirm-actions">
          <v-spacer />
          <v-btn class="btn-header-action" size="small" @click="dialogConfirm.show = false">
            Tidak
          </v-btn>
          <v-btn
            class="btn-primary-red"
            size="small"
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
/* ==========================================================================
   BAGIAN 10 DESIGN.md — APLIKASI RETAIL KAOSAN (INTERNAL)
   ========================================================================== */

/* 10.3 Override Tema Lokal */
.form-grid-container,
.dialog-card {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;
}

/* 10.4 Tombol Header */
.btn-primary-red {
  background: linear-gradient(180deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  font-size: 11px !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
}

.btn-primary-red:focus-visible,
.btn-header-action:focus-visible {
  outline: 2px solid #b71c1c;
  outline-offset: 2px;
}

.btn-header-action {
  background-color: rgba(183, 28, 28, 0.08) !important;
  color: #b71c1c !important;
  border: 1px solid rgba(183, 28, 28, 0.22) !important;
  font-weight: 700 !important;
  font-size: 11px !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
}

.btn-header-action:hover {
  background-color: rgba(183, 28, 28, 0.14) !important;
}

.btn-header-action:disabled {
  opacity: 0.4;
}

/* 10.5 & 10.5.4 Tata Letak Form Terkunci Satu Layar */
.form-grid-container {
  display: grid;
  grid-template-columns: 330px minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  gap: 12px;
  height: calc(100vh - 64px - 32px);
  padding: 12px;
  overflow: hidden;
}

.left-column,
.right-column {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
  overflow: hidden;
}

/* Panel Kolom Kiri */
.left-column .panel-card {
  background-color: rgb(var(--v-theme-surface)) !important;
  border: 1px solid rgba(183, 28, 28, 0.18) !important;
  border-radius: 10px !important;
  padding: 12px !important;
  overflow-y: auto;
}

.panel-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 700;
  color: #b71c1c;
  padding-bottom: 6px;
  margin-bottom: 10px;
  border-bottom: 1px solid rgba(183, 28, 28, 0.18);
}

/* Blok Info Baca-Saja (10.5) */
.kv-grid {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.kv-box {
  padding: 6px 10px;
  border-radius: 8px;
  background-color: rgba(var(--v-theme-on-surface), 0.04);
  border-left: 3px solid #b71c1c;
}

.kv-label {
  display: block;
  font-size: 10px;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), 0.65);
}

.kv-value {
  font-size: 11px;
  font-weight: 700;
  color: rgb(var(--v-theme-on-surface));
}

.kv-value.doc-number {
  font-size: 13px;
}

/* 10.5.2 Field Outlined Bertema Merah (tanpa menyembunyikan .v-field__outline) */
.form-field :deep(.v-field) {
  --v-field-border-radius: 8px;
  font-size: 11px !important;
  border-radius: 8px !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
  box-shadow: none !important;
}

.form-field :deep(.v-field__outline) {
  color: #b71c1c;
  --v-field-border-opacity: 0.3;
}

.form-field :deep(.v-field--focused .v-field__outline) {
  --v-field-border-opacity: 1;
}

.form-field :deep(.v-label),
.form-field :deep(input),
.form-field :deep(textarea) {
  font-size: 11px !important;
}

/* Catatan Amber (10.2 & 10.5) */
.amber-note {
  padding: 7px 10px;
  border-radius: 8px;
  background-color: rgba(178, 106, 0, 0.08);
  border-left: 3px solid #b26a00;
  font-size: 11px;
  line-height: 1.4;
  color: #7c4a00;
}

/* Scanner Bar (10.5: .scan-field flex: none) */
.scanner-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
  flex-wrap: wrap;
}

.scan-field {
  flex: none !important;
  width: 360px !important;
}

.scan-feedback {
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 600;
  max-width: 340px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.feedback-success {
  background-color: rgba(46, 125, 50, 0.1);
  color: #2e7d32;
  border: 1px solid rgba(46, 125, 50, 0.25);
}

.feedback-warning,
.feedback-error {
  background-color: rgba(178, 106, 0, 0.1);
  color: #b26a00;
  border: 1px solid rgba(178, 106, 0, 0.25);
}

/* 10.5.4 Panel Detail: flex: 0 1 auto agar ringkasan menempel di bawah */
.detail-panel {
  flex: 0 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 0 !important;
  border: 1px solid rgba(183, 28, 28, 0.18) !important;
  border-radius: 10px !important;
  overflow: hidden;
}

.detail-table-grid {
  flex: 0 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.detail-table-grid :deep(.v-table__wrapper) {
  overflow: auto !important;
  max-height: 100%;
}

/* 10.4 Header Tabel Merah Datar (spesifisitas tinggi) */
.desktop-table.detail-table-grid :deep(thead tr th) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 36px !important;
  border-bottom: 2px solid #8e0000 !important;
  white-space: nowrap;
  padding: 0 8px !important;
}

.desktop-table.detail-table-grid :deep(tbody tr:nth-child(even) td) {
  background-color: rgba(183, 28, 28, 0.025);
}

.desktop-table.detail-table-grid :deep(tbody tr:hover td) {
  background-color: rgba(183, 28, 28, 0.07) !important;
}

.desktop-table.detail-table-grid :deep(tbody td) {
  font-size: 11px !important;
  height: 30px !important;
  padding: 0 8px !important;
  white-space: nowrap;
}

.tabular-num {
  font-variant-numeric: tabular-nums;
}

/* Warna Status Data: Amber untuk kurang/peringatan, Hijau untuk lebih (10.2) */
.text-selisih-kurang {
  color: #b26a00 !important;
}

.text-selisih-lebih {
  color: #2e7d32 !important;
}

:deep(tr.row-selisih-kurang td) {
  background-color: rgba(178, 106, 0, 0.05) !important;
}

.size-tag {
  display: inline-block;
  min-width: 26px;
  padding: 1px 5px;
  border-radius: 4px;
  background-color: rgba(var(--v-theme-on-surface), 0.06);
  font-weight: 700;
  font-size: 10px;
}

/* Input dalam sel tabel (underlined, tinggi 26px sesuai 10.5) */
.cell-input :deep(.v-field) {
  min-height: 26px !important;
  height: 26px !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
}

.cell-input :deep(input) {
  font-size: 11px !important;
  height: 26px !important;
  min-height: 26px !important;
  padding: 0 4px !important;
}

.cell-input-num :deep(input) {
  text-align: right;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

/* 10.5 & 10.5.4 Ringkasan & Bar Grand Total Merah Datar */
.summary-footer-bar {
  flex-shrink: 0;
  display: flex;
  align-items: stretch;
  justify-content: space-between;
  gap: 12px;
  border: 1px solid rgba(183, 28, 28, 0.2);
  border-radius: 10px;
  background-color: rgba(183, 28, 28, 0.03);
  overflow: hidden;
}

.summary-metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(95px, 1fr));
  gap: 8px;
  padding: 8px 12px;
  align-items: center;
}

.sum-cell {
  display: flex;
  flex-direction: column;
}

.sum-label {
  font-size: 10px;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), 0.65);
}

.sum-val {
  font-size: 12px;
  font-weight: 700;
  color: rgb(var(--v-theme-on-surface));
}

.grand-total-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 10px 18px;
  background-color: #b71c1c;
  color: #ffffff;
  min-width: 290px;
}

.gt-label {
  font-size: 13px;
  font-weight: 700;
}

.gt-amount {
  font-size: 24px;
  font-weight: 800;
  line-height: 1.1;
}

.gt-amount.gt-negative {
  color: #ffd54f;
}

/* Dialog Konfirmasi (10.5.1: judul merah tetap) */
.confirm-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  background-color: #b71c1c;
  color: #ffffff;
  font-size: 12px;
  font-weight: 700;
}

.confirm-body {
  font-size: 11px;
  line-height: 1.5;
}

.confirm-actions {
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  background-color: rgba(183, 28, 28, 0.03);
}
</style>
