<script setup lang="ts">
import { ref, reactive, onMounted, computed, watch, nextTick } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import { useUiStore } from "@/stores/uiStore";
import { useUnsavedChanges } from "@/composables/useUnsavedChanges";
import api from "@/services/api";
import { format, parseISO } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import ProductSidePanel from "@/components/panel/ProductSidePanel.vue";
import type { ProductPanelSelection } from "@/components/panel/ProductSidePanel.vue";
import StickerSearchModal from "@/components/lookup/StickerSearchModal.vue";
import type { AxiosError } from "axios";
import axios from "axios";
import type { DataTableHeader } from "vuetify";

// --- Tipe Data ---
interface Header {
  nomor: string;
  tanggal: string;
  approved: string | null;
  cabang_kode?: string;
}

interface Item {
  id: number;
  kode: string;
  barcode: string;
  nama: string;
  ukuran: string;
  stok: number;
  jumlah: number;
  harga: number; // Harga/Pcs
  hargaDtf: number; // Harga + Total Stiker
  jenis: string;
  ket: string;
  diskon: number;
  hargabaru: number;
  kodebaru: string;
  imageUrl: string | null;
  fileObject?: File | null;
}

interface BackendItem {
  kode: string;
  barcode: string;
  ukuran: string;
  jumlah: number;
  harga: number;
  jenis: string;
  ket: string;
  hpp: number;
  nama: string;
  stok: number;
  kodebaru: string;
  diskon: number;
  hargabaru: number;
  pcd_gambar_url: string | null;
}

interface StickerItem {
  id: number;
  kode: string; // Kode item kaos parent
  kodes: string; // Kode stiker
  barcode: string;
  nama: string;
  ukuran: string;
  stok: number;
  jumlah: number;
  harga: number;
}

interface ProductDetail {
  kode: string;
  barcode: string;
  nama: string;
  ukuran: string;
  stok: number;
  harga: number;
  hpp: number;
}

interface StickerResponse {
  pcs_kode: string;
  pcs_kodes: string;
  barcode: string;
  nama: string;
  pcs_ukuran: string;
  stok: number;
  pcs_jumlah: number;
  harga: number;
}

interface StickerLookupResult {
  kode: string;
  barcode: string;
  nama: string;
  ukuran: string;
  stok: number;
  harga: number;
}

interface JenisOption {
  label: string;
  value: string;
}

// --- Inisialisasi & State ---
const router = useRouter();
const route = useRoute();
const toast = useToast();
const authStore = useAuthStore();
const uiStore = useUiStore();
const { markAsSaved } = useUnsavedChanges();
const MENU_ID = "33";

const isEditMode = computed(() => !!route.params.nomor);
const pageTitle = computed(() =>
  isEditMode.value ? "Ubah Pengajuan Barcode" : "Buat Pengajuan Barcode"
);
const hasApprovalRights = computed(() => authStore.user?.canApprovePrice);
const canView = computed(() => authStore.can(MENU_ID, "view"));
const canInsert = computed(() => authStore.can(MENU_ID, "insert"));
const canEdit = computed(() => authStore.can(MENU_ID, "edit"));
const canSave = computed(() => (isEditMode.value ? canEdit.value : canInsert.value));
const canApprove = computed(() => authStore.user?.canApprovePrice || false);

const header = reactive<Header>({
  nomor: "",
  tanggal: format(new Date(), "yyyy-MM-dd"),
  approved: null,
});

const items = ref<Item[]>([]);
const stickers = ref<StickerItem[]>([]);
const jenisRejectOptions = ref<JenisOption[]>([]);
const isLoading = ref(true);
const isSaving = ref(false);
const isApproved = ref(false);

const dialogs = reactive({ stickerSearch: false, confirm: false });
const isProductPanelVisible = ref(false);
const activeRowIndex = ref(0);
const dialogConfirm = reactive({ show: false, title: "", text: "", onConfirm: () => {} });

const formatRupiah = (value: number) => {
  return new Intl.NumberFormat("id-ID").format(Math.round(value || 0));
};

const selectedKaosItem = ref<Item[]>([]);
const isUploading = reactive<Record<number, boolean>>({});
const fileInputRef = ref<HTMLInputElement | null>(null);
const activeUploadItem = ref<Item | null>(null);

const dialogPrintSuccess = reactive({
  show: false,
  nomor: "",
  onConfirm: () => {},
  onCancel: () => {},
});

const previewDialog = reactive({
  show: false,
  url: "",
});

// --- Ringkasan Computed ---
const validItems = computed(() => items.value.filter((i) => i.kode && i.kode.trim() !== ""));
const validStickers = computed(() =>
  stickers.value.filter((s) => s.kodes && s.kodes.trim() !== "")
);

const summary = computed(() => {
  let totalQtyKaos = 0;
  let totalNilaiDtf = 0;
  let totalNilaiBaru = 0;

  for (const item of validItems.value) {
    totalQtyKaos += Number(item.jumlah) || 0;
    totalNilaiDtf += Number(item.hargaDtf) || 0;
    totalNilaiBaru +=
      Number(item.hargabaru) > 0 ? Number(item.hargabaru) : Number(item.hargaDtf) || 0;
  }

  const totalQtyStiker = validStickers.value.reduce((acc, s) => acc + (Number(s.jumlah) || 0), 0);

  return {
    skuKaos: validItems.value.length,
    qtyKaos: totalQtyKaos,
    qtyStiker: totalQtyStiker,
    nilaiDtf: totalNilaiDtf,
    nilaiBaru: totalNilaiBaru,
  };
});

