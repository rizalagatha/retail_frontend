<script setup lang="ts">
import { ref, watch } from "vue";
import api from "@/services/api";
import { useToast } from "vue-toastification";

const toast = useToast();

// --- Tipe Data ---
interface ProductVariant {
  kode: string;
  barcode: string;
  nama: string;
  ukuran: string;
  harga: number;
  stok: number;
  kategori?: string;
}

type ProductItem = {
  barcode: string | number;
  ukuran?: string | null;
};

// --- Props & Emits ---
const props = defineProps({
  category: { type: String, required: true },
  gudang: { type: String, required: true },
  multi: { type: Boolean, default: false },
  source: { type: String, default: "default" },
  promoNomor: { type: String, default: "" },
});
// Emit 'products-selected' sekarang selalu mengirim array
const emit = defineEmits(["close", "products-selected"]);

// --- State ---
const items = ref<ProductVariant[]>([]);
const totalItems = ref(0);
const loading = ref(false);
const search = ref("");
const options = ref({ page: 1, itemsPerPage: 25 });
const selected = ref<ProductVariant[]>([]);
const requestId = ref(0);

const headers = [
  { title: "Kode", key: "kode", sortable: false, width: "120px" },
  { title: "Barcode", key: "barcode", sortable: false, width: "120px" },
  { title: "Nama Barang", key: "nama", sortable: false },
  { title: "Kategori", key: "kategori", sortable: false, width: "100px" }, // [BARU] Kolom Kategori
  { title: "Ukuran", key: "ukuran", sortable: false, width: "80px" },
  { title: "Harga", key: "harga", sortable: false, align: "end" as const, width: "100px" },
  { title: "Stok", key: "stok", sortable: false, align: "end" as const, width: "80px" },
];

// --- Methods ---
const loadItems = async (opts: { page: number; itemsPerPage: number }) => {
  const currentRequestId = ++requestId.value;
  loading.value = true;
  try {
    // Tentukan endpoint berdasarkan source
    let apiUrl = "/barcode-form/search-products"; // Endpoint default

    if (props.source === "peminjaman") {
      apiUrl = "/peminjaman-barang-form/lookup/products";
    } else if (props.source === "invoice-cash") {
      apiUrl = "/invoice-form/lookup/products";
    } else if (props.source === "mutasi-kirim") {
      apiUrl = "/mutasi-kirim/lookup/products";
    } else if (props.source === "minta-barang") {
      apiUrl = "/minta-barang-form/lookup/products";
    } else if (props.source === "surat-pesanan") {
      apiUrl = "/invoice-form/lookup/products";
    } else if (props.source === "penawaran") {
      apiUrl = "/invoice-form/lookup/products";
    } else if (props.source === "surat-jalan") {
      apiUrl = "/invoice-form/lookup/products";
    }

    const response = await api.get(apiUrl, {
      params: {
        term: search.value.trim(),
        category: props.category,
        gudang: props.gudang,
        page: opts.page,
        itemsPerPage: opts.itemsPerPage,
        source: props.source,
        promoNomor: props.promoNomor,
      },
    });
    if (currentRequestId === requestId.value) {
      const list = (response.data.items || []).slice();

      // --- SORTING ---
      items.value = list.sort((a: ProductItem, b: ProductItem): number => {
        // 1) sort barcode numeric jika bisa
        const ab = Number(a.barcode);
        const bb = Number(b.barcode);

        if (!isNaN(ab) && !isNaN(bb)) {
          if (ab !== bb) return ab - bb;
        } else {
          // fallback string compare
          const cmp = String(a.barcode).localeCompare(String(b.barcode));
          if (cmp !== 0) return cmp;
        }

        // 2) jika barcode sama → urut ukuran bisnis
        const order = [
          "XS",
          "S",
          "M",
          "L",
          "XL",
          "2XL",
          "XXL",
          "3XL",
          "4XL",
          "5XL",
          "OVERSIZE",
          "ALL SIZE",
        ];

        const aa = String(a.ukuran ?? "").toUpperCase();
        const bb2 = String(b.ukuran ?? "").toUpperCase();

        const ia = order.indexOf(aa);
        const ib = order.indexOf(bb2);

        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;

        // 3) fallback alfabet
        return aa.localeCompare(bb2);
      });

      totalItems.value = response.data.total || 0;
    }
  } catch (error) {
    if (currentRequestId !== requestId.value) return; // error dari request lama jangan menimpa hasil terbaru
    console.error("Gagal memuat data produk:", error);
    items.value = [];
    totalItems.value = 0;
  } finally {
    if (currentRequestId === requestId.value) loading.value = false;
  }
};

const selectAndClose = (item: ProductVariant | null) => {
  if (props.multi) {
    if (selected.value.length > 0) {
      // Deep copy untuk memutus referensi
      const selection = JSON.parse(JSON.stringify(selected.value));
      emit("products-selected", selection);
      emit("close");
    } else {
      toast.warning("Pilih setidaknya satu produk.");
    }
  } else if (item) {
    emit("products-selected", [item]); // Kirim array
    emit("close");
  }
};

