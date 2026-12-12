<script setup lang="ts">
import { ref, onMounted, computed, watch, nextTick, reactive } from "vue";
import { useRoute, useRouter } from "vue-router";
import api from "@/services/api";
import PageLayout from "@/components/PageLayout.vue";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import { useUiStore } from "@/stores/uiStore";
import { useUnsavedChanges } from "@/composables/useUnsavedChanges";
import { format, addDays, isAfter, parseISO } from "date-fns";
import { AxiosError } from "axios";
import { useSoDpCheck } from "@/composables/useSoDpCheck";

// --- Import Modals ---
import CustomerSearchModal from "@/components/lookup/CustomerSearchModal.vue";
import SalesSearchModal from "@/components/lookup/SalesSearchModal.vue";
import JenisOrderSearchModal from "@/components/lookup/JenisOrderSearchModal.vue";
import JenisKainSearchModal from "@/components/lookup/JenisKainSearchModal.vue";
import WorkshopSearchModal from "@/components/lookup/WorkshopSearchModal.vue";
import SoSearchModalForInvoice from "@/components/lookup/SoSearchModalForInvoice.vue";
import AuthorizationModal from "@/components/modal/AuthorizationModal.vue";

// --- Interfaces ---
interface FormHeader {
  nomor: string | null;
  soNomor: string;
  tanggal: string;
  tglPengerjaan: string;
  datelineCustomer: string;
  salesKode: string;
  salesNama: string;
  customerKode: string;
  customerNama: string;
  customerAlamat: string;
  customerLevel: string;
  jenisOrderKode: string;
  jenisOrderNama: string;
  namaDtf: string;
  kain: string;
  finishing: string;
  desain: string;
  workshopKode: string;
  workshopNama: string;
  keterangan: string;
  hargaPerCm: number;
  user: string;
  imageUrl: string | null;
  refTrial: string | null;
  soLineIds: string[];
  dpAuthApprover: string;
  dpAuthNomor: string;
  [key: string]: unknown;
}
interface DetailUkuran {
  id: number;
  ukuran: string;
  jumlah: number;
  harga: number;
  namaBarang: string;
}
interface DetailTitik {
  id: number;
  keterangan: string;
  sizeCetak: string;
  warna?: string;
  panjang: number;
  lebar: number;
}
interface SoDtfPayload {
  header: FormHeader;
  detailsUkuran: DetailUkuran[];
  detailsTitik: DetailTitik[];
}
interface SoItem {
  id: string | number;
  isCustomOrder: boolean;
  nama: string;
  sod_custom_nama?: string;
  sourceItems?: { nama: string }[];
  soDtfLinked?: string | null;
  ukuranKaos: {
    ukuran: string;
    jumlah: number;
    harga: number;
  }[];
  titikCetak: {
    keterangan: string;
    sizeCetak: string;
    panjang: number;
    lebar: number;
  }[];

  ukuran?: string;
  jumlah?: number;
  harga?: number;
}

type SoSelected = {
  nomor?: string;
  Nomor?: string;
  so_nomor?: string;
  soNomor?: string;
};

interface RevisiItem {
  tr_revisi_ke: number;
  tr_gambar: string | null;
}

interface TrialDetailUkuran {
  namaBarang: string;
  ukuran: string;
  jumlah?: number;
  harga?: number;
}

interface TrialDetailTitik {
  keterangan: string;
  sizeCetak: string;
  panjang: number;
  lebar: number;
}

interface AuthDialogState {
  show: boolean;
  title: string;
  jenis: string;
  nominal: number;
  transaksi?: string;
  barcode?: string;
  keterangan?: string;
  onSuccess: (data: { authNomor: string; approver: string }) => void;
  onCancel: () => void;
}

// --- State & Dependencies ---
const route = useRoute();
const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();
const uiStore = useUiStore();
const { markAsSaved } = useUnsavedChanges();
const MENU_ID = "35";

const isEditMode = computed(() => !!route.params.nomor);
const pageTitle = computed(() =>
  isEditMode.value ? `Ubah SO DTF: ${form.value.nomor}` : "Buat SO DTF Baru"
);
const requiredPermission = computed(() => (isEditMode.value ? "edit" : "insert"));

const isLoading = ref(true);
const isSaving = ref(false);
const isInitializing = ref(false);
const isRestoringData = ref(false);

const isFromTrial = computed(() => !!route.query.refTrial);
const trialImageOptions = ref<{ title: string; url: string }[]>([]);
const selectedTrialImage = ref<string | null>(null);

const initialFormState = {
  nomor: null,
  soNomor: "",
  tanggal: format(new Date(), "yyyy-MM-dd"),
  tglPengerjaan: format(new Date(), "yyyy-MM-dd"),
  datelineCustomer: "",
  salesKode: "",
  salesNama: "",
  customerKode: "",
  customerNama: "",
  customerAlamat: "",
  customerLevel: "",
  jenisOrderKode: "",
  jenisOrderNama: "",
  namaDtf: "",
  kain: "",
  finishing: "",
  desain: "",
  workshopKode: authStore.user?.cabang || "",
  workshopNama: authStore.user?.cabangNama || "",
  keterangan: "",
  hargaPerCm: 0,
  user: authStore.user?.kode || "",
  imageUrl: null as string | null,
  refTrial: null,
  soLineIds: [],
  dpAuthApprover: "",
  dpAuthNomor: "",
};

const form = ref<FormHeader>({ ...initialFormState });
const detailsUkuran = ref<DetailUkuran[]>([]);
const detailsTitik = ref<DetailTitik[]>([]);
const imagePreview = ref<string | null>(null);
const imageFile = ref<File | null>(null);
const isImageUploading = ref(false);
const sisaKuota = ref(0);
const soNetto = ref(0);
const soDp = ref(0);
const isImageFullscreenVisible = ref(false); // State untuk modal fullscreen
const isConfirmDialogVisible = ref(false);
const confirmText = ref("");
const pendingAction = ref<(() => void) | null>(null);
const isPrintConfirmVisible = ref(false); // State untuk dialog cetak baru
const printConfirmNomor = ref(""); // Untuk menyimpan nomor SO DTF yang akan dicetak
const ukuranKaosList = ref<string[]>([]);
const warnaPoliflexList = ref<string[]>([]);

// --- Modal Visibility State ---
const isCustomerSearchVisible = ref(false);
const isSalesSearchVisible = ref(false);
const isJenisOrderSearchVisible = ref(false);
const isJenisKainSearchVisible = ref(false);
const isWorkshopSearchVisible = ref(false);
const isSoSearchVisible = ref(false);
const sizeCetakList = ref(["A3", "A4", "A5", "Logo", "Custom"]);
const authDialog = reactive<AuthDialogState>({
  show: false,
  title: "",
  jenis: "",
  nominal: 0,
  transaksi: "",
  barcode: "",
  keterangan: "",
  onSuccess: () => {},
  onCancel: () => {},
});

// --- Computed Properties for Totals ---
const totalJumlahKaos = computed(() => {
  return detailsUkuran.value.reduce((sum, item) => sum + (item.jumlah || 0), 0);
});

const totalTitik = computed(() => {
  const titikCount = detailsTitik.value.filter((d) => d.keterangan).length;
  return totalJumlahKaos.value * titikCount;
});

const isHargaReadonly = computed(() => {
  const autoCalcTypes = ["SD", "DP", "TG", "BR", "PL"];
  return autoCalcTypes.includes(form.value.jenisOrderKode);
});

const bordirMultiplier = computed(() => {
  const qty = totalJumlahKaos.value;
  // Bom waktu: Aktif mulai 15 Mei 2026 berdasarkan tanggal transaksi form
  const isNewRule = form.value.tanggal >= "2026-08-01";

  if (isNewRule) {
    // Aturan Harga Baru
    if (qty >= 500) return 100;
    if (qty >= 20) return 250;
    if (qty >= 11) return 500;
    return 1000; // 1 - 10 pcs
  } else {
    // Aturan Harga Lama (sebelum 15 Mei)
    return qty >= 20 ? 100 : 200;
  }
});

const hargaPerCmPoliflexInfo = computed(() => {
  if (form.value.jenisOrderKode !== "PL") return 0;

  const isGrosir = totalJumlahKaos.value >= 10;

  // Ambil warna dari titik pertama yang terisi
  const firstTitik = detailsTitik.value.find((t) => t.keterangan);
  const isGold = (firstTitik?.warna || "").toUpperCase() === "GOLD";

  if (isGrosir) {
    return isGold ? 55 : 40;
  } else {
    return isGold ? 65 : 50;
  }
});

// === Perhitungan Luas Bordir ===
const totalLuasBordir = computed(() => {
  if (form.value.jenisOrderKode !== "BR") return 0;
  return detailsTitik.value.reduce((sum, t) => {
    return sum + (t.panjang || 0) * (t.lebar || 0);
  }, 0);
});

// === Perhitungan Luas & Harga Bordir ===
const totalHargaBordir = computed(() => {
  if (form.value.jenisOrderKode !== "BR") return 0;

  const qtyKaos = totalJumlahKaos.value;
  if (qtyKaos <= 0) return 0;

  const mult = bordirMultiplier.value; // Ambil 100 atau 200

  const totalHargaJasaPerKaos = detailsTitik.value.reduce((sum, t) => {
    if (t.panjang && t.lebar) {
      const luas = Number(t.panjang) * Number(t.lebar);
      const hargaKalkulasi = luas * mult;

      // Aturan Minimum: Rp 5.000 per titik lokasi bordir
      return sum + Math.max(hargaKalkulasi, 5000);
    }
    return sum;
  }, 0);

  return totalHargaJasaPerKaos * qtyKaos;
});

// === Perhitungan Luas DTF ===
const totalLuasDtf = computed(() => {
  if (form.value.jenisOrderKode !== "SD") return 0;
  return detailsTitik.value.reduce((sum, t) => {
    return sum + (t.panjang || 0) * (t.lebar || 0);
  }, 0);
});

const totalHargaDtf = computed(() => {
  if (form.value.jenisOrderKode !== "SD") return 0;
  const harga = form.value.customerLevel === "KORPORASI" ? 15 : 25;
  return totalLuasDtf.value * harga * totalJumlahKaos.value;
});

// === Perhitungan Luas Poliflex ===
const totalLuasPoliflex = computed(() => {
  if (form.value.jenisOrderKode !== "PL") return 0;
  return detailsTitik.value.reduce((sum, t) => {
    return sum + (t.panjang || 0) * (t.lebar || 0);
  }, 0);
});

// === Perhitungan Harga Poliflex (per titik, tergantung warna) ===
const totalHargaPoliflex = computed(() => {
  if (form.value.jenisOrderKode !== "PL") return 0;

  const qty = totalJumlahKaos.value;
  if (qty <= 0) return 0;

  const isGrosir = qty >= 10;

  const totalHargaJasaPerKaos = detailsTitik.value.reduce((sum, t) => {
    if (t.panjang && t.lebar) {
      const luas = Number(t.panjang) * Number(t.lebar);
      const isGold = (t.warna || "").toUpperCase() === "GOLD";

      let hargaPerCm = 0;
      if (isGrosir) {
        hargaPerCm = isGold ? 55 : 40;
      } else {
        hargaPerCm = isGold ? 65 : 50;
      }

      return sum + luas * hargaPerCm;
    }
    return sum;
  }, 0);

  return totalHargaJasaPerKaos * qty;
});

