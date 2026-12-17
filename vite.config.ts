import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

export default defineConfig({
  // 本地开发默认 '/'；GitHub Actions 部署 GitHub Pages 时通过 VITE_BASE_PATH='/nbaCompany/' 自动切换子路径
  base: `${(process.env.VITE_BASE_PATH || '').replace(/\/+$/, '')}/`,
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  worker: {
    format: 'es',
  },
  build: {
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks(id) {
          // 1. Rollup commonjsHelpers 与核心运行时独立归入 vendor-core，彻底消除 vendor-core <-> vendor-charts 循环分包
          if (
            id.includes('commonjsHelpers') ||
            /node_modules\/(react|react-dom|scheduler|zustand|lucide-react|idb)\//.test(id)
          ) {
            return 'vendor-core';
          }
          // 2. Recharts 及其完整依赖子树归入 vendor-charts（仅打开详情抽屉雷达图时按需懒加载，首屏 0 预载）
          if (
            /node_modules\/(recharts|recharts-scale|victory-vendor|d3-|lodash|decimal\.js-light|eventemitter3|react-smooth|react-is|prop-types|clsx)\//.test(
              id
            )
          ) {
            return 'vendor-charts';
          }
          // 3. Three.js 按 WebGPU/TSL、Core 与 WebGL 三层拆分，全量随 3D 舞台/播报室异步按需加载
          if (
            id.includes('node_modules/three/build/three.webgpu') ||
            id.includes('node_modules/three/build/three.tsl')
          ) {
            return 'vendor-three-webgpu';
          }
          if (id.includes('node_modules/three/build/three.core')) {
            return 'vendor-three-core';
          }
          if (id.includes('node_modules/three/')) {
            return 'vendor-three-webgl';
          }
          // 3b. Rust-WASM Rapier3D 物理引擎独立拆包（仅进入 3D 播报室时按需异步懒加载，首屏 0 预载！）
          if (id.includes('node_modules/@dimforge/rapier3d-compat')) {
            return 'vendor-rapier';
          }
          // 4. 静态数据库与核心引擎域拆分（era-*.json / historicalDraftClasses / starEraTimeline / playerBioMeta 全由 Vite 自然按动态 import() 拆包，首屏 0 预载！）
          if (id.includes('src/data/historicalPlayers')) {
            return 'data-historical';
          }
          if (id.includes('src/domain/glossary')) {
            return 'data-glossary';
          }
          if (
            id.includes('src/domain/') ||
            /src\/data\/(cbaConstants|coaches|teams|realBenchCatalog|staffMarket|playerMedia)/.test(
              id
            )
          ) {
            return 'data-league';
          }
          // 4b. SimCast 3D 专属空间轨迹、物理与双引擎审计模块独立归入 sim-spatial（仅进入 3D 播报室按需懒加载，首屏 0 预载；
          //     courtGeometry.ts 因 simEngine.ts 常规赛模拟直接依赖而保留在 sim-engine，避免反向拉起 sim-spatial 预载）
          if (
            /src\/engine\/(spatialMatchEngine|engineAuditLog|basketballMotionGrammar|rapierPhysicsWorld|tacticalFlowPlanner)\b/.test(
              id
            ) ||
            /src\/data\/(generated\/)?tacticalFlowTemplates\.json/.test(id)
          ) {
            return 'sim-spatial';
          }
          if (id.includes('src/engine/') || id.includes('src/data/initialLeague')) {
            return 'sim-engine';
          }
        },
      },
    },
  },
  server: {
    port: 5173,
  },
});