const toggleMulti = (item: ProductVariant) => {
  const idx = selected.value.findIndex((s) => s.barcode === item.barcode);
  if (idx >= 0) {
    selected.value.splice(idx, 1); // unselect
  } else {
    selected.value.push(item); // select
  }
};

const handleEnterKey = async () => {
  if (props.multi || !search.value.trim()) return;

  // Hentikan debounce timer agar tidak double request
  clearTimeout(searchTimeout);

  // Reset page ke 1 saat enter ditekan
  options.value.page = 1;

  await loadItems(options.value);

  // Auto-select logic
  const exactMatch = items.value.find(
    (item) => item.barcode === search.value || item.kode === search.value
  );

  if (exactMatch) {
    selectAndClose(exactMatch);
  } else if (items.value.length === 1) {
    // Optional: Jika cuma ada 1 hasil, langsung pilih? (Bisa bahaya, opsional)
    // selectAndClose(items.value[0]);
  } else if (items.value.length === 0) {
    toast.warning(`Produk "${search.value}" tidak ditemukan.`);
  }
};

const getCategoryColor = (kategori: string | undefined) => {
  const k = (kategori || "").toUpperCase();
  switch (k) {
    case "SESIONAL":
      return "orange-darken-2"; // Warna Oranye untuk Sesional (Peringatan Promo)
    case "PESANAN":
      return "blue-darken-2"; // Warna Biru untuk Barang Pesanan
    case "REGULER":
      return "green-darken-2"; // Warna Hijau untuk Reguler (Aman)
    default:
      return "grey-lighten-1"; // Default Abu-abu
  }
};

// --- Watchers ---
let searchTimeout: ReturnType<typeof setTimeout>;
// --- Debounce search ---
watch(search, () => {
  clearTimeout(searchTimeout);
  searchTimeout = setTimeout(() => {
    // Jika halaman bukan 1, ubah ke 1 (ini akan otomatis trigger loadItems via @update:options)
    if (options.value.page !== 1) {
      options.value.page = 1;
    } else {
      // Jika halaman sudah 1, table tidak mendeteksi perubahan, jadi load manual
      loadItems(options.value);
    }
  }, 400);
});
</script>

<template>
  <v-dialog :model-value="true" @update:modelValue="$emit('close')" max-width="1200px" persistent>
    <v-card class="dialog-card d-flex flex-column" style="height: 80vh">
      <v-toolbar density="compact" class="modal-toolbar">
        <v-icon icon="mdi-package-variant-closed" class="ms-2 me-1" size="20"></v-icon>
        <v-toolbar-title class="text-subtitle-1 font-weight-bold"
          >Bantuan - Pilih Produk</v-toolbar-title
        >
        <v-spacer></v-spacer>
        <v-btn icon="mdi-close" @click="$emit('close')" variant="text" size="small"></v-btn>
      </v-toolbar>

      <v-card-text class="pa-4 d-flex flex-column flex-grow-1 modal-body">
        <form @submit.prevent="handleEnterKey" class="mb-4 flex-shrink-0">
          <v-text-field
            v-model="search"
            label="Cari berdasarkan kode, nama, atau barcode..."
            prepend-inner-icon="mdi-magnify"
            variant="outlined"
            density="compact"
            clearable
            hide-details
            autofocus
            class="search-input"
          ></v-text-field>
        </form>
        <v-data-table-server
          v-model="selected"
          :show-select="multi"
          return-object
          item-value="barcode"
          v-model:page="options.page"
          v-model:items-per-page="options.itemsPerPage"
          :headers="headers"
          :items="items"
          :items-length="totalItems"
          :loading="loading"
          @update:options="loadItems"
          hover
          class="desktop-table flex-grow-1"
          density="compact"
          fixed-header
        >
          <template #[`item.kategori`]="{ item }">
            <v-chip
              size="x-small"
              :color="getCategoryColor(item.kategori)"
              variant="flat"
              class="font-weight-bold text-white"
            >
              {{ item.kategori || "TANPA KATEGORI" }}
            </v-chip>
          </template>
          <template #[`item.harga`]="{ item }">
            {{ new Intl.NumberFormat("id-ID").format(item.harga) }}
          </template>

          <template #[`item.stok`]="{ item }">
            <span :class="item.stok <= 0 ? 'text-red' : 'text-green'">{{ item.stok }}</span>
          </template>
          <template #item="{ item }">
            <tr
              style="cursor: pointer"
              @click="multi ? toggleMulti(item) : selectAndClose(item)"
            ></tr>
            <tr class="product-row" @click="multi ? toggleMulti(item) : selectAndClose(item)">
              <td v-if="multi" @click.stop>
                <v-checkbox-btn
                  color="red-darken-4"
                  :model-value="selected.some((s) => s.barcode === item.barcode)"
                  @update:model-value="() => toggleMulti(item)"
                />
              </td>
              <td>{{ item.kode }}</td>
              <td>{{ item.barcode }}</td>
              <td>{{ item.nama }}</td>
              <td>
                <v-chip
                  size="x-small"
                  :color="getCategoryColor(item.kategori)"
                  variant="flat"
                  class="font-weight-bold text-white"
                >
                  {{ item.kategori || "TANPA KATEGORI" }}
                </v-chip>
              </td>
              <td>{{ item.ukuran }}</td>
              <td class="text-end">{{ new Intl.NumberFormat("id-ID").format(item.harga) }}</td>
              <td class="text-end font-weight-bold">{{ item.stok }}</td>
            </tr>
          </template>
        </v-data-table-server>
      </v-card-text>

      <div v-if="multi">
        <v-divider />
        <v-card-actions class="dialog-footer">
          <v-spacer />
          <v-btn size="small" @click="$emit('close')">Batal</v-btn>
          <v-btn
            size="small"
            variant="flat"
            class="btn-primary-red"
            @click="selectAndClose(null)"
            :disabled="selected.length === 0"
          >
            Pilih {{ selected.length > 0 ? `(${selected.length})` : "" }} Item
          </v-btn>
        </v-card-actions>
      </div>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.dialog-card {
  font-size: 12px;
  border-radius: 12px;
  overflow: hidden;
}

