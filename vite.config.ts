import dayjs from "dayjs";
import { resolve } from "path";
import { ConfigEnv, defineConfig, loadEnv, UserConfig } from "vite";

import { wrapperEnv } from "./build/getEnv";
import { createVitePlugins } from "./build/plugins";
import { editorApiRangePlugin } from "./build/editorApiRangePlugin";
import { projectAssetsPlugin } from "./build/projectAssetsPlugin";
import { createProxy } from "./build/proxy";
import pkg from "./package.json";

const { dependencies, devDependencies, name, version } = pkg;
const __APP_INFO__ = {
  pkg: { dependencies, devDependencies, name, version },
  lastBuildTime: dayjs().format("YYYY-MM-DD HH:mm:ss")
};

// @see: https://vitejs.dev/config/
export default defineConfig(({ mode }: ConfigEnv): UserConfig => {
  const root = process.cwd();
  const env = loadEnv(mode, root);
  const viteEnv = wrapperEnv(env);

  // 根据 mode 或 VITE_APP_TYPE 设置输出目录（docker.v2 没有 .tenant 后缀）
  const getOutDir = (mode: string): string => {
    const fromMode = mode.match(/\.(owner|tenant)/)?.[1];
    const appType = fromMode || String(viteEnv.VITE_APP_TYPE || "").trim();
    if (appType === "owner" || appType === "tenant") {
      return `dist-${appType}`;
    }
    return "dist";
  };

  return {
    base: viteEnv.VITE_PUBLIC_PATH,
    root,
    resolve: {
      alias: {
        "@": resolve(__dirname, "./src"),
        "vue-i18n": "vue-i18n/dist/vue-i18n.cjs.js"
      }
    },
    define: {
      __APP_INFO__: JSON.stringify(__APP_INFO__)
    },
    css: {
      preprocessorOptions: {
        scss: {
          api: "modern-compiler",
          // 只引入变量、mixin、函数等不生成实际CSS的内容，避免重复打包
          additionalData: `@use "@/styles/element-ui/variables.scss" as *; @use "@/styles/variables/index.scss" as *;`
        }
      }
    },
    server: {
      host: true,
      port: viteEnv.VITE_PORT,
      open: viteEnv.VITE_OPEN,
      cors: true,
      // Load proxy configuration from .env.development
      proxy: createProxy(viteEnv.VITE_PROXY),
      // QA 脚本 / Playwright 产物目录不参与文件监听：Windows 上监听正在写入的文件会抛 EBUSY 并让 Vite 整个进程崩溃。
      watch: {
        ignored: ["**/qa-run/**", "**/.playwright-mcp/**"]
      }
    },
    plugins: [...createVitePlugins(viteEnv), projectAssetsPlugin(), editorApiRangePlugin()],
    esbuild: {
      pure: viteEnv.VITE_DROP_CONSOLE ? ["console.log", "debugger"] : []
    },
    build: {
      outDir: getOutDir(mode),
      // minify: "esbuild",
      // esbuild 打包更快，但是不能去除 console.log，terser打包慢，但能去除 console.log
      minify: "terser",
      terserOptions: {
        compress: {
          drop_console: viteEnv.VITE_DROP_CONSOLE,
          drop_debugger: true
        }
      },
      sourcemap: false,
      // 禁用 gzip 压缩大小报告，可略微减少打包时间
      reportCompressedSize: false,
      // 规定触发警告的 chunk 大小
      chunkSizeWarningLimit: 2000,
      rollupOptions: {
        output: {
          // Static resource classification and packaging
          chunkFileNames: "assets/js/[name]-[hash].js",
          entryFileNames: "assets/js/[name]-[hash].js",
          assetFileNames: "assets/[ext]/[name]-[hash].[ext]"
        }
      }
    }
  };
});
