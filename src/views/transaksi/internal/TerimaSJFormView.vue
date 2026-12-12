<script setup lang="ts">
import { ref, reactive, onMounted, computed, nextTick } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import api from "@/services/api";
import { format } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import type { DataTableHeader } from "vuetify";

// --- Tipe Data ---
interface Item {
  id: number;
  kode: string;
  nama: string;
  ukuran: string;
  barcode: string;
  jumlahKirim: number;
  jumlahTerima: number;
}

interface ItemWithExtra extends Item {
  id: number;
  jumlahTerima: number;
}

// --- Inisialisasi ---
const route = useRoute();
const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();
const MENU_ID = "31";

// --- State ---
const isEditMode = computed(() => !!route.params.nomor);
const requiredPermission = computed(() => (isEditMode.value ? "edit" : "insert"));

const isLoading = ref(true);
const isSaving = ref(false);
const scannedBarcode = ref("");
const scannerInputRef = ref<{ focus: () => void } | null>(null);
const lastScannedInfo = ref<{ text: string; type: "success" | "warning" | "error" } | null>(null);
const showOnlyIncomplete = ref(false);
const isWorkshop = ref(false);

const header = reactive({
  nomor: "",
  tanggalTerima: format(new Date(), "yyyy-MM-dd"),
  gudangTerima: { kode: authStore.user?.cabang || "", nama: "" },
  nomorSj: "",
  tanggalSj: "",
  nomorMinta: "",
  gudangAsal: { kode: "", nama: "" },
  keterangan: "",
  isWorkshop: false,
});

const items = ref<ItemWithExtra[]>([]);

const dialogConfirm = reactive({
  show: false,
  title: "",
  text: "",
  isWarning: false,
  onConfirm: () => {},
});

// --- Konfigurasi Tabel ---
const tableHeaders: DataTableHeader[] = [
  { title: "STATUS", key: "statusTerima", width: 115, align: "center" },
  { title: "KODE BARANG", key: "kode", width: 135 },
  { title: "NAMA BARANG", key: "nama", width: 300 },
  { title: "SIZE", key: "ukuran", width: 75, align: "center" },
  { title: "QTY KIRIM", key: "jumlahKirim", align: "end", width: 105 },
  { title: "QTY TERIMA", key: "jumlahTerima", align: "end", width: 145 },
  { title: "SELISIH", key: "selisih", align: "end", width: 90 },
  { title: "BARCODE", key: "barcode", width: 135 },
];

// --- Computed Ringkasan & Filter ---
const filteredItems = computed(() => {
  if (!showOnlyIncomplete.value) return items.value;
  return items.value.filter((i) => Number(i.jumlahTerima || 0) < Number(i.jumlahKirim || 0));
});

const summary = computed(() => {
  let totalKirim = 0;
  let totalTerima = 0;
  let skuLengkap = 0;

  for (const item of items.value) {
    const kirim = Number(item.jumlahKirim || 0);
    const terima = Number(item.jumlahTerima || 0);
    totalKirim += kirim;
    totalTerima += terima;
    if (terima >= kirim && kirim > 0) skuLengkap++;
  }

  const selisih = totalTerima - totalKirim;
  const percent = totalKirim > 0 ? Math.min(100, Math.round((totalTerima / totalKirim) * 100)) : 0;

  return {
    totalSku: items.value.length,
    skuLengkap,
    skuKurang: Math.max(0, items.value.length - skuLengkap),
    totalKirim,
    totalTerima,
    selisih,
    percent,
  };
});

// --- Helper Pewarnaan Baris (menggunakan getRowTextColor) ---
const getRowTextColor = (item: ItemWithExtra) => {
  const kirim = Number(item.jumlahKirim || 0);
  const terima = Number(item.jumlahTerima || 0);
  if (terima === 0) return "text-grey-darken-1";
  if (terima < kirim) return "text-amber-darken-4 font-weight-bold";
  if (terima > kirim) return "text-red-darken-3 font-weight-bold";
  return "text-green-darken-3 font-weight-bold";
};