// 1. Hitung batas dinamis Dateline Customer
const maxDatelineDate = computed(() => {
  const startDate = parseISO(form.value.tanggal);

  let daysToAdd: number;
  switch (form.value.jenisOrderKode) {
    case "SD":
      daysToAdd = 3;
      break;
    case "BR":
    case "PL":
      daysToAdd = 14;
      break;
    default:
      // Fallback ke aturan workshop lama untuk jenis order lain
      const prefix = form.value.workshopKode.charAt(0).toUpperCase();
      daysToAdd = prefix === "P" ? 7 : 3;
      break;
  }

  return format(addDays(startDate, daysToAdd), "yyyy-MM-dd");
});

// [FIX] Untuk mode EDIT (SO DTF yang sudah tersimpan), baris-barisnya PASTI
// sudah ada di SO — entah soLineIds terisi atau tidak (data lama sebelum
// fitur linking ada mungkin belum punya soLineIds). Jadi additionalDtfValue
// harus selalu 0 saat edit, bukan bergantung ke soLineIds doang.
const additionalDtfValue = computed(() => {
  if (isEditMode.value) return 0;
  if (form.value.soLineIds && form.value.soLineIds.length > 0) return 0;
  return detailsUkuran.value.reduce(
    (sum, d) => sum + (Number(d.jumlah) || 0) * (Number(d.harga) || 0),
    0
  );
});

const dpCheck = useSoDpCheck(soNetto, soDp, additionalDtfValue);

// 2. Watcher untuk mengunci (Lock) nilai agar tidak melebihi H+3 / H+7
watch(
  () => form.value.datelineCustomer,
  (newVal) => {
    if (newVal && isAfter(parseISO(newVal), parseISO(maxDatelineDate.value))) {
      const jenisLabel = form.value.jenisOrderKode || "order ini";
      toast.warning(
        `Dateline Customer untuk jenis order ${jenisLabel} maksimal adalah ${maxDatelineDate.value}`
      );
      form.value.datelineCustomer = maxDatelineDate.value;
    }
  }
);

const isPanjangLebarReadonly = (item: DetailTitik): boolean => {
  return !!item.sizeCetak && item.sizeCetak !== "Custom";
};

// --- Methods ---
const getFullImageUrl = (path: string | null) => {
  if (!path) return null;
  if (path.startsWith("http")) return path;

  // Karena kita sudah mengatur proxy /images di Vite (untuk lokal)
  // dan alias /images/ di Nginx (untuk server),
  // kita cukup kembalikan path aslinya saja (misal: /images/K06/K06.SD.2604.0001.jpg).
  // Browser akan cerdas otomatis menyesuaikan domain depannya!
  return path;
};

const addDetailUkuran = () => {
  // Logic lama: ...detailsUkuran.value[detailsUkuran.value.length - 1].ukuran
  // Ubah menjadi:
  if (
    detailsUkuran.value.length === 0 ||
    detailsUkuran.value[detailsUkuran.value.length - 1].ukuran
  ) {
    detailsUkuran.value.push({
      id: Date.now(),
      ukuran: "",
      jumlah: 0,
      harga: 0,
      namaBarang: "",
    });
  }
};
const removeDetailUkuran = (id: number) => {
  detailsUkuran.value = detailsUkuran.value.filter((d) => d.id !== id);
};
const addDetailTitik = () => {
  if (
    detailsTitik.value.length === 0 ||
    detailsTitik.value[detailsTitik.value.length - 1].keterangan
  ) {
    detailsTitik.value.push({
      id: Date.now(),
      keterangan: "",
      sizeCetak: form.value.jenisOrderKode === "SD" ? "Custom" : "",
      warna: "",
      panjang: 0,
      lebar: 0,
    });
  }
};
const removeDetailTitik = (id: number) => {
  detailsTitik.value = detailsTitik.value.filter((d) => d.id !== id);
};

const fetchDataForEdit = async (nomor: string) => {
  isRestoringData.value = true;
  isLoading.value = true;
  isInitializing.value = true;
  try {
    const response = await api.get(`/so-dtf-form/${nomor}`);
    const data = response.data;

    // Set form data
    form.value = {
      nomor: data.header.nomor,
      soNomor: data.header.soNomor || "",
      tanggal: format(new Date(data.header.tanggal), "yyyy-MM-dd"),
      tglPengerjaan: format(new Date(data.header.tglPengerjaan), "yyyy-MM-dd"),
      datelineCustomer: format(new Date(data.header.datelineCustomer), "yyyy-MM-dd"),
      salesKode: data.header.salesKode || "",
      salesNama: data.header.salesNama || "",
      customerKode: data.header.customerKode || "",
      customerNama: data.header.customerNama || "",
      customerAlamat: data.header.customerAlamat || "",
      customerLevel: data.header.customerLevel || "",
      jenisOrderKode: data.header.jenisOrderKode || "",
      jenisOrderNama: data.header.jenisOrderNama || "",
      namaDtf: data.header.namaDtf || "",
      kain: data.header.kain || "",
      finishing: data.header.finishing || "",
      desain: data.header.desain || "",
      workshopKode: data.header.workshopKode || "",
      workshopNama: data.header.workshopNama || "",
      keterangan: data.header.keterangan || "",
      hargaPerCm: data.header.hargaPerCm || 0,
      user: data.header.user || "",
      imageUrl: data.header.imageUrl || null,
      refTrial: data.header.refTrial || null,
      soLineIds: data.header.soLineIds
        ? String(data.header.soLineIds).split(",").filter(Boolean)
        : [],
      dpAuthApprover: data.header.dpAuthApprover || "", // [BARU]
      dpAuthNomor: data.header.dpAuthNomor || "", // [BARU]
    };

    // [BARU] Populate DP check — sebelumnya cuma diisi saat onSoSelected
    // (create/pilih SO baru), jadi edit SO DTF lama selalu kebaca DP Rp 0
    // walau SO-nya valid. Fetch ulang di sini kalau soNomor ada.
    if (form.value.soNomor) {
      try {
        const soRes = await api.get(`/so-dtf-form/so-detail/${form.value.soNomor}`);
        soNetto.value = Number(soRes.data.header.soNetto) || 0;
        soDp.value = Number(soRes.data.header.soDp) || 0;
      } catch (soErr) {
        console.error("Gagal memuat data DP dari SO:", soErr);
        // Tidak menggagalkan load form secara keseluruhan — cuma DP check
        // yang tidak akurat, form tetap bisa dibuka & dilihat.
      }
    }

    // Set preview dari gambar existing (jika ada)
    imagePreview.value = getFullImageUrl(data.header.imageUrl);

    // Clear file input karena ini data existing
    imageFile.value = null;

    detailsTitik.value = data.detailsTitik.map((d: Omit<DetailTitik, "id">, i: number) => ({
      ...d,
      id: Date.now() + i + 1000,
    }));

    detailsUkuran.value = data.detailsUkuran.map((d: DetailUkuran, i: number) => ({
      id: Date.now() + i,
      namaBarang: d.namaBarang,
      ukuran: d.ukuran,
      jumlah: d.jumlah ?? 0,
      harga: d.harga ?? 0,
    }));

    toast.success(`Data untuk ${nomor} berhasil dimuat.`);

    await nextTick();
    markAsSaved();
  } catch (error) {
    const err = error as AxiosError<{ message: string }>;
    console.error("Error loading data:", err);
    toast.error(err.response?.data?.message || "Gagal memuat data SO DTF");
    router.push("/transaksi/penjualan/dtf/so-dtf");
  } finally {
    isRestoringData.value = false;
    isInitializing.value = false;
    isLoading.value = false;
  }
};

const handleFileSelection = async () => {
  await nextTick();

  const file = imageFile.value;

  // Jika tidak ada file atau file di-clear
  if (!file) {
    imagePreview.value = form.value.imageUrl ? getFullImageUrl(form.value.imageUrl) : null;
    return;
  }

  // Validasi ukuran
  if (file.size > 1024 * 1024) {
    toast.error("Ukuran file tidak boleh lebih dari 1MB.");
    imageFile.value = null;
    return;
  }

  // Validasi tipe
  if (!["image/jpeg", "image/jpg", "image/png", "image/gif"].includes(file.type)) {
    toast.error("Tipe file tidak valid. Gunakan JPG, PNG, atau GIF.");
    imageFile.value = null;
    return;
  }

  // Jika dalam mode edit dan sudah ada nomor, langsung upload
  if (form.value.nomor) {
    await uploadImageToServer(form.value.nomor);
  } else {
    // Jika mode tambah baru, hanya buat preview sementara
    imagePreview.value = URL.createObjectURL(file);
    toast.info("Gambar akan diupload setelah data disimpan");
  }
};

const clearImage = () => {
  // Cleanup blob URL
  if (imagePreview.value && imagePreview.value.startsWith("blob:")) {
    URL.revokeObjectURL(imagePreview.value);
  }

  imagePreview.value = null;
  imageFile.value = null;
  form.value.imageUrl = null;
};

const resetForm = () => {
  form.value = { ...initialFormState, tanggal: format(new Date(), "yyyy-MM-dd") };
  detailsUkuran.value = [];
  detailsTitik.value = [];
  imagePreview.value = null;
  imageFile.value = null;

  // Panggil addDetailUkuran agar baris pertama punya struktur yang benar
  addDetailUkuran();

  // Reset titik manual agar aman
  detailsTitik.value.push({
    id: Date.now(),
    keterangan: "",
    sizeCetak: form.value.jenisOrderKode === "SD" ? "Custom" : "",
    panjang: 0,
    lebar: 0,
  });

  soNetto.value = 0;
  soDp.value = 0;

  markAsSaved();
};

const uploadImageToServer = async (nomor: string): Promise<boolean> => {
  if (!imageFile.value) return true;

  isImageUploading.value = true;
  try {
    const formData = new FormData();
    formData.append("image", imageFile.value);

    const response = await api.post(`/so-dtf-form/upload-image/${nomor}`, formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });

    if (response.data.success) {
      form.value.imageUrl = response.data.imageUrl;

      // Cleanup blob URL lama jika ada
      if (imagePreview.value && imagePreview.value.startsWith("blob:")) {
        URL.revokeObjectURL(imagePreview.value);
      }

      imagePreview.value = getFullImageUrl(response.data.imageUrl);
      imageFile.value = null; // Clear file input setelah berhasil upload

      toast.success("Gambar berhasil diunggah");
      return true;
    } else {
      throw new Error(response.data.message || "Upload gagal");
    }
  } catch (error) {
    const err = error as AxiosError<{ message: string }>;
    toast.error("Upload gagal: " + (err.response?.data?.message || err.message));
    return false;
  } finally {
    isImageUploading.value = false;
  }
};

