import axios, { isAxiosError } from "axios";

const api = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api/v1",
  headers: {
    "Content-Type": "application/json",
  },
  withCredentials: true,
});

let lastSessionCheck = 0;
api.interceptors.response.use(response => response, error => {
  if (typeof window !== "undefined" && isAxiosError(error) && error.response?.status === 401 &&
      error.config?.url?.startsWith("/businesses") && Date.now() - lastSessionCheck > 3000) {
    lastSessionCheck = Date.now();
    window.dispatchEvent(new Event("caflow-session-check"));
  }
  return Promise.reject(error);
});

export default api;
