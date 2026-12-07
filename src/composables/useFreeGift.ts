import { ref, reactive, computed, nextTick } from "vue";
import { useToast } from "vue-toastification";
import api from "@/services/api";
import {
  PROMO_GRAND_OPENING_K12,
  PROMO_ANNIVERSARY_B3G1,
  PROMO_KF1_SHORTPANT,
  type FreeGiftCampaign,
  resolveFreeGiftCampaign,
  isEligibleFreeGiftItem,
  calcFreeGiftEligibleSubtotal,
  isFreeGiftSizeAllowed,
  calcB3g1PaidQty,
  getB3g1SmallestSize,
  isB3g1GiftSizeAllowed,
  getB3g1Violation,
  getB3g1DiscountViolation,
  calcKf1PaidSubtotal,
  isKf1GiftKode,
  getKf1DiscountViolation,
  getKf1Violation,
} from "@/constants/promoConfig";

interface FreeGiftItemLike {
  kode?: string;
  nama?: string;
  ukuran?: string;
  jumlah?: number;
  harga?: number;
  total?: number;
  isFreeGift?: boolean;
}

interface FreeGiftProduct {
  kode: string;
  nama: string;
  ukuran: string;
  stok: number;
  barcode: string;
}

interface FreeGiftOptions<T extends FreeGiftItemLike> {
  /** prefix endpoint modul: 'offer-form' | 'so-form' | 'invoice-form' */
  endpointPrefix: string;
  /** bangun objek item baru sesuai interface modul masing-masing */
  buildItem: (product: FreeGiftProduct) => T;
  /** cara nyisipkan item baru ke array items (splice ke baris kosong / push) */
  addItemToList: (item: T) => void;
  getCabang: () => string;
  getCustomerKode: () => string;
  getCustomerNama: () => string;
  getActivePromoNomors: () => string[];
  setProNomorFreeItem: (nomor: string) => void;
  audioSuccess?: HTMLAudioElement;
  audioError?: HTMLAudioElement;
}