// --- Konfigurasi Tabel (10.1 Header Kapital, 10.5.4 Lebar Kode Cukup) ---
const itemsHeaders = computed<DataTableHeader[]>(() => [
  { title: "KODE KAOS", key: "kode", width: "165px" },
  { title: "NAMA BARANG", key: "nama", width: "240px" },
  { title: "SIZE", key: "ukuran", align: "center", width: "64px" },
  { title: "GAMBAR", key: "image", align: "center", width: "92px", sortable: false },
  ...(!hasApprovalRights.value
    ? [{ title: "STOK", key: "stok", align: "end" as const, width: "70px" }]
    : []),
  { title: "JUMLAH", key: "jumlah", align: "end", width: "80px" },
  { title: "HARGA/PCS", key: "harga", align: "end", width: "96px" },
  { title: "HARGA DTF", key: "hargaDtf", align: "end", width: "100px" },
  { title: "JENIS", key: "jenis", width: "130px" },
  { title: "KETERANGAN", key: "ket", width: "140px" },
  ...(hasApprovalRights.value
    ? [
        { title: "DISKON %", key: "diskon", align: "end" as const, width: "82px" },
        { title: "HARGA BARU", key: "hargabaru", align: "end" as const, width: "104px" },
        { title: "BARCODE BARU", key: "kodebaru", width: "125px" },
      ]
    : []),
  { title: "AKSI", key: "actions", align: "center", sortable: false, width: "48px" },
]);

const stickersHeaders = computed<DataTableHeader[]>(() => [
  { title: "KODE KAOS INDUK", key: "kode", width: "165px" },
  { title: "KODE STIKER", key: "kodes", width: "165px" },
  { title: "NAMA STIKER", key: "nama", width: "250px" },
  { title: "SIZE", key: "ukuran", align: "center", width: "68px" },
  ...(!hasApprovalRights.value
    ? [{ title: "STOK", key: "stok", align: "end" as const, width: "72px" }]
    : []),
  { title: "JUMLAH", key: "jumlah", align: "end", width: "82px" },
  { title: "HARGA", key: "harga", align: "end", width: "96px" },
  { title: "AKSI", key: "actions", align: "center", sortable: false, width: "48px" },
]);

// Helper URL origin backend
let backendOrigin = "";
try {
  if (
    api.defaults.baseURL &&
    (api.defaults.baseURL.startsWith("http://") || api.defaults.baseURL.startsWith("https://"))
  ) {
    backendOrigin = new URL(api.defaults.baseURL).origin;
  } else {
    backendOrigin = window.location.origin;
  }
} catch (e) {
  console.warn("Gagal mem-parse baseURL API, menggunakan location.origin sebagai fallback.", e);
  backendOrigin = window.location.origin;
}

// --- Helper Pewarnaan Baris (getRowTextColor) & Input ---
const isItemOverStock = (item: Item) => {
  return (
    Boolean(item.kode) &&
    !hasApprovalRights.value &&
    Number(item.jumlah || 0) > Number(item.stok || 0)
  );
};

const getRowTextColor = (item: Item) => {
  if (!item.kode) return "";
  if (isItemOverStock(item)) return "row-warning-amber";
  return "";
};

const moveCursorToEnd = (event: Event) => {
  const target = event.target as HTMLInputElement | null;
  if (!target) return;
  requestAnimationFrame(() => {
    const len = target.value.length;
    target.setSelectionRange(len, len);
  });
};

const genLocalId = () => -(Date.now() + Math.floor(Math.random() * 100000));

// --- Methods ---
const addNewRow = () => {
  const last = items.value[items.value.length - 1];
  if (!last || last.kode) {
    items.value.push({
      id: genLocalId(),
      kode: "",
      nama: "",
      ukuran: "",
      stok: 0,
      jumlah: 1,
      harga: 0,
      hargaDtf: 0,
      jenis: "",
      ket: "",
      barcode: "",
      diskon: 0,
      hargabaru: 0,
      kodebaru: "",
      imageUrl: null,
      fileObject: null,
    });
  }
};

const addNewStickerRow = () => {
  const parentKode = selectedKaosItem.value[0]?.kode;
  if (!parentKode) {
    toast.error("Pilih satu baris item kaos di tabel atas terlebih dahulu.");
    return;
  }

  const lastSticker = stickers.value[stickers.value.length - 1];
  if (!lastSticker || lastSticker.kodes) {
    stickers.value.push({
      id: genLocalId(),
      kode: parentKode,
      kodes: "",
      nama: "",
      ukuran: "",
      stok: 0,
      jumlah: 1,
      harga: 0,
      barcode: "",
    });
  }
};

const removeRow = (id: number) => {
  const removed = items.value.find((i) => i.id === id);
  items.value = items.value.filter((i) => i.id !== id);
  if (removed?.kode) {
    selectedKaosItem.value = selectedKaosItem.value.filter((s) => s.id !== id);
  }
  if (items.value.length === 0) addNewRow();
};

const removeStickerRow = (id: number) => {
  stickers.value = stickers.value.filter((s) => s.id !== id);
};

const openProductSearch = (index: number) => {
  if (isApproved.value || !canSave.value) return;
  activeRowIndex.value = index;
  isProductPanelVisible.value = true;
};

const calculateHargaDtf = () => {
  items.value.forEach((item) => {
    if (!item.kode) return;
    const totalStickerPrice = stickers.value
      .filter((sticker) => sticker.kode === item.kode)
      .reduce((sum, sticker) => sum + sticker.harga * sticker.jumlah, 0);
    item.hargaDtf = item.harga * item.jumlah + totalStickerPrice;
  });
};