// [BARU] Helper generik buka dialog otorisasi — reuse pola dari SoCreateView
const requestAuthorization = (
  title: string,
  jenis: string,
  nominal: number,
  extraData: { transaksi?: string; barcode?: string; keteranganLengkap?: string } | null,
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
  } else {
    authDialog.transaksi = "";
    authDialog.barcode = "";
    authDialog.keterangan = "";
  }

  authDialog.onSuccess = (data) => {
    authDialog.show = false;
    onSuccess(data);
  };
  authDialog.onCancel = onCancel;
  authDialog.show = true;
};

// [BARU] Minta otorisasi DP kurang, lanjut simpan otomatis kalau disetujui
const openDpAuthorization = () => {
  const info = `Customer: ${form.value.customerNama || "-"}\nSO: ${
    form.value.soNomor
  }\nDP Saat Ini: Rp ${soDp.value.toLocaleString(
    "id-ID"
  )}\nMinimal DP setelah SO DTF ini: Rp ${dpCheck.projectedMinDp.value.toLocaleString(
    "id-ID"
  )}\nKekurangan: Rp ${dpCheck.shortfall.value.toLocaleString("id-ID")}`;

  requestAuthorization(
    "Otorisasi SO DTF — DP Belum Cukup",
    "SO_DTF_TANPA_DP",
    dpCheck.shortfall.value,
    {
      transaksi: form.value.nomor || form.value.soNomor || "DRAFT SO DTF",
      keteranganLengkap: info,
    },
    (authResult) => {
      form.value.dpAuthApprover = authResult.approver;
      form.value.dpAuthNomor = authResult.authNomor || "";
      toast.success(`Otorisasi disetujui oleh ${authResult.approver}, melanjutkan penyimpanan...`);
      proceedToSaveConfirmation();
    },
    () => {
      toast.info("Permintaan otorisasi dibatalkan, data belum tersimpan.");
    }
  );
};

const save = async () => {
  if (!isEditMode.value) {
    const todayStr = format(new Date(), "yyyy-MM-dd");
    if (form.value.tanggal !== todayStr) {
      toast.error("Tanggal transaksi SO DTF baru harus hari ini!");
      form.value.tanggal = todayStr; // Paksa kembalikan ke hari ini
      return;
    }
  }
  // Validasi existing...
  if (!form.value.salesKode) {
    toast.error("Sales harus diisi.");
    return;
  }
  if (!form.value.customerKode) {
    toast.error("Customer harus diisi.");
    return;
  }
  if (!form.value.jenisOrderKode) {
    toast.error("Jenis Order harus diisi.");
    return;
  }

  if (!form.value.soNomor) {
    toast.error("Nomor Surat Pesanan (SO) wajib diisi. Silakan cari terlebih dahulu.");
    return;
  }

  if (!form.value.datelineCustomer) {
    toast.error("Dateline Customer wajib diisi.");
    return;
  }

  // Pastikan Dateline Customer tidak lebih cepat dari Tgl Pengerjaan sistem
  if (isAfter(parseISO(form.value.tglPengerjaan), parseISO(form.value.datelineCustomer))) {
    toast.error(
      `Dateline Customer tidak boleh lebih cepat dari estimasi pengerjaan (${form.value.tglPengerjaan})`
    );
    return;
  }

  const validDetailsUkuran = detailsUkuran.value.filter((d) => d.ukuran && d.jumlah);
  const validDetailsTitik = detailsTitik.value.filter(
    (d) => d.keterangan && d.panjang > 0 && d.lebar > 0
  );

  if (validDetailsUkuran.length === 0) {
    toast.error("Detail Ukuran Kaos harus diisi minimal 1 baris.");
    return;
  }

  if (validDetailsTitik.length === 0) {
    toast.error("Detail Titik Bordir/Cetak harus diisi minimal 1 baris.");
    return;
  }

  for (const item of validDetailsUkuran) {
    if (!item.jumlah || item.jumlah <= 0) {
      toast.error(`Jumlah untuk ukuran '${item.ukuran}' harus lebih dari 0.`);
      return;
    }

    if (!item.harga || item.harga <= 0) {
      toast.error(`Harga untuk ukuran '${item.ukuran}' harus diisi (lebih dari 0).`);
      return;
    }
  }

  for (const item of validDetailsTitik) {
    if (form.value.jenisOrderKode === "TG" && !item.sizeCetak) {
      toast.error(
        `Size Cetak untuk '${item.keterangan}' harus dipilih jika Jenis Order adalah DTG.`
      );
      return;
    }
    if (!item.panjang || item.panjang <= 0) {
      toast.error(`Panjang untuk '${item.keterangan}' harus lebih dari 0.`);
      return;
    }
    if (!item.lebar || item.lebar <= 0) {
      toast.error(`Lebar untuk '${item.keterangan}' harus lebih dari 0.`);
      return;
    }

    if (form.value.jenisOrderKode === "BR") {
      for (const item of detailsTitik.value) {
        if (item.keterangan) {
          const luas = (item.panjang || 0) * (item.lebar || 0);
          const hargaKalkulasi = luas * bordirMultiplier.value;

          if (luas > 0 && hargaKalkulasi < 5000) {
            // Peringatan dinamis jika kalkulasi harga di bawah minimal 5.000
            toast.info(
              `Titik '${item.keterangan}' dikenakan tarif minimum bordir Rp 5.000 (Kalkulasi asli: Rp ${hargaKalkulasi}).`
            );
          }
        }
      }

      if (totalJumlahKaos.value < 1) {
        toast.error("Minimal order adalah 1 pcs.");
        return;
      }
    }
  }

  // [UBAH] DP kurang TIDAK LAGI hard block. Kalau belum pernah di-approve
  // di sesi ini (dpAuthApprover kosong), ajukan otorisasi dulu — proses
  // simpan lanjut otomatis setelah manager approve (lihat openDpAuthorization).
  // Kalau sudah pernah approve untuk sesi form ini, langsung lanjut simpan
  // tanpa minta otorisasi ulang.

  // Tambahkan pengecualian untuk user cabang KON dan KPR (tanpa DP/Piutang)
  const isBypassCabang = ["KON", "KPR"].includes(authStore.user?.cabang || "");

  if (!dpCheck.isSufficient.value && !form.value.dpAuthApprover && !isBypassCabang) {
    openDpAuthorization();
    return;
  }

  proceedToSaveConfirmation();
};

// [BARU] Dipisah dari save() supaya bisa dipanggil ulang setelah otorisasi
// DP disetujui, tanpa duplikasi logic konfirmasi & simpan. Detail
// ukuran/titik dihitung ulang di sini (bukan dari closure save()) karena
// fungsi ini juga dipanggil dari luar save() lewat callback openDpAuthorization.
const proceedToSaveConfirmation = () => {
  const validDetailsUkuran = detailsUkuran.value.filter((d) => d.ukuran && d.jumlah);
  const validDetailsTitik = detailsTitik.value.filter(
    (d) => d.keterangan && d.panjang > 0 && d.lebar > 0
  );

  showConfirmation(async () => {
    isSaving.value = true;
    let savedNomor: string = "";

    try {
      // 1. Simpan data utama
      const payload: SoDtfPayload = {
        header: { ...form.value },
        detailsUkuran: validDetailsUkuran,
        detailsTitik: validDetailsTitik,
      };

      if (isEditMode.value) {
        if (!form.value.nomor) {
          toast.error("Nomor tidak ditemukan, tidak bisa update.");
          isSaving.value = false;
          return;
        }
        const response = await api.put(`/so-dtf-form/${form.value.nomor}`, payload);
        savedNomor = response.data.sd_nomor || form.value.nomor;
        form.value.nomor = savedNomor;
      } else {
        const headerWithoutNomor = { ...payload.header };
        Reflect.deleteProperty(headerWithoutNomor, "nomor");

        const cleanPayload = {
          ...payload,
          header: headerWithoutNomor,
        };
        const response = await api.post("/so-dtf-form", cleanPayload);
        savedNomor = response.data.header.sd_nomor;
      }

      toast.success("Data berhasil disimpan.");
      markAsSaved();

      // 2. Upload gambar jika ada
      if (!isEditMode.value && imageFile.value) {
        const uploadSuccess = await uploadImageToServer(savedNomor);
        if (!uploadSuccess) {
          toast.warning("Data berhasil disimpan, tapi gambar gagal diunggah.");
        }
      }

      // 3. Dialog cetak
      if (savedNomor) {
        printConfirmNomor.value = savedNomor;
        isPrintConfirmVisible.value = true;
      } else {
        toast.error("Gagal mendapatkan nomor, kembali ke daftar.");
        router.push("/transaksi/penjualan/dtf/so-dtf");
      }
    } catch (err) {
      const error = err as AxiosError<{ message: string }>;
      console.error("Save error:", error);
      toast.error(error.response?.data?.message || "Gagal menyimpan data.");
    } finally {
      isSaving.value = false;
    }
  }, "Anda yakin ingin menyimpan data ini?");
};

// Fungsi ini dipanggil jika user menekan "Ya, Cetak"
const handlePrintConfirm = () => {
  if (!printConfirmNomor.value) return;

  try {
    // 1. Resolve URL dari named route 'Cetak SO DTF'
    const routeData = router.resolve({
      name: "Cetak SO DTF", // Ini 'name' dari route yang Anda berikan
      params: { nomor: printConfirmNomor.value },
    });

    // 2. Buka URL di tab baru
    window.open(routeData.href, "_blank");
  } catch (error) {
    console.error("Gagal membuka halaman cetak SO DTF:", error);
    toast.error('Gagal membuka halaman cetak. Pastikan route "Cetak SO DTF" ada.');
  } finally {
    // 3. Tutup dialog dan kembali ke halaman browse
    isPrintConfirmVisible.value = false;
    printConfirmNomor.value = "";
    router.push("/transaksi/penjualan/dtf/so-dtf");
  }
};

// Fungsi ini dipanggil jika user menekan "Tidak, Kembali"
const handlePrintCancel = () => {
  isPrintConfirmVisible.value = false;
  printConfirmNomor.value = "";
  // Langsung kembali ke halaman browse
  router.push("/transaksi/penjualan/dtf/so-dtf");
};

const cancel = () => {
  router.push("/transaksi/penjualan/dtf/so-dtf");
};

const fetchSisaKuota = async () => {
  if (form.value.jenisOrderKode !== "SD") {
    sisaKuota.value = 0;
    return;
  }
  try {
    const response = await api.get("/so-dtf-form/sisa-kuota", {
      params: {
        cabang: form.value.workshopKode,
        tanggalKerja: form.value.tglPengerjaan,
      },
    });
    sisaKuota.value = response.data.sisaKuota;
  } catch (error) {
    const err = error as Error;
    toast.error(err.message || "Gagal mengambil data sisa kuota.");
  }
};

