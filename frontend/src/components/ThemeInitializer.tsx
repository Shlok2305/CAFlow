"use client";
import { useEffect } from "react";
export default function ThemeInitializer() {
  useEffect(() => {
    const saved = localStorage.getItem("caflow-theme");
    document.documentElement.dataset.theme = saved === "dark" || saved === "light"
      ? saved : window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }, []);
  return null;
}