/* Toolbar merah polos */
.modal-toolbar {
  background-color: #b71c1c !important;
  color: #ffffff !important;
}
.modal-toolbar :deep(.v-toolbar-title),
.modal-toolbar :deep(.v-btn),
.modal-toolbar :deep(.v-icon) {
  color: #ffffff !important;
}

/* Body: tabel mengisi sisa ruang, footer paging tetap terlihat */
.modal-body {
  min-height: 0;
  overflow: hidden;
}

/* Search field */
.search-input :deep(.v-field) {
  border-radius: 8px;
}
.search-input :deep(.v-field--focused .v-field__outline) {
  color: #b71c1c !important;
}
.search-input :deep(.v-field--focused .v-label) {
  color: #b71c1c !important;
}
.search-input :deep(.v-icon) {
  color: rgba(183, 28, 28, 0.7);
}

/* Tabel */
.desktop-table {
  font-size: 11px;
  min-height: 0;
}

/* Wrapper yang scroll (bukan height:100%), header fixed tetap menempel */
.desktop-table :deep(.v-table__wrapper) {
  flex: 1 1 auto;
  min-height: 0;
}

.desktop-table :deep(td),
.desktop-table :deep(th) {
  padding: 0 8px !important;
  height: 28px !important;
}

.desktop-table :deep(thead tr th) {
  background-color: #c62828 !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 10.5px !important;
  border-bottom: none !important;
}
/* Checkbox "pilih semua" (mode multi) putih di atas header merah */
.desktop-table :deep(thead tr th .v-icon),
.desktop-table :deep(thead tr th .v-selection-control) {
  color: #ffffff !important;
}

/* Baris */
.product-row {
  cursor: pointer;
  transition: background-color 0.12s ease;
}
.desktop-table :deep(tbody tr:nth-child(even)) {
  background-color: rgba(183, 28, 28, 0.02);
}
.desktop-table :deep(tbody tr:hover) {
  background-color: rgba(183, 28, 28, 0.08) !important;
}
.desktop-table :deep(tbody tr:active) {
  background-color: rgba(183, 28, 28, 0.14) !important;
}

/* Loading bar tabel */
.desktop-table :deep(.v-progress-linear) {
  color: #b71c1c !important;
}

/* Tombol utama footer */
.btn-primary-red {
  background-color: #b71c1c !important;
  color: #ffffff !important;
}
.btn-primary-red:hover {
  background-color: #9b1717 !important;
}

/* Footer pagination */
.desktop-table :deep(.v-data-table-footer) {
  display: flex;
  align-items: center;
  padding: 10px 16px !important;
  background-color: rgba(183, 28, 28, 0.03);
  border-top: 2px solid rgba(183, 28, 28, 0.15);
  font-size: 12px;
}
.desktop-table :deep(.v-data-table-footer__items-per-page) {
  margin-right: auto;
  gap: 8px;
}
.desktop-table :deep(.v-data-table-footer__items-per-page .v-select) {
  max-width: 92px;
}
.desktop-table :deep(.v-data-table-footer__items-per-page .v-field__input) {
  padding-right: 4px;
  min-width: 0;
}
.desktop-table :deep(.v-data-table-footer__items-per-page .v-field) {
  border-radius: 8px;
  background-color: rgba(183, 28, 28, 0.05);
}
.desktop-table :deep(.v-data-table-footer__items-per-page .v-field__outline) {
  color: rgba(183, 28, 28, 0.25) !important;
}
.desktop-table :deep(.v-data-table-footer__info) {
  font-weight: 600;
  color: rgba(0, 0, 0, 0.65);
  margin: 0 16px;
}
.desktop-table :deep(.v-data-table-footer__pagination) {
  gap: 4px;
}
.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon) {
  background-color: rgba(183, 28, 28, 0.06);
  border-radius: 8px !important;
  min-width: 32px !important;
  width: 32px;
  height: 32px;
  transition: all 0.15s ease;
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
.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon.v-btn--disabled) {
  background-color: rgba(0, 0, 0, 0.03);
  opacity: 0.4;
}
.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon.v-btn--disabled .v-icon) {
  color: rgba(0, 0, 0, 0.3);
}
</style>