const onPanelProductsAdded = async (selections: ProductPanelSelection[]) => {
  const productsToAdd = selections.filter(
    (p) => !items.value.some((item) => item.kode === p.kode && item.ukuran === p.ukuran)
  );

  if (productsToAdd.length === 0 && selections.length > 0) {
    return toast.info("Semua produk yang dipilih sudah ada di daftar.");
  }

  try {
    const detailPromises = productsToAdd.map((p) =>
      api.get<ProductDetail>("/pengajuan-barcode-form/lookup/product-details", {
        params: { kode: p.kode, ukuran: p.ukuran, gudang: authStore.user?.cabang },
      })
    );

    const responses = await Promise.all(detailPromises);

    const newItems: Item[] = responses.map((res, idx) => ({
      id: -(Date.now() + idx + 1),
      kode: res.data.kode,
      barcode: res.data.barcode,
      nama: res.data.nama,
      ukuran: res.data.ukuran,
      stok: res.data.stok,
      harga: res.data.harga,
      hargaDtf: 0,
      jenis: "",
      ket: "",
      jumlah: 1,
      diskon: 0,
      hargabaru: 0,
      kodebaru: "",
      imageUrl: null,
      fileObject: null,
    }));

    const emptyIdx = items.value.findIndex((item) => !item.kode);
    if (emptyIdx !== -1) {
      items.value.splice(emptyIdx, 1, ...newItems);
    } else {
      items.value.push(...newItems);
    }
    addNewRow();
  } catch (error) {
    toast.error("Gagal memuat detail produk.");
    console.error(error);
  }
};

const showConfirmation = (title: string, text: string, onConfirm: () => void) => {
  dialogConfirm.title = title;
  dialogConfirm.text = text;
  dialogConfirm.onConfirm = onConfirm;
  dialogConfirm.show = true;
};

const closeForm = () => router.push({ name: "PengajuanBarcode" });
const handleCancel = () => {
  showConfirmation("Konfirmasi Batal", "Batalkan semua perubahan dan kosongkan form?", resetForm);
};
const handleClose = () => showConfirmation("Konfirmasi Tutup", "Tutup form?", closeForm);

const handleDiskonChange = (item: Item) => {
  if (!item.kode) return;

  const baseHarga = Number(item.hargaDtf) || 0;
  const diskonPersen = Number(item.diskon) || 0;

  if (diskonPersen > 0) {
    item.hargabaru = Math.round(baseHarga - (diskonPersen / 100) * baseHarga);
    if (canApprove.value) {
      isApproved.value = true;
    }
  } else {
    item.hargabaru = 0;
  }
};

const handleHargaBaruChange = (item: Item) => {
  if (!item.kode || !item.hargabaru) return;
  item.diskon = 0;
  if (canApprove.value) isApproved.value = true;
};

const save = () => {
  if (!canSave.value) {
    toast.error("Anda tidak memiliki izin untuk menyimpan data ini.");
    return;
  }
  if (!isEditMode.value && new Date(header.tanggal) < new Date(format(new Date(), "yyyy-MM-dd"))) {
    return toast.error("Tanggal tidak boleh mundur dari hari ini.");
  }

  const currentValidItems = items.value.filter((i) => i.kode);
  if (currentValidItems.length === 0) return toast.error("Detail item harus diisi.");

  for (const item of currentValidItems) {
    if (!item.jumlah || item.jumlah <= 0)
      return toast.error(`Jumlah untuk item '${item.nama}' harus diisi.`);
    if (!item.harga || item.harga <= 0)
      return toast.error(`Harga untuk item '${item.nama}' harus diisi.`);
    if (!item.jenis) return toast.error(`Jenis untuk item '${item.nama}' harus diisi.`);
    if (item.jumlah > item.stok && !hasApprovalRights.value)
      return toast.error(`Jumlah untuk '${item.nama}' tidak boleh melebihi stok.`);
  }

  if (isApproved.value) {
    const itemBelumDiskon = currentValidItems.find(
      (item) => (Number(item.diskon) || 0) <= 0 && (Number(item.hargabaru) || 0) <= 0
    );
    if (itemBelumDiskon) {
      return toast.error(
        `Item '${itemBelumDiskon.nama}' (${itemBelumDiskon.ukuran}) belum diisi Diskon % atau Harga Baru. Wajib diisi sebelum Approve.`
      );
    }
  }

  showConfirmation(
    "Konfirmasi Simpan Pengajuan",
    `Simpan pengajuan barcode dengan ${currentValidItems.length} item kaos?`,
    executeSave
  );
};