const openCustomerSearch = () => {
  // [BARU] Validasi: Kunci customer jika data ditarik dari SO
  if (form.value.soNomor) {
    toast.warning(
      "Customer tidak bisa diubah karena data ditarik otomatis dari Surat Pesanan (SO)."
    );
    return;
  }

  isCustomerSearchVisible.value = true;
};
const onCustomerSelected = (customer: {
  kode: string;
  nama: string;
  alamat: string;
  level_nama: string;
}) => {
  form.value.customerKode = customer.kode;
  form.value.customerNama = customer.nama;
  form.value.customerAlamat = customer.alamat;
  form.value.customerLevel = customer.level_nama;
  isCustomerSearchVisible.value = false;
};

const openSalesSearch = () => {
  isSalesSearchVisible.value = true;
};
const onSalesSelected = (sales: { kode: string; nama: string }) => {
  form.value.salesKode = sales.kode;
  form.value.salesNama = sales.nama;
  isSalesSearchVisible.value = false;
};

const openJenisOrderSearch = () => {
  isJenisOrderSearchVisible.value = true;
};
const onJenisOrderSelected = (jenisOrder: { kode: string; nama: string }) => {
  form.value.jenisOrderKode = jenisOrder.kode;
  form.value.jenisOrderNama = jenisOrder.nama;
  isJenisOrderSearchVisible.value = false;

  // 🔥 Jika jenis order SABLON DTF (SD), set default Size Cetak = "Custom"
  if (jenisOrder.kode === "SD") {
    detailsTitik.value.forEach((t) => {
      t.sizeCetak = "Custom";
    });
  }
};

const openJenisKainSearch = () => {
  isJenisKainSearchVisible.value = true;
};
const onJenisKainSelected = (jenisKain: { nama: string }) => {
  form.value.kain = jenisKain.nama;
  isJenisKainSearchVisible.value = false;
};

const openWorkshopSearch = () => {
  if (form.value.jenisOrderKode === "PL") {
    toast.warning("Workshop tidak bisa diubah untuk pesanan Polyflex.");
    return;
  }
  isWorkshopSearchVisible.value = true;
};
const onWorkshopSelected = (workshop: { kode: string; nama: string }) => {
  form.value.workshopKode = workshop.kode;
  form.value.workshopNama = workshop.nama;
  isWorkshopSearchVisible.value = false;
};

const onSizeCetakChange = async (item: DetailTitik, index: number) => {
  addDetailTitik();

  if (!item.sizeCetak || !form.value.jenisOrderKode) return;

  if (item.sizeCetak === "Custom") {
    detailsTitik.value[index].panjang = 0;
    detailsTitik.value[index].lebar = 0;
    return;
  }

  try {
    const response = await api.get("/so-dtf-form/lookup/ukuran-sodtf-detail", {
      params: { jenisOrder: form.value.jenisOrderKode, ukuran: item.sizeCetak },
    });

    if (response.data) {
      detailsTitik.value[index].panjang = response.data.panjang;
      detailsTitik.value[index].lebar = response.data.lebar;
    }
  } catch (error) {
    console.error("Gagal mengambil detail ukuran SODTF:", error);
  }
};

const showConfirmation = (action: () => void, text: string) => {
  pendingAction.value = action;
  confirmText.value = text;
  isConfirmDialogVisible.value = true;
};

const executePendingAction = () => {
  if (pendingAction.value) {
    pendingAction.value();
  }
  isConfirmDialogVisible.value = false;
};

const closeConfirmDialog = () => {
  isConfirmDialogVisible.value = false;
  pendingAction.value = null;
};

const fetchUkuranKaosList = async () => {
  // <-- TAMBAHKAN FUNGSI INI
  try {
    const response = await api.get("/so-dtf-form/lookup/ukuran-kaos");
    ukuranKaosList.value = response.data;
  } catch (error) {
    const err = error as Error;
    toast.error(err.message || "Gagal mengambil daftar ukuran kaos.");
  }
};

const fetchSizeCetakList = async (jenisOrder: string) => {
  if (!jenisOrder || jenisOrder === "PL") {
    // [FIX] PL tidak punya size cetak dari tukuran_sodtf — selalu Custom
    sizeCetakList.value = ["Custom"];
    return;
  }
  try {
    const response = await api.get("/so-dtf-form/lookup/size-cetak", {
      params: { jenisOrder },
    });
    sizeCetakList.value = [...response.data, "Custom"];
  } catch (error) {
    const err = error as Error;
    toast.error(err.message || "Gagal memuat daftar size cetak.");
    sizeCetakList.value = ["Custom"];
  }
};

const getHargaDTG = async () => {
  try {
    const response = await api.post("/so-dtf-form/calculate-dtg-price", {
      detailsTitik: detailsTitik.value,
      totalJumlahKaos: totalJumlahKaos.value,
    });
    return response.data.harga || 0;
  } catch (error) {
    const err = error as Error;
    toast.error(err.message || "Gagal menghitung harga DTG.");
    return 0;
  }
};

/**
 * Fungsi utama untuk menghitung semua harga.
 */
const calculatePrices = async () => {
  if (isEditMode.value && isRestoringData.value) return;

  if (isLoading.value || isInitializing.value) return;

  if (totalJumlahKaos.value <= 0) {
    // Jika tidak ada jumlah, reset semua harga
    form.value.hargaPerCm = 0;
    detailsUkuran.value.forEach((item) => (item.harga = 0));
    return;
  }

  const jenisOrder = form.value.jenisOrderKode;
  let hargaPerCm = 0;
  let hargaSatuan = 0;

  // Menghitung total luas dari grid kedua (Titik Bordir/Cetak)
  const totalLuas = detailsTitik.value.reduce((sum, item) => {
    return sum + (item.panjang || 0) * (item.lebar || 0);
  }, 0);

  // Menentukan harga berdasarkan Jenis Order (mirip blok if/else if di Delphi)
  switch (jenisOrder) {
    case "SB": // Sablon Plastisol (Minimal 20 Pcs)
      detailsTitik.value.forEach((t) => {
        if (t.sizeCetak === "A3") hargaSatuan += 35000;
        else if (t.sizeCetak === "A4") hargaSatuan += 20000;
        else if (t.sizeCetak === "A5") hargaSatuan += 10000;
      });
      break;
    case "SD": // Sablon DTF
      hargaPerCm = form.value.customerLevel === "KORPORASI" ? 15 : 25;
      hargaSatuan = totalJumlahKaos.value > 0 ? totalHargaDtf.value / totalJumlahKaos.value : 0;
      break;
    case "DP": // DTF Premium
      hargaPerCm = 35;
      hargaSatuan = totalLuas * hargaPerCm;
      break;
    case "BR": // BORDIR
      hargaPerCm = bordirMultiplier.value; // Dinamis: 100 atau 200
      hargaSatuan = totalJumlahKaos.value > 0 ? totalHargaBordir.value / totalJumlahKaos.value : 0;
      break;
    case "PL": // POLYFLEX
      hargaPerCm = 0;
      hargaSatuan =
        totalJumlahKaos.value > 0 ? totalHargaPoliflex.value / totalJumlahKaos.value : 0;
      break;
    case "TG": // DTG
      hargaPerCm = 0;
      hargaSatuan = await getHargaDTG(); // Memanggil fungsi placeholder
      break;
    default:
      hargaPerCm = 0;
      hargaSatuan = 0;
      break;
  }

  // Update state di form
  form.value.hargaPerCm = hargaPerCm;

  // Update semua baris di grid pertama dengan harga satuan yang sama
  detailsUkuran.value.forEach((item) => {
    if (item.ukuran && item.jumlah) {
      item.harga = hargaSatuan;
    } else {
      item.harga = 0;
    }
  });
};

const openSoSearch = () => {
  isSoSearchVisible.value = true;
};

const onSoSelected = async (selected: SoSelected, targetLineId: string | null = null) => {
  try {
    const nomorSo = selected.nomor || selected.Nomor || selected.so_nomor || selected.soNomor;

    if (!nomorSo) {
      toast.error("Nomor SO tidak ditemukan.");
      return;
    }

    const res = await api.get(`/so-dtf-form/so-detail/${nomorSo}`);
    const soData = res.data;

    // ==============================
    // 1. NOMOR SO
    // ==============================
    form.value.soNomor = soData.header.nomor;
    soNetto.value = Number(soData.header.soNetto) || 0;
    soDp.value = Number(soData.header.soDp) || 0;
    form.value.dpAuthApprover = "";
    form.value.dpAuthNomor = "";

    // ==============================
    // 2. CUSTOMER
    // ==============================
    form.value.customerKode = soData.header.customerKode;
    form.value.customerNama = soData.header.customerNama;
    form.value.customerAlamat = soData.header.customerAlamat;
    form.value.customerLevel = soData.header.levelNama;

    // ==============================
    // 3. SALES
    // ==============================
    form.value.salesKode = soData.header.salesKode || form.value.salesKode;
    form.value.salesNama = soData.header.salesNama || form.value.salesNama;

    // ==============================
    // 4. JENIS ORDER
    // ==============================
    form.value.jenisOrderKode = soData.header.jenisOrderKode || "";
    form.value.jenisOrderNama = soData.header.jenisOrderNama || "";

    // ==============================
    // 5. NAMA DTF
    // ==============================
    form.value.namaDtf = soData.header.namaDtf || "";

    // Harga/cm2 (logic asli)
    if (form.value.jenisOrder) {
      const hres = await api.get("/so-dtf-form/lookup/jenis-order-harga", {
        params: { kode: form.value.jenisOrder },
      });
      form.value.hargaPerCm = hres.data.harga || 0;
    } else {
      form.value.hargaPerCm = 0;
    }

    // ============================================
    // 6. DETAIL CUSTOM SAJA (LOGIC ASLI)
    // ============================================
    // --- 2. FILTERING DETAIL ITEM ---
    // Cari item custom yang spesifik berdasarkan targetLineId
    let customItems: SoItem[] = soData.items.filter((x: SoItem) => x.isCustomOrder);

    // [FIX] Buang baris yang SUDAH terpakai SO DTF LAIN (bukan dokumen ini
    // sendiri) — sebelumnya baris ini malah "direbut", bikin SO DTF lama
    // kehilangan link-nya (jadi merah/Open) begitu SO DTF baru dibuat untuk
    // SO yang sama.
    customItems = customItems.filter((x: SoItem) => {
      const linkedTo = x.soDtfLinked || "";
      return !linkedTo || linkedTo === form.value.nomor; // form.value.nomor null saat create baru, aman
    });

    if (targetLineId) {
      customItems = customItems.filter((x: SoItem) => String(x.id) === String(targetLineId));
    }

    // [FIX] Kalau nggak ada baris custom yang bisa dipakai (semua sudah dipakai
    // SO DTF lain, atau memang belum ada sama sekali), JANGAN fallback ke
    // "semua item custom" seperti dulu — itu balik lagi ke bug yang sama.
    // Biarkan soLineIds kosong: backend akan otomatis INSERT baris baru ke SO
    // (perilaku yang sudah benar untuk kasus "menambah item baru").
    form.value.soLineIds = customItems.map((it) => String(it.id)).filter(Boolean);

    if (customItems.length === 0) {
      toast.info(
        "Baris custom di SO ini sudah terpakai SO DTF lain — SO DTF ini akan menambah baris baru."
      );
    }

    // ---- Grid Ukuran ----
    detailsUkuran.value = [];
    customItems.forEach((item: SoItem) => {
      form.value.namaDtf = item.sod_custom_nama || item.nama;
      if (item.ukuranKaos && item.ukuranKaos.length > 0) {
        item.ukuranKaos.forEach((u) => {
          detailsUkuran.value.push({
            id: Date.now() + Math.floor(Math.random() * 1000000),
            namaBarang:
              item.sourceItems && item.sourceItems.length > 0
                ? item.sourceItems[0].nama
                : item.sod_custom_nama || item.nama,
            ukuran: u.ukuran,
            jumlah: u.jumlah,
            harga: u.harga,
          });
        });
      } else {
        detailsUkuran.value.push({
          id: Date.now() + Math.floor(Math.random() * 1000000),
          namaBarang: item.sod_custom_nama || item.nama,
          ukuran: item.ukuran || "",
          jumlah: item.jumlah || 0,
          harga: item.harga || 0,
        });
      }
    });
    addDetailUkuran();

    // ---- Grid Titik Cetak ----
    detailsTitik.value = [];
    if (
      customItems.length > 0 &&
      customItems[0].titikCetak &&
      customItems[0].titikCetak.length > 0
    ) {
      customItems[0].titikCetak.forEach((t) => {
        detailsTitik.value.push({
          id: Date.now() + Math.floor(Math.random() * 1000000),
          keterangan: t.keterangan,
          sizeCetak: t.sizeCetak,
          panjang: t.panjang,
          lebar: t.lebar,
        });
      });
    } else if (customItems.length > 0) {
      toast.info("Detail Titik Bordir/Cetak tidak tersimpan di data SO — silakan isi manual.");
    }
    addDetailTitik();

    toast.success(`SO ${nomorSo} berhasil dimuat.`);
  } catch (err) {
    console.error(err);
    toast.error("Gagal load SO.");
  }
};