const focusScanner = () => {
  nextTick(() => {
    scannerInputRef.value?.focus();
  });
};

// --- Methods ---
const loadData = async (nomorSj: string) => {
  try {
    const isWk = nomorSj.includes(".SJW.");
    isWorkshop.value = isWk;

    const endpoint = isWk ? `/terima-sj-form/workshop/${nomorSj}` : `/terima-sj-form/${nomorSj}`;
    const response = await api.get(endpoint);
    const data = response.data;

    header.nomorSj = data.header.sj_nomor || "";
    header.tanggalSj = data.header.sj_tanggal || "";
    header.nomorMinta = data.header.sj_mt_nomor || "";
    header.gudangAsal = {
      kode: data.header.gudang_asal_kode || "",
      nama: data.header.gudang_asal_nama || "",
    };
    header.keterangan = data.header.keterangan || "";
    header.isWorkshop = isWk;

    if (isWk) {
      header.gudangTerima = {
        kode: data.header.tujuan_kode || authStore.user?.cabang || "",
        nama: data.header.tujuan_nama || "",
      };
    }

    const userCabang = authStore.user?.cabang || "";
    const isAutoTerima = ["K01", "KPR", "KBL", "KF1", "B02", "K13"].includes(userCabang);

    items.value = data.items.map(
      (item: Item): ItemWithExtra => ({
        ...item,
        id: Date.now() + Math.random(),
        jumlahTerima: isWk ? 0 : isAutoTerima ? item.jumlahKirim : 0,
      })
    );

    if (isWk) {
      toast.info("SJ Workshop — scan barcode untuk mengisi jumlah terima.");
    } else if (isAutoTerima) {
      toast.info(`Jumlah terima otomatis disamakan untuk cabang ${userCabang}.`);
    }
  } catch {
    toast.error("Gagal memuat data SJ untuk diterima.");
    router.back();
  } finally {
    isLoading.value = false;
    focusScanner();
  }
};

const handleBarcodeScan = () => {
  const barcode = scannedBarcode.value?.trim();
  if (!barcode) return;

  const itemToUpdate = items.value.find((item) => item.barcode?.trim() === barcode);

  if (itemToUpdate) {
    if (itemToUpdate.jumlahTerima >= itemToUpdate.jumlahKirim) {
      const msg = `${itemToUpdate.nama} (${itemToUpdate.ukuran}) sudah penuh (${itemToUpdate.jumlahKirim} pcs)`;
      lastScannedInfo.value = { text: msg, type: "warning" };
      toast.warning(msg);
    } else {
      itemToUpdate.jumlahTerima++;
      const msg = `${itemToUpdate.nama} (${itemToUpdate.ukuran}) → ${itemToUpdate.jumlahTerima}/${itemToUpdate.jumlahKirim}`;
      lastScannedInfo.value = { text: msg, type: "success" };
      toast.success(msg);
    }
  } else {
    const msg = `Barcode ${barcode} tidak terdaftar pada SJ ini`;
    lastScannedInfo.value = { text: msg, type: "error" };
    toast.error(msg);
  }

  scannedBarcode.value = "";
  focusScanner();
};

const onQtyTerimaChange = (item: ItemWithExtra, val: string | number) => {
  const digitsOnly = String(val ?? "").replace(/\D/g, "");
  item.jumlahTerima = digitsOnly === "" ? 0 : Number(digitsOnly);
};

const moveCursorToEnd = (event: Event) => {
  const target = event.target as HTMLInputElement | null;
  if (!target) return;
  requestAnimationFrame(() => {
    const len = target.value.length;
    target.setSelectionRange(len, len);
  });
};

const fillAllMatchKirim = () => {
  items.value.forEach((i) => {
    i.jumlahTerima = Number(i.jumlahKirim || 0);
  });
  toast.info("Semua jumlah terima disamakan dengan jumlah kirim.");
  focusScanner();
};