const executeSave = async () => {
  if (!canSave.value) {
    toast.error("Anda tidak memiliki izin untuk menyimpan data ini.");
    isSaving.value = false;
    return;
  }
  if (isApproved.value) {
    const currentValidItems = items.value.filter((i) => i.kode);
    const itemBelumDiskon = currentValidItems.find(
      (item) => (Number(item.diskon) || 0) <= 0 && (Number(item.hargabaru) || 0) <= 0
    );
    if (itemBelumDiskon) {
      toast.error(`Item '${itemBelumDiskon.nama}' belum diisi Diskon % atau Harga Baru.`);
      isSaving.value = false;
      return;
    }
  }
  isSaving.value = true;
  let savedNomor = isEditMode.value ? header.nomor : "";
  try {
    const payload = {
      header: {
        nomor: header.nomor,
        tanggal: header.tanggal,
        approved: header.approved,
        cabang_kode: header.cabang_kode,
      },
      items: items.value.filter((i) => i.kode),
      stickers: stickers.value.filter((s) => s.kodes),
      isNew: !isEditMode.value,
      isApproved: isApproved.value,
    };
    const response = await api.post("/pengajuan-barcode-form/save", payload);
    toast.success(response.data.message);

    markAsSaved();

    if (!isEditMode.value) {
      savedNomor = response.data.nomor;
    }

    // --- STEP 2: Upload Gambar yang Tertunda ---
    const itemsWithFiles = items.value.filter((item) => item.fileObject);

    if (itemsWithFiles.length > 0) {
      toast.info(`Mengunggah ${itemsWithFiles.length} gambar...`);

      for (const item of itemsWithFiles) {
        if (!item.fileObject) continue;

        isUploading[item.id] = true;
        const formData = new FormData();
        formData.append("image", item.fileObject);
        formData.append("nomor", savedNomor);
        formData.append("kode", item.kode);
        formData.append("ukuran", item.ukuran);

        try {
          await api.post("/pengajuan-barcode-form/upload-item-image", formData, {
            headers: { "Content-Type": "multipart/form-data" },
          });
          item.fileObject = null;
        } catch (err: unknown) {
          const error = err as AxiosError<{ message?: string }>;
          toast.error(
            error.response?.data?.message ||
              `Gagal upload gambar untuk ${item.nama} (${item.ukuran}).`
          );
        } finally {
          isUploading[item.id] = false;
        }
      }
    }

    dialogPrintSuccess.nomor = savedNomor;
    dialogPrintSuccess.show = true;

    dialogPrintSuccess.onConfirm = () => {
      const url = router.resolve({
        name: "CetakBarcodeBaruA4",
        params: { nomor: savedNomor },
      }).href;
      window.open(url, "_blank");

      dialogPrintSuccess.show = false;
      router.push({ name: "PengajuanBarcode" });
    };

    dialogPrintSuccess.onCancel = () => {
      dialogPrintSuccess.show = false;
      router.push({ name: "PengajuanBarcode" });
    };
  } catch (error) {
    const err = error as AxiosError<{ message?: string }>;
    toast.error(err.response?.data?.message || err.message || "Gagal menyimpan data.");
  } finally {
    isSaving.value = false;
    items.value.forEach((item) => {
      if (item.fileObject && item.imageUrl && item.imageUrl.startsWith("blob:")) {
        URL.revokeObjectURL(item.imageUrl);
      }
    });
  }
};

const loadDataForEdit = async (nomor: string) => {
  isLoading.value = true;
  try {
    const response = await api.get(`/pengajuan-barcode-form/${nomor}`);
    const data = response.data;

    header.nomor = data.header.nomor || "";
    header.tanggal = format(parseISO(data.header.tanggal), "yyyy-MM-dd");
    header.approved = data.header.approved || null;
    header.cabang_kode = data.header.cabang_kode;
    isApproved.value = !!data.header.approved;

    items.value = data.items.map((item: BackendItem, idx: number) => ({
      ...item,
      id: idx + 1,
      hargaDtf: 0,
      fileObject: null,
      stok: Number(item.stok || 0),
      jumlah: Number(item.jumlah || 0),
      harga: Number(item.harga || 0),
      diskon: Number(item.diskon || 0),
      hargabaru: Number(item.hargabaru || 0),
      imageUrl: item.pcd_gambar_url || null,
    }));

    stickers.value = data.stickers.map((item: StickerResponse, idx: number) => ({
      id: idx + 1,
      kode: item.pcs_kode,
      kodes: item.pcs_kodes,
      barcode: item.barcode,
      nama: item.nama,
      ukuran: item.pcs_ukuran,
      stok: Number(item.stok || 0),
      jumlah: Number(item.pcs_jumlah || 0),
      harga: Number(item.harga || 0),
    }));

    calculateHargaDtf();
    toast.success(`Data ${nomor} berhasil dimuat.`);

    await nextTick();
    markAsSaved();
  } catch (error) {
    const err = error as AxiosError<{ message?: string }>;
    const message = err.response?.data?.message || "Gagal memuat data.";
    toast.error(message);
    router.back();
  } finally {
    addNewRow();
    if (selectedKaosItem.value.length > 0) {
      addNewStickerRow();
    }
    isLoading.value = false;
  }
};

const triggerFileUpload = (item: Item) => {
  if (!item.kode || isUploading[item.id]) return;
  activeUploadItem.value = item;
  fileInputRef.value?.click();
};

const getFullImageUrl = (url: string | null) => {
  if (!url) return "";
  if (url.startsWith("http") || url.startsWith("blob:")) {
    return url;
  }
  return `${backendOrigin}${url}`;
};

const openImage = (url: string | null) => {
  if (url) {
    previewDialog.url = getFullImageUrl(url);
    previewDialog.show = true;
  }
};

const onFileSelect = (event: Event) => {
  const target = event.target as HTMLInputElement;
  const file = target.files?.[0];
  const item = activeUploadItem.value;

  if (!file || !item) {
    if (target) target.value = "";
    return;
  }

  item.fileObject = file;

  if (item.imageUrl && item.imageUrl.startsWith("blob:")) {
    URL.revokeObjectURL(item.imageUrl);
  }
  item.imageUrl = URL.createObjectURL(file);

  activeUploadItem.value = null;
  if (target) target.value = "";
};

