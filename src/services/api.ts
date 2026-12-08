import axios, { type AxiosInstance, type InternalAxiosRequestConfig } from "axios";
import { useAuthStore } from "@/stores/authStore";

// --- AWAL PERUBAHAN ---

// 1. Dapatkan base path / URL dari environment variable
const customApiBase = import.meta.env.VITE_API_BASE_URL;
const APP_BASE_PATH = import.meta.env.BASE_URL;

const cleanBase = APP_BASE_PATH.endsWith("/") ? APP_BASE_PATH.slice(0, -1) : APP_BASE_PATH;

let API_BASE_URL = `${cleanBase}/api`;
if (customApiBase) {
  const cleanCustom = customApiBase.endsWith("/") ? customApiBase.slice(0, -1) : customApiBase;
  API_BASE_URL = cleanCustom.endsWith("/api") ? cleanCustom : `${cleanCustom}/api`;
}

// --- AKHIR PERUBAHAN ---

// Buat instance Axios dengan tipe yang jelas
const api: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
});

// Buat Interceptor dengan parameter yang sudah diberi tipe
api.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    // Ambil store. Pinia akan menangani inisialisasi jika diperlukan.
    const authStore = useAuthStore();
    const token = authStore.token;

    // Jika token ada, tambahkan ke header
    if (token) {
      // Pastikan headers tidak undefined sebelum diakses
      if (config.headers) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    }

    return config;
  },
  (error) => {
    // Lakukan sesuatu jika ada error pada request
    return Promise.reject(error);
  }
);

// Endpoint login: 401 di sini artinya kredensial salah, bukan sesi habis
const AUTH_ENDPOINTS: readonly string[] = [
  "/auth/login",
  "/auth/select-branch",
  "/auth/change-expired-password",
  "/auth-pin/validate",
];

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const authStore = useAuthStore();
    const url: string = error.config?.url ?? "";
    const isAuthCall = AUTH_ENDPOINTS.some((endpoint) => url.includes(endpoint));

    // Sesi baru dianggap habis bila memang ada token yang ditolak server
    if (error.response?.status === 401 && authStore.token && !isAuthCall) {
      authStore.isSessionExpired = true;
    }
    // Untuk endpoint auth, komponen yang menangani error-nya di blok catch
    return Promise.reject(error);
  }
);

export default api;