const fetchFromTrial = async (nomorTrial: string) => {
  isLoading.value = true;
  isInitializing.value = true;
  try {
    const res = await api.get(`/so-dtf-trial-form/${nomorTrial}`);
    const trialData = res.data;

    // 1. Isi Header (Tanpa Nomor SO agar auto-generate)
    form.value.soNomor = trialData.header.soNomor || "";
    form.value.customerKode = trialData.header.customerKode;
    form.value.customerNama = trialData.header.customerNama;
    form.value.customerAlamat = trialData.header.customerAlamat;
    form.value.customerLevel = trialData.header.customerLevel;
    form.value.salesKode = trialData.header.salesKode;
    form.value.salesNama = trialData.header.salesNama;
    form.value.jenisOrderKode = trialData.header.jenisOrderKode;
    form.value.jenisOrderNama = trialData.header.jenisOrderNama;
    form.value.namaDtf = trialData.header.namaDtf;
    form.value.kain = trialData.header.kain;
    form.value.finishing = trialData.header.finishing;
    form.value.desain = trialData.header.desain;
    form.value.workshopKode = trialData.header.workshopKode;
    form.value.workshopNama = trialData.header.workshopNama;
    form.value.keterangan = trialData.header.keterangan;
    form.value.refTrial = nomorTrial;

    // 2. Kumpulkan Opsi Gambar (Desain Awal + Revisi)
    trialImageOptions.value = [];

    if (trialData.header.revisiList && trialData.header.revisiList.length > 0) {
      // Loop murni dari tabel history revisi agar rapi dan berurutan
      trialData.header.revisiList.forEach((rev: RevisiItem) => {
        if (rev.tr_gambar) {
          trialImageOptions.value.push({
            title: rev.tr_revisi_ke === 0 ? "Desain Awal" : `Revisi Ke-${rev.tr_revisi_ke}`,
            url: rev.tr_gambar,
          });
        }
      });
    } else if (trialData.header.imageUrl) {
      // Fallback: Jika tabel history kosong (data lama), ambil dari header
      trialImageOptions.value.push({ title: "Desain Awal", url: trialData.header.imageUrl });
    }

    // 3. Set Default Gambar ke Revisi Terakhir
    if (trialImageOptions.value.length > 0) {
      selectedTrialImage.value = trialImageOptions.value[trialImageOptions.value.length - 1].url;
    }

    // 4. Isi Grid Ukuran & Titik
    detailsUkuran.value = trialData.detailsUkuran.map((d: TrialDetailUkuran, i: number) => ({
      id: Date.now() + i,
      namaBarang: d.namaBarang,
      ukuran: d.ukuran,
      jumlah: d.jumlah ?? 1,
      harga: d.harga ?? 0,
    }));

    detailsTitik.value = trialData.detailsTitik.map((t: TrialDetailTitik, i: number) => ({
      id: Date.now() + i + 1000,
      keterangan: t.keterangan,
      sizeCetak: t.sizeCetak,
      panjang: t.panjang,
      lebar: t.lebar,
    }));

    toast.success(
      `Data dari Trial ${nomorTrial} berhasil ditarik. Silakan atur jumlah pesanannya.`
    );
  } catch (err) {
    console.error(err);
    toast.error("Gagal menarik data Trial.");
  } finally {
    isInitializing.value = false;
    isLoading.value = false;
  }
};

const fetchWarnaPoliflexList = async () => {
  try {
    const response = await api.get("/so-dtf-form/lookup/size-cetak", {
      params: { jenisOrder: "PL" },
    });
    warnaPoliflexList.value = response.data;
  } catch (error) {
    const err = error as Error;
    toast.error(err.message || "Gagal memuat daftar warna poliflex.");
  }
};

// const cleanupPreviewUrl = () => {
//   if (imagePreview.value && imagePreview.value.startsWith('blob:')) {
//     URL.revokeObjectURL(imagePreview.value);
//   }
// };

watch(
  () => [form.value.tglPengerjaan, form.value.jenisOrderKode],
  () => {
    fetchSisaKuota();
  },
  { immediate: true }
);

watch(
  () => form.value.jenisOrderKode,
  (newJenisOrder, oldJenisOrder) => {
    fetchSizeCetakList(newJenisOrder);

    if (newJenisOrder === "PL" && warnaPoliflexList.value.length === 0) {
      fetchWarnaPoliflexList();
    }

    // --- TAMBAHAN LOGIKA LOCK WORKSHOP K07 ---
    if (newJenisOrder === "PL") {
      form.value.workshopKode = "K07";
      form.value.workshopNama = "MALANG"; // (Silakan sesuaikan nama cabang K07 di sini jika ada nama spesifiknya)
      toast.info("Workshop otomatis dikunci ke K07 untuk jenis order Polyflex.");
    } else if (oldJenisOrder === "PL") {
      // Revert ke cabang default login user jika diganti dari PL ke yang lain
      form.value.workshopKode = authStore.user?.cabang || "";
      form.value.workshopNama = authStore.user?.cabangNama || "";
    }
    // -----------------------------------------

    if (isLoading.value) return;
    if (!isEditMode.value && oldJenisOrder) {
      detailsTitik.value.forEach((item) => (item.sizeCetak = ""));
    }

    // [BARU] Re-validasi dateline saat jenis order berubah
    if (
      form.value.datelineCustomer &&
      isAfter(parseISO(form.value.datelineCustomer), parseISO(maxDatelineDate.value))
    ) {
      toast.warning(
        `Dateline Customer disesuaikan ke maksimal ${maxDatelineDate.value} untuk jenis order ${newJenisOrder}`
      );
      form.value.datelineCustomer = maxDatelineDate.value;
    }
  }
);

watch(
  [detailsUkuran, detailsTitik, () => form.value.jenisOrderKode, () => form.value.customerLevel],
  async () => {
    if (isLoading.value || isInitializing.value || isRestoringData.value) return;
    await calculatePrices();
  },
  { deep: true }
);

// --- WATCHERS (UNSAVED CHANGES) ---
watch(
  [form, detailsUkuran, detailsTitik],
  () => {
    // Abaikan jika sedang loading awal, restoring data, atau proses simpan
    if (isLoading.value || isSaving.value || isRestoringData.value || isInitializing.value) return;

    // Cek apakah form "kotor"
    // 1. Header: Customer atau Sales dipilih
    const hasHeader = form.value.customerKode !== "" || form.value.salesKode !== "";

    // 2. Details Ukuran: Ada data selain baris kosong default
    // (Cek apakah ada ukuran yang diisi atau jumlah > 0)
    const hasUkuran = detailsUkuran.value.some((d) => d.ukuran !== "" || (d.jumlah || 0) > 0);

    // 3. Details Titik: Ada keterangan diisi
    const hasTitik = detailsTitik.value.some((d) => d.keterangan !== "");

    if (hasHeader || hasUkuran || hasTitik) {
      uiStore.setUnsavedChanges(true);
    } else {
      // Jika kembali kosong bersih
      uiStore.setUnsavedChanges(false);
    }
  },
  { deep: true }
);

watch(selectedTrialImage, (newUrl) => {
  if (isFromTrial.value && newUrl) {
    imagePreview.value = getFullImageUrl(newUrl);
    form.value.imageUrl = newUrl;
  }
});

onMounted(async () => {
  markAsSaved();
  fetchWarnaPoliflexList();

  if (!authStore.can(MENU_ID, requiredPermission.value)) {
    toast.error(
      `Anda tidak memiliki izin untuk ${
        requiredPermission.value === "insert" ? "membuat" : "mengubah"
      } data.`
    );
    router.back();
    return;
  }

  const nomor = route.params.nomor as string;
  // 1. Tangkap parameter refSo dari URL
  const refSo = route.query.refSo as string;
  const refTrial = route.query.refTrial as string;
  const lineId = route.query.lineId as string;

  if (nomor) {
    fetchDataForEdit(nomor);
  } else if (refTrial) {
    // <--- JIKA DARI TRIAL
    await fetchFromTrial(refTrial);
  } else if (refSo) {
    isLoading.value = true;
    await onSoSelected({ nomor: refSo }, typeof lineId === "string" ? lineId : null);
    isLoading.value = false;
  } else {
    resetForm();
    isLoading.value = false;
  }
  fetchUkuranKaosList();
});
</script>