const resetForm = () => {
  Object.assign(header, { nomor: "", tanggal: format(new Date(), "yyyy-MM-dd"), approved: null });
  isApproved.value = false;
  items.value = [];
  stickers.value = [];
  selectedKaosItem.value = [];
  addNewRow();
  markAsSaved();
  toast.info("Form telah dibersihkan.");
};

const openStickerSearch = (index: number) => {
  if (selectedKaosItem.value.length === 0) {
    return toast.error("Pilih satu baris item kaos di tabel atas untuk menambahkan stiker.");
  }
  activeRowIndex.value = index;
  dialogs.stickerSearch = true;
};

const onStickersSelected = (selectedSticker: StickerLookupResult) => {
  dialogs.stickerSearch = false;
  if (!selectedSticker) return;

  const parentItem = selectedKaosItem.value[0];
  if (!parentItem || !parentItem.kode) {
    return toast.error("Kesalahan: Tidak ada item kaos induk yang dipilih.");
  }

  const stickerKodeBaru = selectedSticker.kode;

  const isDuplicate = stickers.value.some(
    (s: StickerItem) =>
      s.kodes === stickerKodeBaru &&
      s.ukuran === selectedSticker.ukuran &&
      s.kode === parentItem.kode
  );

  if (isDuplicate) {
    return toast.error("Stiker ini sudah ditambahkan untuk item kaos tersebut.");
  }

  const targetItem = stickers.value[activeRowIndex.value];
  if (!targetItem) return;

  targetItem.kode = parentItem.kode;
  targetItem.kodes = stickerKodeBaru;
  targetItem.nama = selectedSticker.nama;
  targetItem.barcode = selectedSticker.barcode;
  targetItem.ukuran = selectedSticker.ukuran;
  targetItem.stok = Number(selectedSticker.stok || 0);
  targetItem.harga = Number(selectedSticker.harga || 0);
  targetItem.jumlah = 1;
};

const handleKodeKeydown = (e: KeyboardEvent, index: number) => {
  if (isApproved.value || !canSave.value) {
    return;
  }

  if (e.key === "F1" || e.key === "F2") {
    e.preventDefault();
    openProductSearch(index);
  }
};

watch([items, stickers], calculateHargaDtf, { deep: true });

// --- WATCHERS (UNSAVED CHANGES) ---
watch(
  [items, stickers],
  () => {
    if (isLoading.value || isSaving.value) return;
    const hasItems = items.value.some((i) => i.kode !== "");
    const hasStickers = stickers.value.some((s) => s.kodes !== "");
    uiStore.setUnsavedChanges(hasItems || hasStickers);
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
  try {
    const response = await api.get("/pengajuan-barcode-form/lookup/jenis-reject");
    jenisRejectOptions.value = response.data;
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response) {
      toast.error(err.response.data?.message || "Gagal memuat opsi Jenis.");
    } else {
      toast.error("Gagal memuat opsi Jenis.");
    }
  }

  const nomor = route.params.nomor as string;
  if (isEditMode.value && nomor) {
    await loadDataForEdit(nomor);
  } else {
    addNewRow();
    isLoading.value = false;
  }
});
</script>

