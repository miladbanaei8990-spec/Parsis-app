import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// نشانی‌ها نسبی‌اند تا اپ زیر هر نام ریپویی روی GitHub Pages کار کند
export default defineConfig({ base: "./", plugins: [react()], build: { chunkSizeWarningLimit: 900 } });