<template>
  <PageLayout :title="pageTitle" desktop-mode icon="mdi-printer-3d-nozzle">
    <template #header-actions>
      <v-btn
        size="small"
        class="btn-primary-red"
        variant="flat"
        @click="save"
        :loading="isSaving"
        prepend-icon="mdi-content-save"
        >Simpan</v-btn
      >
      <v-btn
        v-if="!isEditMode"
        size="small"
        class="btn-header-action"
        variant="tonal"
        @click="
          showConfirmation(resetForm, 'Anda yakin ingin membatalkan? Semua isian akan dikosongkan.')
        "
        prepend-icon="mdi-refresh"
      >
        Batal
      </v-btn>
      <v-btn
        size="small"
        class="btn-header-action"
        variant="tonal"
        @click="
          showConfirmation(
            cancel,
            'Anda yakin ingin menutup form? Perubahan yang belum disimpan akan hilang.'
          )
        "
        prepend-icon="mdi-close"
      >
        Tutup
      </v-btn>
    </template>

    <div class="form-grid-container" v-if="!isLoading">
      <!-- LEFT COLUMN -->
      <div class="left-column">
        <div class="desktop-form-section header-section">
          <v-row dense>
            <v-col cols="12">
              <div class="field-section-label">
                <v-icon size="14" class="mr-1">mdi-file-document-outline</v-icon>
                Dokumen & Jadwal
              </div>
            </v-col>

            <v-col cols="6">
              <v-text-field
                label="Nomor"
                :model-value="form.nomor || '<Otomatis>'"
                readonly
                variant="filled"
                density="compact"
                hide-details
                class="readonly-field nomor-field"
              />
            </v-col>
            <v-col cols="6">
              <v-text-field
                label="Tanggal Transaksi"
                v-model="form.tanggal"
                type="date"
                :variant="isEditMode ? 'filled' : 'outlined'"
                density="compact"
                hide-details
                :readonly="isEditMode"
                :class="{ 'readonly-field': isEditMode }"
              />
            </v-col>
            <v-col cols="6">
              <v-text-field
                label="Tgl Pengerjaan"
                v-model="form.tglPengerjaan"
                type="date"
                variant="outlined"
                density="compact"
                hide-details
              />
            </v-col>
            <v-col cols="6">
              <v-text-field
                label="Dateline Customer (Wajib)"
                v-model="form.datelineCustomer"
                type="date"
                variant="outlined"
                density="compact"
                hide-details
                placeholder="Pilih tanggal"
                :max="maxDatelineDate"
              />
            </v-col>

            <v-col cols="12" class="mt-2">
              <div class="field-section-label">
                <v-icon size="14" class="mr-1">mdi-account-outline</v-icon>
                Referensi SO & Customer
              </div>
            </v-col>

            <v-col cols="6">
              <v-text-field
                label="Ambil dari Surat Pesanan (SO)"
                readonly
                append-inner-icon="mdi-magnify"
                placeholder="Klik untuk mencari..."
                v-model="form.soNomor"
                variant="outlined"
                density="compact"
                hide-details
                class="search-field"
                @click="openSoSearch"
                @click:append-inner="openSoSearch"
              />
            </v-col>
            <v-col cols="6">
              <v-text-field
                label="Sales"
                :model-value="form.salesKode ? `${form.salesKode} - ${form.salesNama}` : ''"
                readonly
                @click="openSalesSearch"
                @keydown.f1.prevent="openSalesSearch"
                @click:append-inner="openSalesSearch"
                variant="outlined"
                density="compact"
                hide-details
                append-inner-icon="mdi-magnify"
                placeholder="F1 atau klik..."
                class="search-field"
              />
            </v-col>
            <v-col cols="12">
              <v-text-field
                label="Customer"
                :model-value="
                  form.customerKode ? `${form.customerKode} - ${form.customerNama}` : ''
                "
                readonly
                @click="openCustomerSearch"
                @click:append-inner="openCustomerSearch"
                variant="outlined"
                density="compact"
                hide-details
                append-inner-icon="mdi-magnify"
                placeholder="Klik untuk mencari..."
                :disabled="!!form.soNomor"
                :class="!!form.soNomor ? 'readonly-field field-disabled' : 'search-field'"
              />
            </v-col>
            <v-col cols="6">
              <v-text-field
                label="Level"
                :model-value="form.customerLevel"
                readonly
                variant="filled"
                density="compact"
                hide-details
                class="readonly-field"
              />
            </v-col>
            <v-col cols="6">
              <v-text-field
                label="Sisa Kuota"
                :model-value="sisaKuota"
                readonly
                variant="filled"
                density="compact"
                hide-details
                class="readonly-field nomor-field"
              />
            </v-col>

            <v-col cols="12" class="mt-2">
              <div class="field-section-label">
                <v-icon size="14" class="mr-1">mdi-tshirt-crew-outline</v-icon>
                Spesifikasi Order
              </div>
            </v-col>

            <v-col cols="8">
              <v-text-field
                label="Jenis Order"
                :model-value="
                  form.jenisOrderKode ? `${form.jenisOrderKode} - ${form.jenisOrderNama}` : ''
                "
                readonly
                @click="openJenisOrderSearch()"
                @keydown.f1.prevent="openJenisOrderSearch()"
                @click:append-inner="openJenisOrderSearch()"
                variant="outlined"
                density="compact"
                hide-details
                append-inner-icon="mdi-magnify"
                placeholder="F1 atau klik untuk mencari..."
                class="search-field"
              />
            </v-col>
            <v-col cols="4">
              <v-text-field
                label="Harga/cm2"
                :model-value="
                  form.jenisOrderKode === 'PL' ? hargaPerCmPoliflexInfo : form.hargaPerCm
                "
                readonly
                variant="filled"
                density="compact"
                hide-details
                class="readonly-field"
              />
            </v-col>
            <v-col cols="12">
              <v-text-field
                label="Nama DTF"
                v-model="form.namaDtf"
                variant="outlined"
                density="compact"
                hide-details
              />
            </v-col>
            <v-col cols="12">
              <v-text-field
                label="Kain"
                :model-value="form.kain"
                @click="openJenisKainSearch"
                @keydown.f1.prevent="openJenisKainSearch"
                @click:append-inner="openJenisKainSearch"
                variant="outlined"
                density="compact"
                hide-details
                append-inner-icon="mdi-magnify"
                placeholder="F1 atau klik..."
                class="search-field"
              />
            </v-col>
            <v-col cols="12">
              <v-text-field
                label="Finishing"
                v-model="form.finishing"
                variant="outlined"
                density="compact"
                hide-details
              />
            </v-col>
            <v-col cols="12">
              <v-text-field
                label="Bag. Desain"
                v-model="form.desain"
                variant="outlined"
                density="compact"
                hide-details
              />
            </v-col>
            <v-col cols="12">
              <v-text-field
                label="Workshop"
                :model-value="
                  form.workshopKode ? `${form.workshopKode} - ${form.workshopNama}` : ''
                "
                @click="openWorkshopSearch"
                @keydown.f1.prevent="openWorkshopSearch"
                @click:append-inner="openWorkshopSearch"
                variant="outlined"
                density="compact"
                hide-details
                append-inner-icon="mdi-magnify"
                placeholder="F1 atau klik..."
                readonly
                :class="
                  form.jenisOrderKode === 'PL' ? 'readonly-field field-disabled' : 'search-field'
                "
              />
            </v-col>

            <!-- Live DP Check -->
            <v-col cols="12" v-if="form.soNomor" class="mt-2">
              <v-alert
                density="compact"
                variant="tonal"
                :type="
                  dpCheck.isSufficient.value ||
                  ['KON', 'KPR'].includes(authStore.user?.cabang || '')
                    ? 'success'
                    : form.dpAuthApprover
                    ? 'warning'
                    : 'error'
                "
                class="mb-0"
              >
                <div class="d-flex justify-space-between align-center flex-wrap ga-1">
                  <span class="font-weight-bold">
                    DP Customer: Rp {{ soDp.toLocaleString("id-ID") }}
                  </span>
                  <span v-if="dpCheck.isSufficient.value" class="font-weight-bold">
                    ✓ Cukup (Min. Rp {{ dpCheck.projectedMinDp.value.toLocaleString("id-ID") }})
                  </span>
                  <span
                    v-else-if="['KON', 'KPR'].includes(authStore.user?.cabang || '')"
                    class="font-weight-bold"
                  >
                    ✓ Bypass Cabang Tanpa DP / Tempo
                  </span>
                  <span v-else-if="form.dpAuthApprover" class="font-weight-bold">
                    ⚠ Kurang, tapi sudah diotorisasi oleh {{ form.dpAuthApprover }}
                  </span>
                  <span v-else class="font-weight-bold">
                    ✗ Kurang Rp {{ dpCheck.shortfall.value.toLocaleString("id-ID") }} (Min. Rp
                    {{ dpCheck.projectedMinDp.value.toLocaleString("id-ID") }})
                  </span>
                </div>
                <div
                  class="text-caption mt-1"
                  v-if="
                    !dpCheck.isSufficient.value &&
                    !form.dpAuthApprover &&
                    !['KON', 'KPR'].includes(authStore.user?.cabang || '')
                  "
                >
                  SO DTF ini membuat SO menjadi custom order (minimal DP 50%). Klik "Simpan" akan
                  memunculkan permintaan otorisasi ke manager karena DP belum mencukupi.
                </div>
              </v-alert>
            </v-col>
          </v-row>
        </div>
      </div>

      <!-- RIGHT COLUMN -->
      <div class="right-column">
        <v-row dense>
          <!-- KOLOM KIRI: TABEL-TABEL -->
          <v-col cols="12" md="6">
            <!-- Tabel Ukuran Kaos -->
            <div class="desktop-form-section section-card mb-4">
              <div class="section-header-bar mb-2">
                <span class="field-section-label mb-0 border-0 pb-0">
                  <v-icon size="14" class="mr-1">mdi-ruler</v-icon>
                  Ukuran Kaos
                </span>

                <div class="d-flex align-center">
                  <v-btn
                    icon="mdi-plus"
                    size="x-small"
                    variant="tonal"
                    class="btn-header-action me-2"
                    @click="addDetailUkuran"
                    title="Tambah Ukuran Kaos"
                  ></v-btn>

                  <v-text-field
                    label="Total Jumlah"
                    :model-value="totalJumlahKaos"
                    readonly
                    variant="filled"
                    density="compact"
                    hide-details
                    class="readonly-field nomor-field"
                    style="max-width: 110px"
                  />
                </div>
              </div>

              <v-table density="compact" class="desktop-table">
                <thead>
                  <tr>
                    <th style="width: 40px">#</th>
                    <th>Nama Barang</th>
                    <th>Ukuran</th>
                    <th class="text-end" style="width: 65px">Jumlah</th>
                    <th class="text-end" style="width: 75px">Harga/Pcs</th>
                    <th style="width: 36px"></th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(item, index) in detailsUkuran" :key="item.id">
                    <td class="pt-2 text-center">{{ index + 1 }}</td>
                    <td>
                      <v-text-field
                        v-model="item.namaBarang"
                        variant="underlined"
                        density="compact"
                        hide-details
                      />
                    </td>
                    <td>
                      <v-combobox
                        v-model="item.ukuran"
                        :items="ukuranKaosList"
                        @change="!isEditMode && addDetailUkuran()"
                        variant="underlined"
                        density="compact"
                        hide-details
                      />
                    </td>
                    <td>
                      <v-text-field
                        v-model.number="item.jumlah"
                        type="number"
                        variant="underlined"
                        density="compact"
                        hide-details
                        class="text-end"
                        min="0"
                        @focus="($event.target as HTMLInputElement).select()"
                      />
                    </td>
                    <td>
                      <v-text-field
                        v-model.number="item.harga"
                        type="number"
                        variant="underlined"
                        density="compact"
                        hide-details
                        class="text-end"
                        :readonly="isHargaReadonly"
                        @focus="($event.target as HTMLInputElement).select()"
                      />
                    </td>
                    <td>
                      <v-btn
                        v-if="index < detailsUkuran.length - 1"
                        icon="mdi-delete"
                        size="x-small"
                        variant="text"
                        color="error"
                        @click="removeDetailUkuran(item.id)"
                      />
                    </td>
                  </tr>
                </tbody>
              </v-table>
            </div>

            <!-- Tabel Titik Bordir/Cetak -->
            <div class="desktop-form-section section-card">
              <div class="section-header-bar mb-2">
                <span class="field-section-label mb-0 border-0 pb-0">
                  <v-icon size="14" class="mr-1">mdi-crosshairs-gps</v-icon>
                  Titik Bordir / Cetak
                </span>

                <div class="d-flex align-center">
                  <v-btn
                    icon="mdi-plus"
                    size="x-small"
                    variant="tonal"
                    class="btn-header-action me-2"
                    @click="addDetailTitik"
                    title="Tambah Titik Cetak"
                  ></v-btn>

                  <v-text-field
                    label="Total Titik"
                    :model-value="totalTitik"
                    readonly
                    variant="filled"
                    density="compact"
                    hide-details
                    class="readonly-field nomor-field"
                    style="max-width: 110px"
                  />
                </div>
              </div>

              <v-table density="compact" class="desktop-table">
                <thead>
                  <tr>
                    <th style="width: 40px">#</th>
                    <th>Keterangan</th>
                    <th style="width: 100px">Size Cetak</th>
                    <th v-if="form.jenisOrderKode === 'PL'" style="width: 140px">Warna</th>
                    <th class="text-end" style="width: 70px">P(cm)</th>
                    <th class="text-end" style="width: 70px">L(cm)</th>
                    <th style="width: 36px"></th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(item, index) in detailsTitik" :key="item.id">
                    <td class="pt-2 text-center">{{ index + 1 }}</td>
                    <td>
                      <v-text-field
                        v-model="item.keterangan"
                        @change="!isEditMode && addDetailTitik()"
                        variant="underlined"
                        density="compact"
                        hide-details
                      />
                    </td>
                    <td>
                      <v-combobox
                        v-model="item.sizeCetak"
                        :items="sizeCetakList"
                        @update:model-value="() => onSizeCetakChange(item, index)"
                        variant="underlined"
                        density="compact"
                        hide-details
                      />
                    </td>
                    <td v-if="form.jenisOrderKode === 'PL'" style="min-width: 140px">
                      <v-combobox
                        v-model="item.warna"
                        :items="warnaPoliflexList"
                        variant="underlined"
                        density="compact"
                        hide-details
                        style="font-size: 12px"
                      />
                    </td>
                    <td>
                      <v-text-field
                        v-model.number="item.panjang"
                        type="number"
                        variant="underlined"
                        density="compact"
                        hide-details
                        class="text-end"
                        :readonly="isPanjangLebarReadonly(item)"
                        :class="{ 'field-readonly': isPanjangLebarReadonly(item) }"
                        @focus="($event.target as HTMLInputElement).select()"
                      />
                    </td>
                    <td>
                      <v-text-field
                        v-model.number="item.lebar"
                        type="number"
                        variant="underlined"
                        density="compact"
                        hide-details
                        class="text-end"
                        :readonly="isPanjangLebarReadonly(item)"
                        :class="{ 'field-readonly': isPanjangLebarReadonly(item) }"
                        @focus="($event.target as HTMLInputElement).select()"
                      />
                    </td>
                    <td>
                      <v-btn
                        v-if="index < detailsTitik.length - 1"
                        icon="mdi-delete"
                        size="x-small"
                        variant="text"
                        color="error"
                        @click="removeDetailTitik(item.id)"
                      />
                    </td>
                  </tr>
                </tbody>
              </v-table>
            </div>

            <!-- Box Kalkulasi Bordir / DTF / Poliflex -->
            <div
              class="desktop-form-section section-card mt-4"
              v-if="['BR', 'SD', 'PL'].includes(form.jenisOrderKode)"
            >
              <div class="perhitungan-box">
                <v-row dense>
                  <!-- Bordir -->
                  <v-col cols="12" v-if="form.jenisOrderKode === 'BR'">
                    <div class="field-section-label mb-2">
                      <v-icon size="14" class="mr-1">mdi-calculator-variant-outline</v-icon>
                      Perhitungan Bordir
                    </div>

                    <div class="summary-line">
                      <span>Luas Bordir /Cm² (Per Titik)</span>
                      <span class="font-weight-bold">{{ totalLuasBordir }} cm²</span>
                    </div>
                    <div class="summary-line">
                      <span>Biaya /Cm²</span>
                      <span class="font-weight-bold"
                        >Rp {{ bordirMultiplier.toLocaleString("id-ID") }}</span
                      >
                    </div>
                    <div class="summary-line-netto">
                      <span>Total Harga Bordir</span>
                      <span>Rp {{ totalHargaBordir.toLocaleString("id-ID") }}</span>
                    </div>
                  </v-col>

                  <!-- DTF -->
                  <v-col cols="12" v-if="form.jenisOrderKode === 'SD'">
                    <div class="field-section-label mb-2">
                      <v-icon size="14" class="mr-1">mdi-calculator-variant-outline</v-icon>
                      Perhitungan DTF
                    </div>

                    <div class="summary-line">
                      <span>Luas DTF /Cm²</span>
                      <span class="font-weight-bold">{{ totalLuasDtf }} cm²</span>
                    </div>
                    <div class="summary-line">
                      <span>Biaya /Cm²</span>
                      <span class="font-weight-bold"
                        >Rp {{ form.customerLevel === "KORPORASI" ? 15 : 25 }}</span
                      >
                    </div>
                    <div class="summary-line-netto">
                      <span>Total Harga DTF</span>
                      <span>Rp {{ totalHargaDtf.toLocaleString("id-ID") }}</span>
                    </div>
                  </v-col>

                  <!-- Poliflex -->
                  <v-col cols="12" v-if="form.jenisOrderKode === 'PL'">
                    <div class="field-section-label mb-2">
                      <v-icon size="14" class="mr-1">mdi-calculator-variant-outline</v-icon>
                      Perhitungan Poliflex
                    </div>

                    <div class="summary-line">
                      <span>Total Luas Poliflex /Cm² (Semua Titik)</span>
                      <span class="font-weight-bold">{{ totalLuasPoliflex }} cm²</span>
                    </div>
                    <div class="summary-line">
                      <span>Status Order</span>
                      <span class="font-weight-bold">{{
                        totalJumlahKaos >= 10 ? "Grosir (≥10 pcs)" : "Reguler (<10 pcs)"
                      }}</span>
                    </div>
                    <div class="summary-line-netto">
                      <span>Total Harga Poliflex</span>
                      <span>Rp {{ totalHargaPoliflex.toLocaleString("id-ID") }}</span>
                    </div>
                  </v-col>
                </v-row>
              </div>
            </div>
          </v-col>

          <!-- KOLOM KANAN: GAMBAR & KETERANGAN -->
          <v-col cols="12" md="6">
            <div class="desktop-form-section section-card mb-4">
              <div class="field-section-label mb-3">
                <v-icon size="14" class="mr-1">mdi-image-outline</v-icon>
                Desain & Preview Gambar
              </div>

              <div class="image-upload-section">
                <div
                  v-if="isFromTrial && trialImageOptions.length > 0"
                  class="mb-4 trial-banner pa-3 rounded"
                >
                  <v-select
                    v-model="selectedTrialImage"
                    :items="trialImageOptions"
                    item-title="title"
                    item-value="url"
                    label="Pilih Desain dari Riwayat Trial"
                    variant="outlined"
                    density="compact"
                    hide-details
                    prepend-inner-icon="mdi-history"
                    bg-color="white"
                  />
                  <div class="text-caption text-red-darken-3 mt-2 d-flex align-start">
                    <v-icon size="small" class="me-1 mt-1">mdi-information-outline</v-icon>
                    <span
                      >Gambar yang dipilih akan disalin menjadi gambar SO Riil. Anda tetap bisa
                      menggantinya dengan mengunggah file baru di bawah ini.</span
                    >
                  </div>
                </div>

                <div class="d-flex align-center ga-2 mb-3">
                  <v-file-input
                    v-model="imageFile"
                    label="Upload Gambar (Max 1MB)"
                    variant="outlined"
                    density="compact"
                    prepend-icon="mdi-camera"
                    hide-details
                    clearable
                    accept="image/jpeg,image/png,image/jpg,image/gif"
                    :loading="isImageUploading"
                    :disabled="isImageUploading"
                    @update:model-value="handleFileSelection"
                  />
                  <v-btn
                    @click="clearImage"
                    :disabled="!imagePreview || isImageUploading"
                    icon="mdi-delete"
                    size="small"
                    variant="tonal"
                    color="error"
                    title="Hapus Gambar"
                  />
                </div>

                <div class="image-preview-container">
                  <div v-if="imagePreview" class="position-relative">
                    <v-img
                      :src="imagePreview"
                      height="200"
                      aspect-ratio="16/9"
                      cover
                      class="border rounded elevation-1 cursor-pointer"
                      @click="imagePreview ? (isImageFullscreenVisible = true) : null"
                      title="Klik untuk memperbesar"
                    >
                      <v-overlay
                        v-if="isImageUploading"
                        contained
                        persistent
                        class="d-flex align-center justify-center"
                      >
                        <div class="text-center text-white">
                          <v-progress-circular indeterminate color="primary" size="40" />
                          <div class="mt-2">Mengunggah...</div>
                        </div>
                      </v-overlay>
                    </v-img>

                    <div class="mt-2">
                      <v-chip v-if="imageFile" size="small" color="warning" variant="tonal">
                        <v-icon start size="small">mdi-clock-outline</v-icon>
                        Belum tersimpan
                      </v-chip>
                      <v-chip
                        v-else-if="form.imageUrl && imagePreview"
                        size="small"
                        color="success"
                        variant="tonal"
                      >
                        <v-icon start size="small">mdi-check-circle</v-icon>
                        Tersimpan di server
                      </v-chip>
                    </div>
                  </div>

                  <div
                    v-else
                    class="image-empty-box rounded d-flex align-center justify-center"
                    style="height: 200px"
                  >
                    <div class="text-center text-grey">
                      <v-icon size="48" class="mb-2">mdi-image-outline</v-icon>
                      <div class="text-caption">Tidak ada gambar</div>
                      <div class="text-caption">Pilih file untuk upload otomatis</div>
                    </div>
                  </div>
                </div>

                <div v-if="isImageUploading" class="mt-2">
                  <v-progress-linear indeterminate color="primary" height="2" />
                  <div class="text-caption text-center mt-1">Sedang mengunggah gambar...</div>
                </div>
              </div>
            </div>

            <!-- Keterangan di bawah gambar -->
            <div class="desktop-form-section section-card">
              <div class="field-section-label mb-2">
                <v-icon size="14" class="mr-1">mdi-text-box-outline</v-icon>
                Catatan & Keterangan
              </div>
              <v-textarea
                label="Keterangan"
                v-model="form.keterangan"
                rows="6"
                variant="outlined"
                density="compact"
                hide-details
              />
            </div>
          </v-col>
        </v-row>
      </div>
    </div>
    <v-skeleton-loader v-else type="article, actions"></v-skeleton-loader>

    <!-- Modals -->
    <CustomerSearchModal
      v-if="isCustomerSearchVisible"
      :gudang="form.workshopKode"
      @close="isCustomerSearchVisible = false"
      @customer-selected="onCustomerSelected"
    />
    <SalesSearchModal
      v-if="isSalesSearchVisible"
      @close="isSalesSearchVisible = false"
      @sales-selected="onSalesSelected"
    />
    <JenisOrderSearchModal
      v-if="isJenisOrderSearchVisible"
      @close="isJenisOrderSearchVisible = false"
      @jenis-order-selected="onJenisOrderSelected"
    />
    <JenisKainSearchModal
      v-if="isJenisKainSearchVisible"
      @close="isJenisKainSearchVisible = false"
      @jenis-kain-selected="onJenisKainSelected"
    />
    <WorkshopSearchModal
      v-if="isWorkshopSearchVisible"
      @close="isWorkshopSearchVisible = false"
      @workshop-selected="onWorkshopSelected"
    />
    <SoSearchModalForInvoice
      v-if="isSoSearchVisible"
      :cabang="authStore.user?.cabang || ''"
      @close="isSoSearchVisible = false"
      @so-selected="onSoSelected"
      mode="dtf"
    />
    <AuthorizationModal
      v-if="authDialog.show"
      :title="authDialog.title"
      :jenis="authDialog.jenis"
      :nominal="authDialog.nominal"
      :transaksi="authDialog.transaksi"
      :barcode="authDialog.barcode"
      :keterangan="authDialog.keterangan"
      @success="authDialog.onSuccess"
      @close="
        () => {
          authDialog.show = false;
          authDialog.onCancel();
        }
      "
    />

    <!-- Fullscreen Image Modal -->
    <v-dialog v-model="isImageFullscreenVisible" max-width="90vw">
      <v-card class="confirm-card">
        <v-toolbar density="compact" class="btn-primary-red" dark>
          <v-toolbar-title>
            <v-icon start>mdi-image</v-icon>
            Preview Gambar - {{ form.nomor || "SO Baru" }}
          </v-toolbar-title>
          <v-spacer />
          <v-btn icon="mdi-close" @click="isImageFullscreenVisible = false" variant="text" />
        </v-toolbar>

        <v-card-text class="pa-4 bg-grey-lighten-4">
          <div class="d-flex justify-center align-center" style="min-height: 60vh">
            <v-img
              :src="imagePreview || undefined"
              max-height="80vh"
              max-width="100%"
              contain
              class="rounded elevation-2"
            />
          </div>
        </v-card-text>

        <v-card-actions class="justify-space-between pa-4">
          <div>
            <v-chip v-if="imageFile" size="small" color="warning" variant="tonal">
              <v-icon start size="small">mdi-clock-outline</v-icon>
              Belum tersimpan
            </v-chip>
            <v-chip v-else-if="form.imageUrl" size="small" color="success" variant="tonal">
              <v-icon start size="small">mdi-check-circle</v-icon>
              Tersimpan di server
            </v-chip>
          </div>
          <v-btn
            class="btn-header-action"
            @click="isImageFullscreenVisible = false"
            prepend-icon="mdi-close"
            variant="tonal"
          >
            Tutup
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Confirmation Dialog -->
    <v-dialog v-model="isConfirmDialogVisible" max-width="400px" persistent>
      <v-card class="confirm-card">
        <v-card-title class="text-h6 font-weight-bold"> Konfirmasi </v-card-title>
        <v-card-text>
          {{ confirmText }}
        </v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn color="grey-darken-1" variant="text" @click="closeConfirmDialog"> Tidak </v-btn>
          <v-btn color="red-darken-2" variant="tonal" @click="executePendingAction">
            Ya, Lanjutkan
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="isPrintConfirmVisible" max-width="400px" persistent>
      <v-card class="confirm-card">
        <v-card-title class="text-h6 font-weight-bold"> Simpan Berhasil </v-card-title>
        <v-card-text>
          SO DTF {{ printConfirmNomor }} berhasil disimpan. <br /><br />
          Apakah Anda ingin mencetak dokumen ini sekarang?
        </v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn color="grey-darken-1" variant="text" @click="handlePrintCancel">
            Tidak, Kembali
          </v-btn>
          <v-btn color="red-darken-2" variant="flat" @click="handlePrintConfirm"> Ya, Cetak </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </PageLayout>