<template>
  <PageLayout :title="pageTitle" desktop-mode icon="mdi-barcode-scan">
    <template #header-actions>
      <v-btn
        v-if="canSave && !isApproved"
        size="small"
        prepend-icon="mdi-magnify"
        class="btn-header-action"
        @click="openProductSearch(activeRowIndex)"
      >
        Cari Produk
      </v-btn>
      <v-btn
        v-if="canSave"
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
      <!-- Kolom Kiri: Informasi Dokumen & Status Approval -->
      <div class="left-column">
        <div class="desktop-form-section header-section panel-card">
          <div class="panel-heading">
            <span>Dokumen Pengajuan</span>
            <v-chip
              size="x-small"
              :color="isApproved ? 'success' : 'orange-darken-4'"
              variant="tonal"
              class="font-weight-bold"
            >
              {{ isApproved ? "Approved" : "Draft / Menunggu" }}
            </v-chip>
          </div>

          <!-- Blok Info Baca-Saja (10.5) -->
          <div class="kv-grid mb-3">
            <div class="kv-box">
              <span class="kv-label">No. Pengajuan</span>
              <span class="kv-value doc-number">
                {{ header.nomor || "Otomatis saat simpan" }}
              </span>
            </div>
            <div class="kv-box">
              <span class="kv-label">Cabang / Gudang</span>
              <span class="kv-value">
                {{ authStore.user?.cabang }} — {{ authStore.user?.cabangNama }}
              </span>
            </div>
          </div>

          <!-- Field Tanggal -->
          <v-text-field
            v-model="header.tanggal"
            label="Tanggal Pengajuan"
            type="date"
            variant="outlined"
            density="compact"
            hide-details
            class="form-field"
            :class="{ 'is-locked': !canSave || isApproved }"
            :readonly="!canSave || isApproved"
          />

          <!-- Approval Box (khusus user hak approve) -->
          <div v-if="hasApprovalRights" class="approval-box mt-3">
            <v-checkbox
              v-model="isApproved"
              :label="`Approved oleh: ${authStore.user?.kode}`"
              color="red-darken-4"
              hide-details
              density="compact"
              :readonly="!canApprove"
            />
          </div>

          <!-- Indikator Kaos Induk Terpilih untuk Stiker -->
          <div class="parent-kaos-card mt-3">
            <div class="parent-card-title">Kaos Induk Terpilih (Stiker)</div>
            <template v-if="selectedKaosItem.length > 0 && selectedKaosItem[0]?.kode">
              <div class="parent-code">{{ selectedKaosItem[0].kode }}</div>
              <div class="parent-name">
                {{ selectedKaosItem[0].nama }} ({{ selectedKaosItem[0].ukuran }})
              </div>
            </template>
            <div v-else class="parent-empty">
              Centang 1 baris item kaos di tabel atas sebelum menambah stiker tambahan.
            </div>
          </div>
        </div>
      </div>

      <!-- Kolom Kanan: Tabel Item Kaos, Tabel Stiker & Bar Total -->
      <div class="right-column">
        <!-- Tabel 1: Detail Item Pengajuan -->
        <div class="desktop-form-section table-panel panel-kaos">
          <div class="table-panel-header">
            <span class="table-panel-title">Detail Item Pengajuan</span>
            <div class="d-flex align-center ga-2">
              <v-btn
                v-if="canSave && !isApproved"
                size="x-small"
                prepend-icon="mdi-magnify"
                class="btn-header-action"
                @click="openProductSearch(activeRowIndex)"
              >
                Cari Produk
              </v-btn>
              <v-btn
                v-if="canSave && !isApproved"
                size="x-small"
                prepend-icon="mdi-plus"
                class="btn-header-action"
                @click="addNewRow"
              >
                Tambah Baris
              </v-btn>
              <v-btn
                size="x-small"
                prepend-icon="mdi-sticker-plus-outline"
                class="btn-header-action"
                :disabled="
                  selectedKaosItem.length === 0 ||
                  !selectedKaosItem[0]?.kode ||
                  isApproved ||
                  !canSave
                "
                @click="addNewStickerRow"
              >
                Tambah Stiker
              </v-btn>
            </div>
          </div>

          <div class="table-wrapper-scroll">
            <v-data-table
              v-model="selectedKaosItem"
              :headers="itemsHeaders"
              :items="items"
              :loading="isLoading"
              density="compact"
              class="desktop-table detail-table-grid"
              fixed-header
              :items-per-page="-1"
              hide-default-footer
              show-select
              select-strategy="single"
              return-object
            >
              <template #item="{ item, index, internalItem, toggleSelect, isSelected }">
                <tr :class="getRowTextColor(item)">
                  <td class="text-center" style="width: 36px">
                    <v-checkbox-btn
                      :model-value="isSelected(internalItem)"
                      :disabled="!item.kode"
                      density="compact"
                      color="red-darken-4"
                      @click.stop="toggleSelect(internalItem)"
                    />
                  </td>

                  <td>
                    <v-text-field
                      v-model="item.kode"
                      variant="underlined"
                      density="compact"
                      hide-details
                      placeholder="F1 / Cari..."
                      class="cell-input"
                      :append-inner-icon="isApproved || !canSave ? undefined : 'mdi-magnify'"
                      :readonly="isApproved || !canSave"
                      @click:append-inner="openProductSearch(index)"
                      @keydown="handleKodeKeydown($event, index)"
                    />
                  </td>

                  <td>{{ item.nama }}</td>

                  <td class="text-center">
                    <span v-if="item.ukuran" class="size-tag">{{ item.ukuran }}</span>
                  </td>

                  <td class="text-center">
                    <div v-if="item.imageUrl" class="d-flex justify-center py-1">
                      <v-img
                        :src="getFullImageUrl(item.imageUrl)"
                        height="34"
                        width="34"
                        aspect-ratio="1"
                        cover
                        class="rounded thumb-img"
                        title="Klik untuk memperbesar gambar"
                        @click="openImage(item.imageUrl)"
                      />
                    </div>
                    <v-btn
                      v-else-if="item.kode"
                      size="x-small"
                      prepend-icon="mdi-camera"
                      class="btn-header-action"
                      :loading="isUploading[item.id]"
                      :disabled="!item.kode || isUploading[item.id] || isApproved || !canSave"
                      @click="triggerFileUpload(item)"
                    >
                      Upload
                    </v-btn>
                  </td>

                  <td v-if="!hasApprovalRights" class="text-end tabular-num">
                    {{ item.kode ? Number(item.stok || 0).toLocaleString("id-ID") : "" }}
                  </td>

                  <td class="text-end">
                    <v-text-field
                      v-if="item.kode"
                      v-model.number="item.jumlah"
                      type="number"
                      variant="underlined"
                      density="compact"
                      hide-details
                      class="cell-input cell-input-num"
                      :readonly="hasApprovalRights || isApproved || !canSave"
                      @focus="moveCursorToEnd"
                      @click="moveCursorToEnd"
                    />
                  </td>

                  <td class="text-end">
                    <v-text-field
                      v-if="item.kode"
                      v-model.number="item.harga"
                      type="number"
                      variant="underlined"
                      density="compact"
                      hide-details
                      class="cell-input cell-input-num"
                      :readonly="hasApprovalRights || isApproved || !canSave"
                      @focus="moveCursorToEnd"
                      @click="moveCursorToEnd"
                    />
                  </td>

                  <td class="text-end tabular-num font-weight-bold">
                    {{ item.kode ? formatRupiah(item.hargaDtf) : "" }}
                  </td>

                  <td>
                    <v-select
                      v-if="item.kode"
                      v-model="item.jenis"
                      :items="jenisRejectOptions"
                      item-title="label"
                      item-value="value"
                      variant="underlined"
                      density="compact"
                      hide-details
                      placeholder="Pilih..."
                      class="cell-input"
                      :readonly="hasApprovalRights || isApproved || !canSave"
                    />
                  </td>

                  <td>
                    <v-text-field
                      v-if="item.kode"
                      v-model="item.ket"
                      variant="underlined"
                      density="compact"
                      hide-details
                      placeholder="Catatan..."
                      class="cell-input"
                      :readonly="hasApprovalRights || isApproved || !canSave"
                    />
                  </td>

                  <template v-if="hasApprovalRights">
                    <td class="text-end">
                      <v-text-field
                        v-if="item.kode"
                        v-model.number="item.diskon"
                        type="number"
                        variant="underlined"
                        density="compact"
                        hide-details
                        class="cell-input cell-input-num"
                        :readonly="!canApprove"
                        @focus="moveCursorToEnd"
                        @click="moveCursorToEnd"
                        @update:model-value="handleDiskonChange(item)"
                      />
                    </td>
                    <td class="text-end">
                      <v-text-field
                        v-if="item.kode"
                        v-model.number="item.hargabaru"
                        type="number"
                        variant="underlined"
                        density="compact"
                        hide-details
                        class="cell-input cell-input-num"
                        :readonly="!canApprove"
                        @focus="moveCursorToEnd"
                        @click="moveCursorToEnd"
                        @update:model-value="handleHargaBaruChange(item)"
                      />
                    </td>
                    <td class="tabular-num text-medium-emphasis">
                      {{ item.kodebaru }}
                    </td>
                  </template>

                  <td class="text-center">
                    <v-btn
                      v-if="item.kode && !isApproved && canSave"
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
        </div>

        <!-- Tabel 2: Detail Stiker Tambahan -->
        <div class="desktop-form-section table-panel panel-sticker">
          <div class="table-panel-header">
            <span class="table-panel-title">Detail Stiker Tambahan</span>
            <v-btn
              size="x-small"
              prepend-icon="mdi-plus"
              class="btn-header-action"
              :disabled="
                selectedKaosItem.length === 0 ||
                !selectedKaosItem[0]?.kode ||
                isApproved ||
                !canSave
              "
              @click="addNewStickerRow"
            >
              Tambah Stiker
            </v-btn>
          </div>

          <div class="table-wrapper-scroll">
            <v-data-table
              :headers="stickersHeaders"
              :items="stickers"
              density="compact"
              class="desktop-table detail-table-grid"
              fixed-header
              :items-per-page="-1"
              hide-default-footer
            >
              <template #item="{ item, index }">
                <tr>
                  <td class="tabular-num font-weight-bold">{{ item.kode }}</td>

                  <td>
                    <v-text-field
                      v-model="item.kodes"
                      variant="underlined"
                      density="compact"
                      hide-details
                      placeholder="F1 / Cari stiker..."
                      class="cell-input"
                      :append-inner-icon="
                        hasApprovalRights || isApproved ? undefined : 'mdi-magnify'
                      "
                      :readonly="hasApprovalRights || isApproved"
                      @click:append-inner="openStickerSearch(index)"
                      @keydown.f1.prevent="openStickerSearch(index)"
                    />
                  </td>

                  <td>{{ item.nama }}</td>

                  <td class="text-center">
                    <span v-if="item.ukuran" class="size-tag">{{ item.ukuran }}</span>
                  </td>

                  <td v-if="!hasApprovalRights" class="text-end tabular-num">
                    {{ item.kodes ? Number(item.stok || 0).toLocaleString("id-ID") : "" }}
                  </td>

                  <td class="text-end">
                    <v-text-field
                      v-if="item.kodes"
                      v-model.number="item.jumlah"
                      type="number"
                      variant="underlined"
                      density="compact"
                      hide-details
                      class="cell-input cell-input-num"
                      :readonly="hasApprovalRights || isApproved"
                      @focus="moveCursorToEnd"
                      @click="moveCursorToEnd"
                    />
                  </td>

                  <td class="text-end tabular-num">
                    {{ item.kodes ? formatRupiah(item.harga) : "" }}
                  </td>

                  <td class="text-center">
                    <v-btn
                      v-if="item.kodes && !isApproved && canSave"
                      icon="mdi-delete-outline"
                      size="x-small"
                      variant="text"
                      color="red-darken-4"
                      title="Hapus stiker"
                      @click="removeStickerRow(item.id)"
                    />
                  </td>
                </tr>
              </template>
            </v-data-table>
          </div>
        </div>

        <!-- Ringkasan & Bar Grand Total (10.5.4) -->
        <div class="summary-footer-bar">
          <div class="summary-metrics">
            <div class="sum-cell">
              <span class="sum-label">Item Kaos</span>
              <span class="sum-val tabular-num"
                >{{ summary.skuKaos }} SKU ({{ summary.qtyKaos }} pcs)</span
              >
            </div>
            <div class="sum-cell">
              <span class="sum-label">Stiker Tambahan</span>
              <span class="sum-val tabular-num">{{ summary.qtyStiker }} pcs</span>
            </div>
            <div class="sum-cell">
              <span class="sum-label">Total Harga DTF</span>
              <span class="sum-val tabular-num">Rp {{ formatRupiah(summary.nilaiDtf) }}</span>
            </div>
          </div>

          <div class="grand-total-box">
            <span class="gt-label">
              {{ hasApprovalRights ? "Grand Total Harga Baru" : "Grand Total Pengajuan" }}
            </span>
            <span class="gt-amount tabular-num">
              Rp {{ formatRupiah(hasApprovalRights ? summary.nilaiBaru : summary.nilaiDtf) }}
            </span>
          </div>
        </div>
      </div>
    </div>

    <input
      ref="fileInputRef"
      type="file"
      style="display: none"
      accept="image/*"
      @change="onFileSelect"
    />

    <ProductSidePanel
      v-model="isProductPanelVisible"
      theme="red"
      :gudang="authStore.user?.cabang || ''"
      @products-added="onPanelProductsAdded"
    />

    <StickerSearchModal
      v-if="dialogs.stickerSearch"
      :gudang="authStore.user?.cabang || ''"
      @close="dialogs.stickerSearch = false"
      @selected="onStickersSelected"
    />

    <!-- Dialog Konfirmasi (10.5.1: judul merah tetap) -->
    <v-dialog v-model="dialogConfirm.show" max-width="400px" persistent>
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
        <v-card-text class="pa-4 confirm-body">{{ dialogConfirm.text }}</v-card-text>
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

    <!-- Dialog Pratinjau Gambar -->
    <v-dialog v-model="previewDialog.show" max-width="600px">
      <v-card class="dialog-card rounded-lg overflow-hidden">
        <div class="confirm-title">
          <span>Pratinjau Gambar Barang</span>
          <v-btn
            icon="mdi-close"
            variant="text"
            size="small"
            color="white"
            @click="previewDialog.show = false"
          />
        </div>
        <v-card-text class="pa-3 bg-grey-lighten-4">
          <v-img :src="previewDialog.url" max-height="72vh" contain />
        </v-card-text>
        <v-card-actions class="pa-3 confirm-actions">
          <v-spacer />
          <v-btn class="btn-header-action" size="small" @click="previewDialog.show = false">
            Tutup
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Dialog Konfirmasi Cetak A4 Setelah Simpan -->
    <v-dialog v-model="dialogPrintSuccess.show" max-width="420px" persistent>
      <v-card class="dialog-card rounded-lg overflow-hidden">
        <div class="confirm-title">
          <div class="d-flex align-center ga-2">
            <v-icon size="18" color="white">mdi-check-circle-outline</v-icon>
            <span>Berhasil Disimpan</span>
          </div>
        </div>
        <v-card-text class="pa-4 confirm-body">
          Data Pengajuan Barcode <strong>{{ dialogPrintSuccess.nomor }}</strong> berhasil disimpan.
          <br /><br />
          Apakah Anda ingin mencetak Formulir (A4)?
        </v-card-text>
        <v-card-actions class="pa-3 confirm-actions">
          <v-spacer />
          <v-btn class="btn-header-action" size="small" @click="dialogPrintSuccess.onCancel">
            Tidak, Kembali
          </v-btn>
          <v-btn
            class="btn-primary-red"
            size="small"
            prepend-icon="mdi-printer"
            @click="dialogPrintSuccess.onConfirm"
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