export function useFreeGift<T extends FreeGiftItemLike>(
  items: { value: T[] },
  options: FreeGiftOptions<T>
) {
  const toast = useToast();

  const freeGiftQuota = reactive({
    available: false,
    sisaKuota: 0,
    reason: null as string | null,
  });
  const freeGiftCampaign = ref<FreeGiftCampaign | null>(null);
  const isFreeGiftScanDialogOpen = ref(false);
  const freeGiftScanBarcode = ref("");
  const isFreeGiftScanning = ref(false);
  const freeGiftScanInputRef = ref<HTMLInputElement | null>(null);

  // Ukuran wajib hadiah (hanya B3G1) — ditampilkan di dialog scan
  const freeGiftRequiredSize = computed(() =>
    freeGiftCampaign.value === "B3G1" ? getB3g1SmallestSize(items.value as never) : null
  );

  const resolveCampaign = () =>
    resolveFreeGiftCampaign(options.getCabang(), options.getActivePromoNomors());

  const checkFreeGiftQuota = async () => {
    const campaign = resolveCampaign();
    freeGiftCampaign.value = campaign;

    if (!campaign) {
      freeGiftQuota.available = false;
      freeGiftQuota.sisaKuota = 0;
      freeGiftQuota.reason = null;
      return;
    }

    if (items.value.some((i) => i.isFreeGift)) {
      freeGiftQuota.available = false;
      return;
    }

    // --- Kiddify KF1: belanja min Rp100.000 free 1 Short Pant, tanpa kuota ---
    if (campaign === "KF1_PANT") {
      const subtotal = calcKf1PaidSubtotal(items.value as never);
      const memenuhi = subtotal >= PROMO_KF1_SHORTPANT.minBelanja;
      freeGiftQuota.available = memenuhi;
      freeGiftQuota.sisaKuota = memenuhi ? 1 : 0;
      freeGiftQuota.reason = memenuhi ? null : "BELUM_MEMENUHI_MINIMAL_BELANJA";
      return;
    }

    // --- Anniversary B3G1: tanpa kuota & tanpa batas per customer, cukup min 3 pcs ---
    if (campaign === "B3G1") {
      const paidQty = calcB3g1PaidQty(items.value as never);
      const memenuhi = paidQty >= PROMO_ANNIVERSARY_B3G1.minPaidQty;
      freeGiftQuota.available = memenuhi;
      freeGiftQuota.sisaKuota = memenuhi ? 1 : 0;
      freeGiftQuota.reason = memenuhi ? null : "BELUM_MEMENUHI_MINIMAL_BELANJA";
      return;
    }

    // --- Grand Opening K12 (logika lama) ---
    const custKode = options.getCustomerKode();
    const custNama = (options.getCustomerNama() || "").toUpperCase();
    const isRetailCustomer = custNama.includes("RETAIL");

    if (!custKode || isRetailCustomer) {
      freeGiftQuota.available = false;
      freeGiftQuota.sisaKuota = 0;
      freeGiftQuota.reason = isRetailCustomer ? "CUSTOMER_RETAIL" : null;
      return;
    }

    const eligibleSubtotal = calcFreeGiftEligibleSubtotal(items.value as never);
    if (eligibleSubtotal < PROMO_GRAND_OPENING_K12.minBelanjaFreeItem) {
      freeGiftQuota.available = false;
      freeGiftQuota.sisaKuota = 0;
      freeGiftQuota.reason = "BELUM_MEMENUHI_MINIMAL_BELANJA";
      return;
    }

    try {
      const { data } = await api.get(`/${options.endpointPrefix}/lookup/free-item-quota`, {
        params: { proNomor: PROMO_GRAND_OPENING_K12.proNomor, cusKode: custKode },
      });
      freeGiftQuota.available = data.available;
      freeGiftQuota.sisaKuota = data.sisaKuota;
      freeGiftQuota.reason = data.reason;
    } catch (err) {
      console.error("[FreeGift] Gagal cek kuota:", err);
      freeGiftQuota.available = false;
    }
  };

  let freeGiftCheckTimer: ReturnType<typeof setTimeout>;
  const debouncedCheckFreeGiftQuota = (): void => {
    clearTimeout(freeGiftCheckTimer);
    freeGiftCheckTimer = setTimeout(() => checkFreeGiftQuota(), 400);
  };

  const openFreeGiftScanDialog = () => {
    freeGiftScanBarcode.value = "";
    isFreeGiftScanDialogOpen.value = true;
    nextTick(() => freeGiftScanInputRef.value?.focus());
  };

  const handleFreeGiftScan = async () => {
    const barcode = freeGiftScanBarcode.value;
    if (!barcode) return;

    const campaign = resolveCampaign();
    if (!campaign) {
      toast.error("Promo hadiah gratis tidak aktif untuk cabang ini.");
      return;
    }

    isFreeGiftScanning.value = true;
    try {
      const response = await api.get(`/${options.endpointPrefix}/by-barcode/${barcode}`, {
        params: { gudang: options.getCabang() },
      });
      const product = response.data;

      const reject = (message: string) => {
        options.audioError?.play().catch(() => {});
        toast.error(message);
        nextTick(() => freeGiftScanInputRef.value?.select());
      };

      if (campaign === "KF1_PANT") {
        if (!isKf1GiftKode(product.kode)) {
          reject(
            `${product.nama} bukan Short Pant promo. Scan Short Pant kode 2600045 / 2600046 / 2600047.`
          );
          return;
        }
        const discountMsg = getKf1DiscountViolation(items.value as never);
        if (discountMsg) {
          reject(discountMsg);
          return;
        }
        if (!(product.stok > 0)) {
          reject(`Stok ${product.nama} (${product.ukuran}) kosong. Pilih warna/ukuran lain.`);
          return;
        }
      } else {
        if (!isEligibleFreeGiftItem(product)) {
          reject(`${product.nama} bukan barang COMBED 24S. Scan barang lain untuk hadiah gratis.`);
          return;
        }

        if (campaign === "B3G1") {
          const discountMsg = getB3g1DiscountViolation(items.value as never);
          if (discountMsg) {
            reject(discountMsg);
            return;
          }
          if (!isB3g1GiftSizeAllowed(product.ukuran, items.value as never)) {
            reject(
              `Ukuran hadiah maksimal ${getB3g1SmallestSize(
                items.value as never
              )} (ukuran terkecil yang dibeli), bukan ${product.ukuran}.`
            );
            return;
          }
          if (!(product.stok > 0)) {
            reject(`Stok ${product.nama} (${product.ukuran}) kosong. Pilih warna lain.`);
            return;
          }
        } else if (!isFreeGiftSizeAllowed(product.ukuran, items.value as never)) {
          reject(
            `Ukuran hadiah (${product.ukuran}) tidak boleh lebih besar dari ukuran produk yang dibeli.`
          );
          return;
        }
      }

      options.addItemToList(options.buildItem(product));

      options.setProNomorFreeItem(
        campaign === "KF1_PANT"
          ? PROMO_KF1_SHORTPANT.proNomor
          : campaign === "B3G1"
          ? PROMO_ANNIVERSARY_B3G1.proNomor
          : PROMO_GRAND_OPENING_K12.proNomor
      );
      freeGiftQuota.available = false;
      isFreeGiftScanDialogOpen.value = false;
      options.audioSuccess?.play().catch(() => {});
      toast.success(`🎁 Hadiah gratis ditambahkan: ${product.nama}`);
    } catch {
      options.audioError?.play().catch(() => {});
      toast.error(`Barcode ${barcode} tidak valid.`);
      nextTick(() => freeGiftScanInputRef.value?.select());
    } finally {
      isFreeGiftScanning.value = false;
      freeGiftScanBarcode.value = "";
      if (isFreeGiftScanDialogOpen.value) {
        nextTick(() => freeGiftScanInputRef.value?.focus());
      }
    }
  };

  // Dipanggil sebelum simpan: hadiah B3G1 yang sudah di-scan tapi syaratnya berubah
  // (qty dikurangi, ukuran terkecil berubah, diskon ditambah) harus diblok.
  const getFreeGiftViolation = (): string | null => {
    if (!items.value.some((i) => i.isFreeGift)) return null;
    const campaign = resolveCampaign();
    if (campaign === "B3G1") return getB3g1Violation(items.value as never);
    if (campaign === "KF1_PANT") return getKf1Violation(items.value as never);
    return null;
  };

  const getFreeGiftReminderText = (): string => {
    if (freeGiftCampaign.value === "KF1_PANT") {
      return "⚠️ Customer berhak 1 Short Pant gratis (belanja min Rp100.000), tapi belum di-scan. Lanjutkan tanpa memberikan hadiah?";
    }
    if (freeGiftCampaign.value === "B3G1") {
      return "⚠️ Customer berhak 1 kaos COMBED 24S gratis (Buy 3 Get 1), tapi belum di-scan. Lanjutkan tanpa memberikan hadiah?";
    }
    return `⚠️ Customer ini berhak dapat COMBED 24S gratis (Sisa kuota: ${freeGiftQuota.sisaKuota}), tapi belum di-scan. Lanjutkan tanpa memberikan hadiah?`;
  };

  return {
    freeGiftQuota,
    freeGiftCampaign,
    freeGiftRequiredSize,
    isFreeGiftScanDialogOpen,
    freeGiftScanBarcode,
    isFreeGiftScanning,
    freeGiftScanInputRef,
    checkFreeGiftQuota,
    debouncedCheckFreeGiftQuota,
    openFreeGiftScanDialog,
    handleFreeGiftScan,
    getFreeGiftViolation,
    getFreeGiftReminderText,
  };
}