</template>

<style scoped>
/* ══════════════ TEMA MERAH KAOSAN RETAIL ══════════════ */
.form-grid-container {
  --v-theme-primary: 183, 28, 28;
  background-color: rgba(183, 28, 28, 0.05);
  border-radius: 8px;
}

/* ══════════════ TOMBOL HEADER ══════════════ */
.btn-primary-red {
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
  font-weight: 700;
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

/* ══════════════ CARD & PANEL ══════════════ */
.left-column .desktop-form-section.header-section {
  background-color: rgba(183, 28, 28, 0.04);
  border: 1px solid rgba(183, 28, 28, 0.15);
  border-left: 4px solid #b71c1c;
  border-radius: 8px;
  padding: 16px;
}

.desktop-form-section.section-card {
  background-color: rgb(var(--v-theme-surface));
  border: 1px solid rgba(183, 28, 28, 0.15);
  border-left: 4px solid #b71c1c;
  border-radius: 8px;
  padding: 16px;
}

.section-header-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1.5px solid rgba(183, 28, 28, 0.2);
  padding-bottom: 6px;
}

.field-section-label {
  display: flex;
  align-items: center;
  font-size: 10.5px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.6px;
  color: #b71c1c;
  border-bottom: 1.5px solid rgba(183, 28, 28, 0.2);
  padding-bottom: 4px;
  margin-bottom: 4px;
}