.btn-primary-red,
.btn-header-action {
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

/* 10.5.2 Field Outlined Bertema Merah */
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

.form-field.is-locked :deep(.v-field) {
  background-color: rgba(var(--v-theme-on-surface), 0.04) !important;
}

.form-field.is-locked :deep(.v-field__outline) {
  color: rgb(var(--v-theme-on-surface));
  --v-field-border-opacity: 0.15;
}

.form-field :deep(.v-label),
.form-field :deep(input) {
  font-size: 11px !important;
}

.approval-box {
  padding: 4px 8px;
  border-radius: 8px;
  background-color: rgba(183, 28, 28, 0.04);
  border: 1px solid rgba(183, 28, 28, 0.2);
}

.approval-box :deep(.v-label) {
  font-size: 11px !important;
  font-weight: 700;
}

.parent-kaos-card {
  padding: 8px 10px;
  border-radius: 8px;
  background-color: rgba(183, 28, 28, 0.03);
  border: 1px dashed rgba(183, 28, 28, 0.28);
}

.parent-card-title {
  font-size: 10px;
  font-weight: 700;
  color: #b71c1c;
  margin-bottom: 3px;
}

.parent-code {
  font-size: 11px;
  font-weight: 700;
}

.parent-name {
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.78);
}

.parent-empty {
  font-size: 11px;
  line-height: 1.4;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

/* Panel Tabel Kolom Kanan */
.table-panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 0 !important;
  border: 1px solid rgba(183, 28, 28, 0.18) !important;
  border-radius: 10px !important;
  overflow: hidden;
  background-color: rgb(var(--v-theme-surface)) !important;
}

.panel-kaos {
  flex: 1.35 1 0;
}

.panel-sticker {
  flex: 0.85 1 0;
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

.table-wrapper-scroll {
  overflow: auto;
  flex: 1 1 0;
  min-height: 0;
}

/* 10.4 Header Tabel Merah Datar Spesifisitas Tinggi */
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

/* Peringatan Stok Kurang Memakai Amber (10.2) */
:deep(tr.row-warning-amber td) {
  background-color: rgba(178, 106, 0, 0.08) !important;
  color: #b26a00 !important;
  font-weight: 600;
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

.thumb-img {
  cursor: pointer;
  border: 1px solid rgba(183, 28, 28, 0.25);
}

/* Input dalam sel tabel (underlined, tinggi 26px sesuai 10.5) */
.cell-input :deep(.v-field) {
  min-height: 26px !important;
  height: 26px !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
}

/* Input dalam sel tabel (underlined, tinggi 26px sesuai 10.5) */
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

.cell-input :deep(input),
.cell-input :deep(.v-select__selection-text) {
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
  min-width: 310px;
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