const resetAllTerima = () => {
  items.value.forEach((i) => {
    i.jumlahTerima = 0;
  });
  lastScannedInfo.value = null;
  toast.info("Semua jumlah terima di-reset ke 0.");
  focusScanner();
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

const executeSave = async () => {
  isSaving.value = true;
  try {
    const payload = {
      header,
      items: items.value.filter((i) => i.jumlahTerima > 0),
    };
    const response = await api.post("/terima-sj-form/save", payload);
    toast.success(response.data.message);
    router.push({ name: "TerimaSj" });
  } catch (error: unknown) {
    if (typeof error === "object" && error !== null && "response" in error) {
      const err = error as { response?: { data?: { message?: string } } };
      toast.error(err.response?.data?.message || "Gagal menyimpan data.");
    } else {
      toast.error("Gagal menyimpan data.");
    }
  } finally {
    isSaving.value = false;
  }
};

const handleSave = () => {
  if (items.value.length === 0) return toast.error("Tidak ada item untuk diterima.");

  const totalTerima = summary.value.totalTerima;
  if (totalTerima === 0) {
    return toast.error(
      isWorkshop.value
        ? "Belum ada item yang di-scan. Scan barcode terlebih dahulu."
        : "Jumlah terima masih 0 untuk semua item."
    );
  }

  const hasSelisih = summary.value.selisih !== 0;
  const confirmMsg = hasSelisih
    ? `Total diterima ${totalTerima.toLocaleString(
        "id-ID"
      )} pcs dari ${summary.value.totalKirim.toLocaleString("id-ID")} pcs dikirim (Selisih ${
        summary.value.selisih > 0 ? "+" : ""
      }${summary.value.selisih} pcs). Tetap simpan penerimaan SJ ini?`
    : `Seluruh ${totalTerima.toLocaleString("id-ID")} pcs (${
        summary.value.totalSku
      } SKU) sudah sesuai dengan Surat Jalan. Simpan penerimaan SJ ini?`;

  showConfirmation("Konfirmasi Simpan Terima SJ", confirmMsg, executeSave, hasSelisih);
};

const handleClose = () => {
  showConfirmation(
    "Konfirmasi Tutup Form",
    "Perubahan yang belum disimpan akan hilang. Tutup form dan kembali ke halaman browse?",
    () => router.push({ name: "TerimaSj" }),
    false
  );
};

onMounted(() => {
  if (!authStore.can(MENU_ID, requiredPermission.value)) {
    toast.error(
      `Anda tidak memiliki izin untuk ${isEditMode.value ? "mengubah" : "membuat"} data Terima SJ.`
    );
    router.push({ name: "TerimaSj" });
    return;
  }

  const nomorSj = route.params.nomor as string;
  if (nomorSj) {
    loadData(nomorSj);
  } else {
    toast.error("Nomor SJ tidak valid.");
    router.back();
  }
});
</script>

<template>
  <PageLayout title="Form Terima SJ" icon="mdi-package-variant-closed-check">
    <template #header-actions>
      <v-btn
        size="small"
        color="red-darken-3"
        variant="flat"
        class="text-none font-weight-bold px-4 kaosan-primary-btn"
        :loading="isSaving"
        prepend-icon="mdi-content-save-check"
        :disabled="!authStore.can(MENU_ID, requiredPermission)"
        @click="handleSave"
      >
        Simpan Penerimaan
      </v-btn>
      <v-btn
        size="small"
        variant="tonal"
        color="grey-darken-3"
        class="text-none font-weight-bold"
        prepend-icon="mdi-close"
        @click="handleClose"
      >
        Tutup
      </v-btn>
    </template>

    <div v-if="isLoading" class="d-flex flex-column align-center justify-center pa-12">
      <v-progress-circular indeterminate color="red-darken-3" size="38" />
      <span class="text-caption text-medium-emphasis mt-3">Memuat rincian Surat Jalan...</span>
    </div>

    <div v-else class="form-grid-container kaosan-form-theme">
      <!-- Left Column: Header Dokumen -->
      <div class="left-column">
        <div class="desktop-form-section header-section kaosan-header-card">
          <div class="d-flex align-center justify-space-between mb-2 pb-1 border-b-red">
            <div class="d-flex align-center ga-1">
              <v-icon size="15" color="red-darken-3">mdi-file-document-check-outline</v-icon>
              <span class="section-heading">DATA PENERIMAAN</span>
            </div>
            <v-chip
              v-if="isWorkshop"
              color="purple-darken-2"
              size="x-small"
              variant="flat"
              prepend-icon="mdi-factory"
              class="font-weight-bold"
            >
              SJ WORKSHOP
            </v-chip>
            <v-chip
              v-else
              color="red-darken-3"
              size="x-small"
              variant="tonal"
              class="font-weight-bold"
            >
              SJ REGULER
            </v-chip>
          </div>

          <v-text-field
            label="Nomor Terima"
            :model-value="header.nomor || '(Otomatis saat disimpan)'"
            readonly
            variant="filled"
            density="compact"
            hide-details
          />
          <v-text-field
            label="Tgl. Terima"
            v-model="header.tanggalTerima"
            type="date"
            variant="outlined"
            color="red-darken-3"
            density="compact"
            hide-details
          />
          <v-text-field
            label="Gudang Terima"
            :model-value="`${header.gudangTerima.kode}${
              header.gudangTerima.nama ? ' - ' + header.gudangTerima.nama : ''
            }`"
            readonly
            variant="filled"
            density="compact"
            hide-details
          />

          <div class="d-flex align-center ga-1 mt-3 mb-2 pb-1 border-b-red">
            <v-icon size="15" color="red-darken-3">mdi-truck-delivery-outline</v-icon>
            <span class="section-heading">REFERENSI SURAT JALAN</span>
          </div>

          <v-text-field
            label="No. Surat Jalan"
            v-model="header.nomorSj"
            readonly
            variant="filled"
            density="compact"
            hide-details
          />
          <v-text-field
            label="Tgl. Surat Jalan"
            :model-value="header.tanggalSj ? format(new Date(header.tanggalSj), 'dd-MM-yyyy') : '-'"
            readonly
            variant="filled"
            density="compact"
            hide-details
          />
          <v-text-field
            label="No. Permintaan"
            v-model="header.nomorMinta"
            readonly
            variant="filled"
            density="compact"
            hide-details
          />
          <v-text-field
            label="Dari Gudang"
            :model-value="`${header.gudangAsal.kode}${
              header.gudangAsal.nama ? ' - ' + header.gudangAsal.nama : ''
            }`"
            readonly
            variant="filled"
            density="compact"
            hide-details
          />
          <v-textarea
            label="Keterangan"
            v-model="header.keterangan"
            rows="2"
            readonly
            variant="filled"
            density="compact"
            hide-details
          />
        </div>
      </div>

      <!-- Right Column: Scanner & Tabel Penerimaan -->
      <div class="right-column">
        <div class="desktop-form-section d-flex flex-column fill-height kaosan-detail-card">
          <!-- Strip Progres & Ringkasan Qty -->
          <div class="receiving-kpi-bar mb-3">
            <div class="kpi-metrics">
              <div class="kpi-item">
                <span class="kpi-label">SKU Lengkap</span>
                <span class="kpi-val text-grey-darken-4">
                  {{ summary.skuLengkap }} / {{ summary.totalSku }}
                </span>
              </div>
              <div class="kpi-divider" />
              <div class="kpi-item">
                <span class="kpi-label">Total Kirim</span>
                <span class="kpi-val text-grey-darken-4">
                  {{ summary.totalKirim.toLocaleString("id-ID") }} pcs
                </span>
              </div>
              <div class="kpi-divider" />
              <div class="kpi-item">
                <span class="kpi-label">Total Terima</span>
                <span class="kpi-val text-red-darken-3">
                  {{ summary.totalTerima.toLocaleString("id-ID") }} pcs
                </span>
              </div>
              <div class="kpi-divider" />
              <div class="kpi-item">
                <span class="kpi-label">Selisih</span>
                <span
                  class="kpi-val"
                  :class="
                    summary.selisih === 0
                      ? 'text-green-darken-3'
                      : summary.selisih < 0
                      ? 'text-amber-darken-4'
                      : 'text-red-darken-3'
                  "
                >
                  {{ summary.selisih > 0 ? `+${summary.selisih}` : summary.selisih }} pcs
                </span>
              </div>
            </div>

            <div class="kpi-progress-box">
              <div class="d-flex justify-space-between text-caption font-weight-bold mb-1">
                <span class="text-grey-darken-2">Progres Penerimaan</span>
                <span
                  :class="summary.percent === 100 ? 'text-green-darken-3' : 'text-red-darken-3'"
                >
                  {{ summary.percent }}%
                </span>
              </div>
              <v-progress-linear
                :model-value="summary.percent"
                :color="summary.percent === 100 ? 'green-darken-2' : 'red-darken-3'"
                bg-color="red-lighten-4"
                height="7"
                rounded
              />
            </div>
          </div>

          <!-- Bar Scanner & Aksi Cepat -->
          <div class="scanner-toolbar mb-3">
            <div class="scanner-input-group">
              <v-text-field
                ref="scannerInputRef"
                v-model="scannedBarcode"
                placeholder="Scan atau ketik Barcode lalu tekan Enter..."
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

            <!-- Feedback Hasil Scan Terakhir -->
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

            <v-spacer />

            <!-- Filter & Tombol Cepat -->
            <div class="d-flex align-center ga-1 flex-shrink-0">
              <v-btn
                size="x-small"
                :color="showOnlyIncomplete ? 'red-darken-3' : 'grey-darken-2'"
                :variant="showOnlyIncomplete ? 'flat' : 'tonal'"
                prepend-icon="mdi-filter-variant"
                class="text-none font-weight-bold"
                style="height: 28px"
                @click="showOnlyIncomplete = !showOnlyIncomplete"
              >
                Belum Lengkap ({{ summary.skuKurang }})
              </v-btn>

              <template v-if="!isWorkshop">
                <v-btn
                  size="x-small"
                  color="green-darken-3"
                  variant="tonal"
                  prepend-icon="mdi-check-all"
                  class="text-none font-weight-bold"
                  style="height: 28px"
                  @click="fillAllMatchKirim"
                >
                  Samakan Semua
                </v-btn>
                <v-btn
                  size="x-small"
                  color="grey-darken-2"
                  variant="tonal"
                  prepend-icon="mdi-restore"
                  class="text-none font-weight-bold"
                  style="height: 28px"
                  @click="resetAllTerima"
                >
                  Reset 0
                </v-btn>
              </template>
            </div>
          </div>

          <!-- Tabel Item -->
          <v-data-table
            :headers="tableHeaders"
            :items="filteredItems"
            class="desktop-table fill-height-table kaosan-red-table"
            density="compact"
            fixed-header
            :items-per-page="-1"
            hide-default-footer
          >
            <template #no-data>
              <div class="py-8 text-center text-caption text-medium-emphasis">
                <v-icon size="32" color="green-darken-2" class="mb-1"> mdi-check-decagram </v-icon>
                <div class="font-weight-bold text-grey-darken-3">
                  {{
                    showOnlyIncomplete
                      ? "Semua item pada Surat Jalan ini sudah lengkap diterima!"
                      : "Tidak ada daftar barang pada Surat Jalan ini."
                  }}
                </div>
              </div>
            </template>

            <template #item="{ item }">
              <tr :class="getRowTextColor(item)">
                <!-- Status -->
                <td class="text-center">
                  <v-chip
                    v-if="item.jumlahTerima === 0"
                    size="x-small"
                    color="grey"
                    variant="tonal"
                    class="font-weight-bold"
                  >
                    Belum Scan
                  </v-chip>
                  <v-chip
                    v-else-if="item.jumlahTerima < item.jumlahKirim"
                    size="x-small"
                    color="amber-darken-4"
                    variant="tonal"
                    class="font-weight-bold"
                  >
                    Kurang
                  </v-chip>
                  <v-chip
                    v-else-if="item.jumlahTerima > item.jumlahKirim"
                    size="x-small"
                    color="red-darken-3"
                    variant="flat"
                    class="font-weight-bold"
                  >
                    Lebih
                  </v-chip>
                  <v-chip
                    v-else
                    size="x-small"
                    color="green-darken-3"
                    variant="tonal"
                    class="font-weight-bold"
                  >
                    Sesuai
                  </v-chip>
                </td>

                <!-- Kode -->
                <td style="font-family: monospace">{{ item.kode }}</td>

                <!-- Nama -->
                <td>{{ item.nama }}</td>

                <!-- Ukuran -->
                <td class="text-center">
                  <span class="size-badge">{{ item.ukuran }}</span>
                </td>

                <!-- Jumlah Kirim -->
                <td class="text-end font-weight-medium">
                  {{ Number(item.jumlahKirim || 0).toLocaleString("id-ID") }}
                </td>

                <!-- Jumlah Terima -->
                <td class="text-end">
                  <v-text-field
                    v-if="!isWorkshop"
                    :model-value="item.jumlahTerima"
                    type="text"
                    inputmode="numeric"
                    variant="outlined"
                    color="red-darken-3"
                    density="compact"
                    hide-details
                    class="qty-input-field"
                    @focus="moveCursorToEnd"
                    @click="moveCursorToEnd"
                    @update:model-value="(val) => onQtyTerimaChange(item, val)"
                  />
                  <span
                    v-else
                    class="font-weight-black"
                    :class="
                      item.jumlahTerima >= item.jumlahKirim
                        ? 'text-green-darken-3'
                        : item.jumlahTerima > 0
                        ? 'text-amber-darken-4'
                        : 'text-grey'
                    "
                  >
                    {{ item.jumlahTerima }} / {{ item.jumlahKirim }}
                  </span>
                </td>

                <!-- Selisih -->
                <td class="text-end font-weight-bold">
                  <span
                    :class="
                      item.jumlahTerima - item.jumlahKirim === 0
                        ? 'text-green-darken-3'
                        : item.jumlahTerima - item.jumlahKirim < 0
                        ? 'text-amber-darken-4'
                        : 'text-red-darken-3'
                    "
                  >
                    {{
                      item.jumlahTerima - item.jumlahKirim > 0
                        ? `+${item.jumlahTerima - item.jumlahKirim}`
                        : item.jumlahTerima - item.jumlahKirim
                    }}
                  </span>
                </td>

                <!-- Barcode -->
                <td style="font-family: monospace" class="text-grey-darken-2">
                  {{ item.barcode }}
                </td>
              </tr>
            </template>

            <!-- Sticky Footer Grand Total -->
            <template #[`body.append`]>
              <tr v-if="items.length > 0" class="qty-footer-row">
                <td colspan="4" class="text-end font-weight-bold text-red-darken-4">
                  TOTAL ({{ summary.totalSku }} SKU):
                </td>
                <td class="text-end font-weight-black text-grey-darken-4">
                  {{ summary.totalKirim.toLocaleString("id-ID") }}
                </td>
                <td class="text-end font-weight-black text-red-darken-3">
                  {{ summary.totalTerima.toLocaleString("id-ID") }}
                </td>
                <td class="text-end font-weight-black text-grey-darken-4">
                  {{ summary.selisih > 0 ? `+${summary.selisih}` : summary.selisih }}
                </td>
                <td></td>
              </tr>
            </template>
          </v-data-table>
        </div>
      </div>
    </div>

    <!-- Dialog Konfirmasi -->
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
            Batal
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

/* Receiving KPI Strip */
.receiving-kpi-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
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

.kpi-progress-box {
  min-width: 180px;
  flex: 0 1 240px;
}

/* Scanner Toolbar */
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
  max-width: 340px;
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
  max-width: 110px;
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