/* ══════════════ INPUT & TYPOGRAPHY ══════════════ */
.desktop-form-section :deep(.v-label) {
  font-size: 11px !important;
}

.desktop-form-section :deep(input) {
  font-size: 12px !important;
}

.desktop-form-section :deep(.v-field--variant-outlined) {
  background-color: rgba(255, 255, 255, 0.75);
  border-radius: 4px;
}

.desktop-form-section :deep(.v-field--focused .v-field__outline) {
  color: #b71c1c !important;
}

/* ══════════════ SEARCH FIELD: IKON JADI KOTAK MERAH ══════════════ */
.search-field :deep(.v-field) {
  cursor: pointer;
}

.search-field :deep(.v-field__append-inner .v-icon) {
  font-size: 16px;
  color: #ffffff;
  opacity: 1;
  background-color: #b71c1c;
  border-radius: 6px;
  padding: 5px;
  width: 24px;
  height: 24px;
  transition: background-color 0.15s ease, transform 0.1s ease;
}

.search-field:hover :deep(.v-field__append-inner .v-icon) {
  background-color: #8e0000;
  transform: scale(1.05);
}

/* ══════════════ READONLY & NOMOR ══════════════ */
.readonly-field :deep(.v-field) {
  background-color: rgba(0, 0, 0, 0.025) !important;
  box-shadow: none !important;
}

.readonly-field :deep(input) {
  color: rgba(0, 0, 0, 0.72) !important;
  font-weight: 500;
}

.nomor-field :deep(input) {
  font-weight: 800 !important;
  color: #b71c1c !important;
  letter-spacing: 0.3px;
}

.field-disabled {
  pointer-events: none;
}

.field-readonly {
  background-color: rgba(var(--v-theme-on-surface), 0.04);
}

.field-readonly :deep(input) {
  color: rgba(var(--v-theme-on-surface), 0.6);
}

.text-end :deep(input) {
  text-align: right;
}

/* ══════════════ TABEL MERAH GRADIEN ══════════════ */
.desktop-table {
  font-size: 11px !important;
  border: 1px solid rgba(183, 28, 28, 0.15);
  border-radius: 6px;
  overflow: hidden;
}

.desktop-table :deep(thead tr th) {
  background: linear-gradient(180deg, #b71c1c 0%, #9a1515 100%) !important;
  color: #ffffff !important;
  font-weight: 600;
  font-size: 11px !important;
  text-transform: uppercase;
  height: 36px !important;
  padding: 0 8px !important;
  border-bottom: none !important;
}

.desktop-table :deep(td) {
  padding: 0 8px !important;
  height: 32px !important;
}

.desktop-table :deep(input) {
  font-size: 11px !important;
}

.desktop-table :deep(tbody tr:nth-child(even)) {
  background-color: rgba(183, 28, 28, 0.02);
}

.desktop-table :deep(tbody tr:hover) {
  background-color: rgba(183, 28, 28, 0.06) !important;
}

.desktop-table :deep(.v-combobox .v-field__input) {
  white-space: nowrap;
  overflow: visible;
}

/* ══════════════ RINGKASAN KALKULASI (BORDIR / DTF / POLYFLEX) ══════════════ */
.summary-line {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 4px;
  font-size: 12px;
  border-bottom: 1px dashed rgba(183, 28, 28, 0.18);
}

.summary-line-netto {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 8px;
  padding: 10px 12px;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 900;
  color: #ffffff;
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%);
  box-shadow: 0 2px 8px rgba(183, 28, 28, 0.3);
}

/* ══════════════ GAMBAR & PREVIEW ══════════════ */
.trial-banner {
  background-color: rgba(183, 28, 28, 0.06);
  border: 1px solid rgba(183, 28, 28, 0.25);
}

.image-upload-section {
  background-color: rgb(var(--v-theme-surface));
  border: 1px solid rgba(183, 28, 28, 0.15);
  border-radius: 8px;
  padding: 12px;
}

.image-preview-container {
  position: relative;
  overflow: hidden;
  transition: all 0.3s ease;
}

.image-preview-container .v-img {
  transition: transform 0.2s;
}

.image-preview-container:hover .v-img {
  transform: scale(1.01);
}

.image-empty-box {
  background-color: rgba(183, 28, 28, 0.03);
  border: 1.5px dashed rgba(183, 28, 28, 0.25);
}

.cursor-pointer {
  cursor: pointer;
  transition: opacity 0.2s;
}

.cursor-pointer:hover {
  opacity: 0.9;
}

/* ══════════════ DIALOG ══════════════ */
.confirm-card {
  border-left: 4px solid #b71c1c;
}
</style>
