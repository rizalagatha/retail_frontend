<script setup lang="ts">
import { ref, reactive, onMounted, computed, nextTick, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import api from "@/services/api";
import { format, addDays } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import ProductSearchModal from "@/components/lookup/ProductSearchModal.vue";
import AuthorizationModal from "@/components/modal/AuthorizationModal.vue";
import PenawaranSearchModal from "@/components/lookup/PenawaranSearchModal.vue";
import { AxiosError } from "axios";
import type { DataTableHeader } from "vuetify";

// --- Tipe Data ---
interface FormHeader {
  idrec: string;
  nomor: string | null;
  tanggal: string;
  deadline: string;
  cabang: string;
  pic: string;
  keterangan: string;
  penawaran?: string;
}

interface DetailItem {
  id: number;
  kode: string;
  barcode: string;
  nama: string;
  ukuran: string;
  stok: number;
  jumlah: number;
}

interface AuthDialogState {
  show: boolean;
  title: string;
  jenis: string;
  nominal: number;
  transaksi?: string;
  barcode?: string;
  keterangan?: string;
  cabang?: string;
  onSuccess: (data: { authNomor: string; approver: string }) => void;
  onCancel: () => void;
}

interface LookupProduct {
  kode: string;
  barcode: string;
  nama: string;
  ukuran: string;
  stok: number;
  kategori?: string;
}

interface PenawaranDetailApi {
  kode: string;
  nama: string;
  ukuran: string;
  stok: number;
  jumlah: number;
  barcode?: string;
}

// --- Inisialisasi & State ---
const route = useRoute();
const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();
const MENU_ID = "56";

const isEditMode = ref(false);
const loading = ref(true);
const formHeader = ref<FormHeader>({
  idrec: "",
  nomor: null,
  tanggal: format(new Date(), "yyyy-MM-dd"),
  deadline: format(addDays(new Date(), 14), "yyyy-MM-dd"),
  cabang: authStore.user?.cabang || "",
  pic: "",
  keterangan: "",
});

const authDialog = reactive<AuthDialogState>({
  show: false,
  title: "",
  jenis: "",
  nominal: 0,
  transaksi: "",
  barcode: "",
  keterangan: "",
  cabang: "",
  onSuccess: () => {},
  onCancel: () => {},
});

const dialogConfirm = reactive({
  show: false,
  title: "",
  text: "",
  onConfirm: () => {},
});

const dialogPrint = reactive({
  show: false,
  nomor: "",
});

const items = ref<DetailItem[]>([]);
const scannedBarcode = ref("");
const activeRowIndex = ref(0);
const isScanning = ref(false);
const isLookupVisible = ref(false);
const barcodeInputRef = ref<{ focus: () => void } | null>(null);
const isPenawaranLookupVisible = ref(false);

const audioSuccess = new Audio("/audio/beep_success.mp3");
const audioError = new Audio("/audio/beep_error.mp3");

// --- Computed ---
const pageTitle = computed(() =>
  isEditMode.value ? "Ubah Peminjaman Barang" : "Buat Peminjaman Barang"
);

const validItems = computed(() => items.value.filter((i) => i.kode && i.kode.trim() !== ""));

const totalJumlah = computed(() =>
  validItems.value.reduce((sum, item) => sum + (Number(item.jumlah) || 0), 0)
);

const overStockCount = computed(
  () => validItems.value.filter((item) => Number(item.jumlah || 0) > Number(item.stok || 0)).length
);

const headers: DataTableHeader[] = [
  { title: "NO.", key: "no", sortable: false, align: "center", width: "48px" },
  { title: "KODE BARANG", key: "kode", sortable: false, width: "175px" },
  { title: "NAMA BARANG", key: "nama", sortable: false, width: "260px" },
  { title: "SIZE", key: "ukuran", sortable: false, align: "center", width: "68px" },
  { title: "STOK", key: "stok", sortable: false, align: "end", width: "80px" },
  { title: "JUMLAH PINJAM", key: "jumlah", sortable: false, align: "end", width: "110px" },
  { title: "AKSI", key: "actions", sortable: false, align: "center", width: "52px" },
];

// --- Helpers ---
const moveCursorToEnd = (event: Event) => {
  const target = event.target as HTMLInputElement | null;
  if (!target) return;
  requestAnimationFrame(() => {
    const len = target.value.length;
    if (target.type === "number") {
      target.type = "text";
      target.setSelectionRange(len, len);
      target.type = "number";
    } else {
      target.setSelectionRange(len, len);
    }
  });
};

const isOverStock = (item: DetailItem): boolean => {
  if (!item.kode) return false;
  return Number(item.jumlah || 0) > Number(item.stok || 0);
};

const getRowClass = (item: DetailItem): string => {
  return isOverStock(item) ? "row-warning-amber" : "";
};

const getQtyClass = (item: DetailItem): string => {
  return isOverStock(item) ? "text-warning-amber font-weight-bold" : "";
};

// --- Methods ---
const addNewRow = () => {
  if (!items.value.some((item) => !item.kode)) {
    items.value.push({
      id: Date.now() + Math.random(),
      kode: "",
      barcode: "",
      nama: "",
      ukuran: "",
      stok: 0,
      jumlah: 0,
    });
  }
};

const removeRow = (index: number) => {
  items.value.splice(index, 1);
  if (items.value.length === 0) {
    addNewRow();
  }
};

const showConfirmation = (title: string, text: string, onConfirm: () => void) => {
  dialogConfirm.title = title;
  dialogConfirm.text = text;
  dialogConfirm.onConfirm = onConfirm;
  dialogConfirm.show = true;
};

const handleBarcodeScan = async () => {
  if (!formHeader.value.pic) {
    audioError.play().catch(() => {});
    toast.error("Silakan isi nama PIC Peminjam terlebih dahulu!");
    return;
  }

  if (!scannedBarcode.value) return;
  isScanning.value = true;
  try {
    const response = await api.get("/peminjaman-barang-form/lookup/product-by-barcode", {
      params: { barcode: scannedBarcode.value, cabang: formHeader.value.cabang },
    });
    processProductSelection(response.data);
    audioSuccess.play().catch(() => {});
    scannedBarcode.value = "";
    toast.success(`Ditambah: ${response.data.nama}`, { timeout: 1500 });
  } catch (err: unknown) {
    const error = err as AxiosError<{ message?: string }>;
    audioError.play().catch(() => {});
    toast.error(error.response?.data?.message || "Produk tidak ditemukan");
  } finally {
    isScanning.value = false;
    nextTick(() => barcodeInputRef.value?.focus());
  }
};

const openProductSearch = (index?: number) => {
  if (!formHeader.value.pic) {
    toast.error("Silakan isi nama PIC Peminjam sebelum mencari barang!");
    return;
  }
  if (typeof index === "number") {
    activeRowIndex.value = index;
  } else {
    const emptyIdx = items.value.findIndex((i) => !i.kode);
    activeRowIndex.value = emptyIdx !== -1 ? emptyIdx : items.value.length;
  }
  isLookupVisible.value = true;
};

const onProductsSelected = (selectedProducts: LookupProduct[]) => {
  isLookupVisible.value = false;
  if (!selectedProducts || selectedProducts.length === 0) return;

  const newItems: DetailItem[] = selectedProducts.map((product) => ({
    id: Date.now() + Math.random(),
    kode: product.kode,
    barcode: product.barcode,
    nama: product.nama,
    ukuran: product.ukuran,
    stok: product.stok,
    jumlah: 1,
  }));

  const currentItem = items.value[activeRowIndex.value];
  if (currentItem && !currentItem.kode) {
    items.value.splice(activeRowIndex.value, 1, ...newItems);
  } else {
    items.value.push(...newItems);
  }

  addNewRow();
  audioSuccess.play().catch(() => {});
};

const openPenawaranSearch = () => {
  if (!formHeader.value.cabang) {
    toast.error("Cabang/Gudang belum terdeteksi.");
    return;
  }
  isPenawaranLookupVisible.value = true;
};

const onPenawaranSelected = async (penawaran: { nomor: string }) => {
  isPenawaranLookupVisible.value = false;
  toast.info(`Memuat detail dari Penawaran ${penawaran.nomor}...`);

  try {
    const response = await api.get(`/so-form/lookup/penawaran-details/${penawaran.nomor}`, {
      params: { cabang: formHeader.value.cabang },
    });
    const { header: penHeader, details: penDetails } = response.data;

    formHeader.value.penawaran = penHeader.pen_nomor;
    formHeader.value.keterangan = penHeader.pen_ket;

    items.value = penDetails.map((d: PenawaranDetailApi) => ({
      id: Date.now() + Math.random(),
      kode: d.kode,
      barcode: d.barcode || "",
      nama: d.nama,
      ukuran: d.ukuran || "",
      stok: d.stok || 0,
      jumlah: d.jumlah || 0,
    }));

    addNewRow();
    toast.success(`Detail Penawaran ${penawaran.nomor} berhasil dimuat.`);
  } catch (error: unknown) {
    const axiosError = error as AxiosError<{ message: string }>;
    const errorMessage = axiosError.response?.data?.message || "Gagal memuat detail penawaran.";
    toast.error(errorMessage);
    console.error(error);
  }
};

const processProductSelection = (product: LookupProduct) => {
  const existing = items.value.find((i) => i.kode === product.kode && i.ukuran === product.ukuran);

  if (existing) {
    existing.jumlah += 1;
  } else {
    const emptyIdx = items.value.findIndex((item) => !item.kode);
    const newItem: DetailItem = {
      ...product,
      id: Date.now() + Math.random(),
      jumlah: 1,
    };

    if (emptyIdx !== -1) {
      items.value[emptyIdx] = newItem;
    } else {
      items.value.push(newItem);
    }
  }
  addNewRow();
};

const requestAuthorization = (
  title: string,
  jenis: string,
  nominal: number,
  extraData: {
    transaksi?: string;
    barcode?: string;
    keteranganLengkap?: string;
    cabang?: string;
  } | null,
  onSuccess: (data: { authNomor: string; approver: string }) => void,
  onCancel: () => void
) => {
  authDialog.title = title;
  authDialog.jenis = jenis;
  authDialog.nominal = nominal;

  if (extraData) {
    authDialog.transaksi = extraData.transaksi || "";
    authDialog.barcode = extraData.barcode || "";
    authDialog.keterangan = extraData.keteranganLengkap || "";
    authDialog.cabang = extraData.cabang || "";
  } else {
    authDialog.transaksi = "";
    authDialog.barcode = "";
    authDialog.keterangan = "";
    authDialog.cabang = "";
  }

  authDialog.onSuccess = (data) => {
    authDialog.show = false;
    onSuccess(data);
  };

  authDialog.onCancel = onCancel;
  authDialog.show = true;
};

const checkStokMinus = (): Promise<boolean> => {
  return new Promise((resolve) => {
    const itemsMinus = items.value.filter((item) => {
      if (!item.kode) return false;
      return Number(item.jumlah || 0) > Number(item.stok || 0);
    });

    if (itemsMinus.length > 0) {
      const itemNames = itemsMinus.map((i) => `${i.nama} (${i.ukuran})`).join(", ");

      showConfirmation(
        "Konfirmasi Stok Minus",
        `Barang berikut memiliki stok terbatas:\n\n(${itemNames}).\n\nStok akan menjadi MINUS jika dilanjutkan. Yakin tetap ingin meminjam?`,
        () => {
          resolve(true);
        }
      );

      const unwatch = watch(
        () => dialogConfirm.show,
        (isOpen) => {
          if (!isOpen) {
            unwatch();
            setTimeout(() => {
              if (!dialogConfirm.show) resolve(false);
            }, 100);
          }
        }
      );
    } else {
      resolve(true);
    }
  });
};

const handleSaveRequest = async () => {
  if (!formHeader.value.pic) return toast.error("Nama peminjam (PIC) wajib diisi.");

  const currentValidItems = items.value.filter((i) => i.kode && i.jumlah > 0);
  if (currentValidItems.length === 0) return toast.error("Minimal 1 barang harus diinput.");

  const stokOk = await checkStokMinus();
  if (!stokOk) return;

  showConfirmation(
    "Konfirmasi Simpan Peminjaman",
    "Apakah Anda yakin data yang diinput sudah benar dan ingin mengirim permintaan otorisasi?",
    () => {
      handleSave();
    }
  );
};

const handleTutup = () => {
  const hasData =
    items.value.some((i) => i.kode) ||
    Boolean(formHeader.value.pic) ||
    Boolean(formHeader.value.keterangan) ||
    Boolean(formHeader.value.penawaran);

  showConfirmation(
    "Konfirmasi Tutup",
    hasData
      ? "Ada data yang belum disimpan. Yakin ingin menutup form peminjaman ini?"
      : "Tutup form peminjaman barang?",
    () => router.push({ name: "PeminjamanBarang" })
  );
};

const handleSave = () => {
  if (!formHeader.value.pic) return toast.error("Nama peminjam (PIC) wajib diisi.");
  const currentValidItems = items.value.filter((i) => i.kode && i.jumlah > 0);
  if (currentValidItems.length === 0) return toast.error("Minimal 1 barang harus diinput.");

  if (authStore.user?.cabang === "KDC") {
    const approverName = `AUTO_KDC_${authStore.user.nama || "SYSTEM"}`;
    executeSave(approverName);
    return;
  }

  const infoLengkap =
    `Mohon persetujuan peminjaman barang:\n` +
    `PIC: ${formHeader.value.pic}\n` +
    `Keperluan: ${formHeader.value.keterangan}\n` +
    `Total: ${totalJumlah.value} Pcs`;

  requestAuthorization(
    "Otorisasi Peminjaman",
    "PEMINJAMAN_BARANG",
    totalJumlah.value,
    {
      transaksi: formHeader.value.nomor || "DRAFT",
      keteranganLengkap: infoLengkap,
      cabang: "KDC",
    },
    (authResult) => {
      executeSave(authResult.approver);
    },
    () => {
      toast.info("Simpan dibatalkan.");
    }
  );
};

const executeSave = async (approverName: string = "") => {
  try {
    const payload = {
      header: formHeader.value,
      items: items.value.filter((item) => item.kode && item.jumlah > 0),
      approver: approverName,
      user: authStore.user,
    };

    const response = isEditMode.value
      ? await api.put(`/peminjaman-barang-form/${route.params.id}`, payload)
      : await api.post("/peminjaman-barang-form", payload);

    toast.success(response.data.message);

    dialogPrint.nomor = response.data.nomor;
    dialogPrint.show = true;
  } catch (error) {
    const err = error as AxiosError<{ message?: string }>;
    toast.error(err.response?.data?.message || "Gagal menyimpan data.");
  }
};

const handlePrintAction = (confirm: boolean) => {
  dialogPrint.show = false;
  if (confirm) {
    const routeData = router.resolve({
      name: "PeminjamanBarangPrint",
      params: { nomor: dialogPrint.nomor },
    });
    window.open(routeData.href, "_blank");
  }
  router.push({ name: "PeminjamanBarang" });
};

watch(
  () => formHeader.value.tanggal,
  (newTanggal) => {
    if (newTanggal) {
      formHeader.value.deadline = format(addDays(new Date(newTanggal), 14), "yyyy-MM-dd");
    }
  }
);

onMounted(() => {
  addNewRow();
  loading.value = false;
});
</script>

<template>
  <PageLayout :title="pageTitle" desktop-mode icon="mdi-hand-extended-outline" :menu-id="MENU_ID">
    <template #header-actions>
      <v-btn
        size="small"
        prepend-icon="mdi-magnify"
        class="btn-header-action"
        @click="openProductSearch()"
      >
        Cari Produk
      </v-btn>
      <v-btn
        size="small"
        prepend-icon="mdi-content-save"
        class="btn-primary-red"
        @click="handleSaveRequest"
      >
        Simpan
      </v-btn>
      <v-btn size="small" prepend-icon="mdi-close" class="btn-header-action" @click="handleTutup">
        Tutup
      </v-btn>
    </template>

    <div v-if="loading" class="state-container">
      <v-progress-circular indeterminate color="red-darken-4" />
    </div>

    <div v-else class="form-grid-container">
      <!-- Kolom Kiri: Header Peminjaman -->
      <div class="left-column">
        <div class="desktop-form-section header-section panel-card">
          <div class="panel-heading">
            <span>Informasi Peminjaman</span>
            <v-chip size="x-small" color="red-darken-4" variant="tonal" class="font-weight-bold">
              {{ formHeader.cabang || "-" }}
            </v-chip>
          </div>

          <!-- Blok Info Baca-Saja -->
          <div class="kv-grid">
            <div class="kv-box">
              <span class="kv-label">Nomor Dokumen</span>
              <span class="kv-value doc-number">
                {{ formHeader.nomor || "Otomatis saat simpan" }}
              </span>
            </div>
            <div class="kv-box kv-amber">
              <span class="kv-label">Deadline Pengembalian (14 Hari)</span>
              <span class="kv-value tabular-num">{{ formHeader.deadline }}</span>
            </div>
          </div>

          <v-text-field
            v-model="formHeader.penawaran"
            label="Referensi Penawaran"
            readonly
            variant="outlined"
            density="compact"
            hide-details
            append-inner-icon="mdi-magnify"
            clearable
            placeholder="Klik untuk cari penawaran..."
            class="form-field"
            @click="openPenawaranSearch"
            @click:clear="formHeader.penawaran = ''"
          />

          <v-text-field
            v-model="formHeader.tanggal"
            label="Tanggal Pinjam"
            type="date"
            density="compact"
            variant="outlined"
            hide-details
            class="form-field"
          />

          <v-text-field
            v-model="formHeader.pic"
            label="PIC Peminjam *"
            variant="outlined"
            density="compact"
            hide-details
            placeholder="Masukkan nama peminjam..."
            class="form-field"
          />

          <v-textarea
            v-model="formHeader.keterangan"
            label="Keterangan / Peruntukan"
            variant="outlined"
            density="compact"
            hide-details
            rows="4"
            placeholder="Alasan atau keperluan peminjaman..."
            class="form-field"
          />
        </div>
      </div>

      <!-- Kolom Kanan: Scanner, Tabel Detail Barang & Bar Total -->
      <div class="right-column">
        <!-- Bar Scan Barcode -->
        <div class="scanner-wrapper">
          <v-text-field
            ref="barcodeInputRef"
            v-model="scannedBarcode"
            label="Scan Barcode Barang di Sini..."
            placeholder="Arahkan scanner barcode lalu tekan Enter..."
            variant="outlined"
            density="compact"
            prepend-inner-icon="mdi-barcode-scan"
            hide-details
            clearable
            autofocus
            class="form-field"
            :loading="isScanning"
            :disabled="isScanning"
            @keydown.enter.prevent="handleBarcodeScan"
          />
        </div>

        <!-- Panel Tabel Barang -->
        <div class="table-panel">
          <div class="table-panel-header">
            <div class="d-flex align-center ga-3">
              <span class="table-panel-title">Daftar Barang Dipinjam</span>
              <span v-if="overStockCount > 0" class="legend-amber">
                <span class="legend-dot-amber" />
                {{ overStockCount }} item melebihi stok
              </span>
            </div>

            <div class="d-flex align-center ga-2">
              <v-btn
                size="x-small"
                prepend-icon="mdi-magnify"
                class="btn-header-action"
                @click="openProductSearch()"
              >
                Cari Produk
              </v-btn>
              <v-btn
                size="x-small"
                prepend-icon="mdi-plus"
                class="btn-header-action"
                @click="addNewRow"
              >
                Tambah Baris
              </v-btn>
            </div>
          </div>

          <div class="table-wrapper-scroll">
            <v-data-table
              :headers="headers"
              :items="items"
              class="desktop-table detail-table-grid"
              density="compact"
              fixed-header
              :items-per-page="-1"
              hide-default-footer
            >
              <template #item="{ item, index }">
                <tr :class="getRowClass(item)">
                  <td class="text-center tabular-num">{{ index + 1 }}</td>

                  <td>
                    <v-text-field
                      v-model="item.kode"
                      variant="underlined"
                      density="compact"
                      hide-details
                      placeholder="F1 / Cari..."
                      class="cell-input"
                      :append-inner-icon="!item.nama ? 'mdi-magnify' : undefined"
                      :readonly="!!item.nama"
                      @click:append-inner="openProductSearch(index)"
                      @keydown.f1.prevent="openProductSearch(index)"
                      @keydown.f2.prevent="openProductSearch(index)"
                    />
                  </td>

                  <td>{{ item.nama }}</td>

                  <td class="text-center">
                    <span v-if="item.ukuran" class="size-tag">{{ item.ukuran }}</span>
                  </td>

                  <td class="text-end tabular-num">
                    {{ item.kode ? Number(item.stok || 0).toLocaleString("id-ID") : "" }}
                  </td>

                  <td class="text-end">
                    <v-text-field
                      v-if="item.kode"
                      v-model.number="item.jumlah"
                      type="number"
                      density="compact"
                      hide-details
                      variant="underlined"
                      class="cell-input cell-input-num"
                      :class="getQtyClass(item)"
                      @focus="moveCursorToEnd"
                      @click="moveCursorToEnd"
                    />
                  </td>

                  <td class="text-center">
                    <v-btn
                      v-if="item.kode"
                      icon="mdi-delete-outline"
                      color="red-darken-4"
                      variant="text"
                      size="x-small"
                      title="Hapus baris"
                      @click="removeRow(index)"
                    />
                  </td>
                </tr>
              </template>
            </v-data-table>
          </div>
        </div>

        <!-- Ringkasan & Bar Total Quantity -->
        <div class="summary-footer-bar">
          <div class="summary-metrics">
            <div class="sum-cell">
              <span class="sum-label">Total SKU</span>
              <span class="sum-val tabular-num">{{ validItems.length }} item</span>
            </div>
            <div class="sum-cell">
              <span class="sum-label">PIC Peminjam</span>
              <span class="sum-val text-truncate" style="max-width: 180px">
                {{ formHeader.pic || "-" }}
              </span>
            </div>
            <div class="sum-cell">
              <span class="sum-label">Status Stok</span>
              <span
                class="sum-val"
                :class="overStockCount > 0 ? 'text-warning-amber' : 'text-success-green'"
              >
                {{ overStockCount > 0 ? `${overStockCount} item stok minus` : "Stok mencukupi" }}
              </span>
            </div>
          </div>

          <div class="grand-total-box">
            <span class="gt-label">Total Quantity</span>
            <span class="gt-amount tabular-num">
              {{ totalJumlah.toLocaleString("id-ID") }} <small class="gt-unit">Pcs</small>
            </span>
          </div>
        </div>
      </div>
    </div>

    <ProductSearchModal
      v-if="isLookupVisible"
      :gudang="formHeader.cabang"
      category="ALL"
      source="peminjaman"
      @close="isLookupVisible = false"
      @products-selected="onProductsSelected"
    />

    <PenawaranSearchModal
      v-if="isPenawaranLookupVisible"
      :cabang="formHeader.cabang"
      @close="isPenawaranLookupVisible = false"
      @selected="onPenawaranSelected"
    />

    <AuthorizationModal
      v-if="authDialog.show"
      :title="authDialog.title"
      :jenis="authDialog.jenis"
      :nominal="authDialog.nominal"
      :transaksi="authDialog.transaksi"
      :barcode="authDialog.barcode"
      :keterangan="authDialog.keterangan"
      :cabang="authDialog.cabang"
      @success="authDialog.onSuccess"
      @close="
        () => {
          authDialog.show = false;
          authDialog.onCancel();
        }
      "
    />

    <!-- Dialog Konfirmasi (Kepala Merah Tetap) -->
    <v-dialog v-model="dialogConfirm.show" max-width="450px" persistent>
      <v-card class="dialog-card rounded-lg overflow-hidden">
        <div class="confirm-title">
          <div class="d-flex align-center ga-2">
            <v-icon size="18" color="white">mdi-help-circle-outline</v-icon>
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
        <v-card-text class="pa-4 confirm-body" style="white-space: pre-line">
          {{ dialogConfirm.text }}
        </v-card-text>
        <v-card-actions class="pa-3 confirm-actions">
          <v-spacer />
          <v-btn class="btn-header-action" size="small" @click="dialogConfirm.show = false">
            Batal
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

    <!-- Dialog Cetak Setelah Simpan -->
    <v-dialog v-model="dialogPrint.show" max-width="400px" persistent>
      <v-card class="dialog-card rounded-lg overflow-hidden">
        <div class="confirm-title">
          <div class="d-flex align-center ga-2">
            <v-icon size="18" color="white">mdi-check-circle-outline</v-icon>
            <span>Simpan Berhasil</span>
          </div>
        </div>
        <v-card-text class="pa-4 confirm-body">
          Data peminjaman <strong>{{ dialogPrint.nomor }}</strong> telah disimpan.<br /><br />
          Apakah Anda ingin mencetak Form Peminjaman sekarang?
        </v-card-text>
        <v-card-actions class="pa-3 confirm-actions">
          <v-spacer />
          <v-btn class="btn-header-action" size="small" @click="handlePrintAction(false)">
            Tutup
          </v-btn>
          <v-btn
            class="btn-primary-red"
            size="small"
            prepend-icon="mdi-printer"
            @click="handlePrintAction(true)"
          >
            Ya, Cetak
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </PageLayout>
</template>

<style scoped>
/* ==========================================================================
   APLIKASI RETAIL KAOSAN — TEMA MERAH (#B71C1C)
   ========================================================================== */

.form-grid-container,
.dialog-card {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;
}

.state-container {
  display: flex;
  align-items: center;
  justify-content: center;
  height: calc(100vh - 64px - 32px);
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

.btn-header-action:disabled {
  opacity: 0.4;
}

.btn-primary-red:focus-visible,
.btn-header-action:focus-visible {
  outline: 2px solid #b71c1c;
  outline-offset: 2px;
}

/* Tata Letak Form Terkunci Satu Layar */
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
  display: flex;
  flex-direction: column;
  gap: 10px;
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
  border-bottom: 1px solid rgba(183, 28, 28, 0.18);
}

/* Blok Info Baca-Saja */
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

.kv-box.kv-amber {
  background-color: rgba(178, 106, 0, 0.07);
  border-left-color: #b26a00;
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

/* Field Outlined Bertint Merah */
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

/* Bar Scan Barcode */
.scanner-wrapper {
  flex-shrink: 0;
  background-color: rgba(183, 28, 28, 0.04);
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid rgba(183, 28, 28, 0.2);
}

/* Panel Tabel Kolom Kanan */
.table-panel {
  flex: 1 1 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
  border: 1px solid rgba(183, 28, 28, 0.18);
  border-radius: 10px;
  overflow: hidden;
  background-color: rgb(var(--v-theme-surface));
}

.table-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  background-color: rgba(183, 28, 28, 0.03);
  border-bottom: 1px solid rgba(183, 28, 28, 0.15);
  flex-shrink: 0;
}

.table-panel-title {
  font-size: 12px;
  font-weight: 700;
  color: #b71c1c;
}

.legend-amber {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 4px;
  background-color: rgba(178, 106, 0, 0.1);
  color: #b26a00;
  font-size: 10px;
  font-weight: 700;
}

.legend-dot-amber {
  width: 7px;
  height: 7px;
  border-radius: 2px;
  background-color: #b26a00;
}

.table-wrapper-scroll {
  overflow: auto;
  flex: 1 1 0;
  min-height: 0;
}

/* Header Tabel Merah Datar */
.desktop-table.detail-table-grid :deep(thead tr th) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 36px !important;
  border-bottom: 2px solid #8e0000 !important;
  padding: 0 8px !important;
  white-space: nowrap;
}

.desktop-table.detail-table-grid :deep(tbody td) {
  font-size: 11px !important;
  height: 30px !important;
  padding: 0 8px !important;
  white-space: nowrap;
}

.desktop-table.detail-table-grid :deep(tbody tr:nth-child(even) td) {
  background-color: rgba(183, 28, 28, 0.025);
}

.desktop-table.detail-table-grid :deep(tbody tr:hover td) {
  background-color: rgba(183, 28, 28, 0.07) !important;
}

/* Peringatan Stok Minus Memakai Amber */
:deep(tr.row-warning-amber td) {
  background-color: rgba(178, 106, 0, 0.08) !important;
  color: #b26a00 !important;
  font-weight: 600;
}

.text-warning-amber,
.text-warning-amber :deep(input) {
  color: #b26a00 !important;
}

.text-success-green {
  color: #2e7d32 !important;
}

.tabular-num {
  font-variant-numeric: tabular-nums;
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

/* Input dalam sel tabel */
.cell-input :deep(.v-field) {
  min-height: 26px !important;
  height: 26px !important;
  align-items: center !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
}

.cell-input :deep(.v-field__append-inner) {
  padding-top: 0 !important;
  align-items: center !important;
  height: 26px !important;
}

.cell-input :deep(.v-field__append-inner .v-icon) {
  font-size: 15px !important;
  color: #b71c1c;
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

/* Ringkasan & Bar Total Merah Datar */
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
  grid-template-columns: repeat(3, minmax(115px, 1fr));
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
  min-width: 280px;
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

.gt-unit {
  font-size: 13px;
  font-weight: 700;
}

/* Dialog Konfirmasi */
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
