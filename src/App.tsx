import React, { Suspense, lazy, useEffect, useState } from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { ErrorBoundary } from '@/components/layout/ErrorBoundary';
import type { SceneStage } from '@/components/three/ArenaWebGPUBackdrop';
import { parseRouteFromPathname, useGameStore, type RouteId } from '@/store/useGameStore';
import type { OnboardingStage } from '@/features/onboarding/CinematicOnboarding';

// 按路由、开场舞台、3D 球馆背景与重型弹窗全量代码拆分，避免首屏预加载 Three.js / Recharts / 历史库
const ArenaWebGPUBackdrop = lazy(() =>
  import('@/components/three/ArenaWebGPUBackdrop').then((m) => ({ default: m.ArenaWebGPUBackdrop }))
);
const CinematicOnboarding = lazy(() =>
  import('@/features/onboarding/CinematicOnboarding').then((m) => ({
    default: m.CinematicOnboarding,
  }))
);
const OverviewPage = lazy(() =>
  import('@/features/overview/OverviewPage').then((m) => ({ default: m.OverviewPage }))
);
const RosterPage = lazy(() =>
  import('@/features/roster/RosterPage').then((m) => ({ default: m.RosterPage }))
);
const TradePage = lazy(() =>
  import('@/features/trade/TradePage').then((m) => ({ default: m.TradePage }))
);
const DraftPage = lazy(() =>
  import('@/features/draft/DraftPage').then((m) => ({ default: m.DraftPage }))
);
const TacticsPage = lazy(() =>
  import('@/features/tactics/TacticsPage').then((m) => ({ default: m.TacticsPage }))
);
const SchedulePage = lazy(() =>
  import('@/features/schedule/SchedulePage').then((m) => ({ default: m.SchedulePage }))
);
const GlossaryPage = lazy(() =>
  import('@/features/glossary/GlossaryPage').then((m) => ({ default: m.GlossaryPage }))
);
const RightContextDrawer = lazy(() =>
  import('@/components/layout/RightContextDrawer').then((m) => ({ default: m.RightContextDrawer }))
);
const SimCastModal = lazy(() =>
  import('@/features/simcast/SimCastModal').then((m) => ({ default: m.SimCastModal }))
);
const QuickSimModal = lazy(() =>
  import('@/features/simcast/QuickSimModal').then((m) => ({ default: m.QuickSimModal }))
);
const SaveManagerModal = lazy(() =>
  import('@/features/saves/SaveManagerModal').then((m) => ({ default: m.SaveManagerModal }))
);
const CommandPalette = lazy(() =>
  import('@/components/search/CommandPalette').then((m) => ({ default: m.CommandPalette }))
);

const RouteLoadingFallback: React.FC = () => (
  <div className="w-full h-48 flex items-center justify-center">
    <div className="flex items-center gap-2.5 text-xs font-mono-code tracking-wider text-[var(--accent-gold-hover)]">
      <span className="w-2 h-2 rounded-full bg-[var(--accent-gold)] animate-pulse" />
      <span>LOADING MODULE...</span>
    </div>
  </div>
);

export const App: React.FC = () => {
  const league = useGameStore((s) => s.league);
  const activeRoute = useGameStore((s) => s.activeRoute);
  const hasCompletedOnboarding = useGameStore((s) => s.hasCompletedOnboarding);
  const activeSimCastGameId = useGameStore((s) => s.activeSimCastGameId);
  const activePlayoffSimCastSeriesId = useGameStore((s) => s.activePlayoffSimCastSeriesId);
  const quickSimResult = useGameStore((s) => s.quickSimResult);
  const saveModalOpen = useGameStore((s) => s.saveModalOpen);
  const commandPaletteOpen = useGameStore((s) => s.commandPaletteOpen);
  const hasDrawerOpen = useGameStore((s) => s.drawerStack.length > 0);

  const closeSimCast = useGameStore((s) => s.closeSimCast);
  const closeQuickSim = useGameStore((s) => s.closeQuickSim);
  const runQuickSim = useGameStore((s) => s.runQuickSim);
  const applySimulationResult = useGameStore((s) => s.applySimulationResult);
  const commitPlayoffSimResult = useGameStore((s) => s.commitPlayoffSimResult);
  const setCommandPaletteOpen = useGameStore((s) => s.setCommandPaletteOpen);

  const [onboardingStage, setOnboardingStage] = useState<OnboardingStage>('curtain');
  // 冷启动主菜单默认中性冠军金 3D 氛围光（绝不预设任何球队色！）
  const [previewAccentHex, setPreviewAccentHex] = useState('#D4AF37');

  // 返回开场菜单时始终复位至主菜单幕布（避免读档前停在 Step 2/3 后重开卡在旧步骤）
  useEffect(() => {
    if (!hasCompletedOnboarding) {
      setOnboardingStage('curtain');
      setPreviewAccentHex('#D4AF37');
      return;
    }
    const teamColor = league.teams[league.userTeamId]?.colors.primary;
    if (teamColor) setPreviewAccentHex(teamColor);
  }, [hasCompletedOnboarding, league.userTeamId, league.teams]);

  // 进入主控台后空闲预热 Rapier3D WASM（绝不阻塞冷启动开场 TTI，点开 2K 虚拟播报即刻零等待！）
  useEffect(() => {
    if (!hasCompletedOnboarding) return;
    const timer = window.setTimeout(() => {
      void import('@/engine/rapierPhysicsWorld').then((m) => m.ensureRapierReady());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [hasCompletedOnboarding]);

  // 全局 Cmd/Ctrl + K 呼出全库速查面板（冷启动未建档前或全屏球员卡赏析模态开启时拦截）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (document.querySelector('[data-modal-layer="inspector"]')) return;
        const st = useGameStore.getState();
        if (!st.hasCompletedOnboarding) return;
        setCommandPaletteOpen(!st.commandPaletteOpen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setCommandPaletteOpen]);

  // 浏览器前进/后退路由同步（兼容根路径 '/' 与 GitHub Pages 子路径 '/nbaCompany/'）
  useEffect(() => {
    const syncFromPath = () => {
      const target: RouteId = parseRouteFromPathname(window.location.pathname);
      useGameStore.setState({
        activeRoute: target,
      });
    };
    window.addEventListener('popstate', syncFromPath);
    return () => window.removeEventListener('popstate', syncFromPath);
  }, []);

  const renderPage = () => {
    switch (activeRoute) {
      case 'overview':
        return <OverviewPage />;
      case 'roster':
        return <RosterPage />;
      case 'trade':
        return <TradePage />;
      case 'draft':
        return <DraftPage />;
      case 'tactics':
        return <TacticsPage />;
      case 'schedule':
        return <SchedulePage />;
      case 'glossary':
        return <GlossaryPage />;
    }
  };

  const sceneStage: SceneStage = hasCompletedOnboarding ? 'hud-ambient' : onboardingStage;
  const pauseBackdrop = Boolean(
    activeSimCastGameId || activePlayoffSimCastSeriesId || quickSimResult || saveModalOpen
  );
  const hasMoreUpcoming =
    league.phase === 'REGULAR_SEASON' &&
    league.schedule.some((g) => g.status === 'upcoming');

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[var(--bg-deep)]">
      {/* 持久化 WebGPU / Three.js 3D 球馆雕塑级画布（懒加载不阻塞首屏，进入全屏 SimCast/弹窗时自动挂起 0% GPU 占用） */}
      <Suspense fallback={null}>
        <ArenaWebGPUBackdrop
          accentHex={previewAccentHex}
          stage={sceneStage}
          paused={pauseBackdrop}
        />
      </Suspense>

      {!hasCompletedOnboarding ? (
        <ErrorBoundary fallbackTitle="开场向导加载异常">
          <Suspense
            fallback={
              <div className="relative z-10 h-screen w-screen flex items-center justify-center">
                <div className="flex items-center gap-2.5 text-xs font-mono-code tracking-[0.2em] text-[var(--accent-gold-hover)]">
                  <span className="w-2 h-2 rounded-full bg-[var(--accent-gold)] animate-pulse" />
                  <span>ENTERING DYNASTY 2027 ARENA...</span>
                </div>
              </div>
            }
          >
            <CinematicOnboarding
              stage={onboardingStage}
              onStageChange={setOnboardingStage}
              onPreviewAccentChange={setPreviewAccentHex}
            />
          </Suspense>
        </ErrorBoundary>
      ) : (
        <AppShell>
          <ErrorBoundary key={activeRoute} fallbackTitle="页面模块加载失败">
            <Suspense fallback={<RouteLoadingFallback />}>{renderPage()}</Suspense>
          </ErrorBoundary>
        </AppShell>
      )}

      {/* 统一右侧上下文栈抽屉（仅打开时按需挂载，避免空载订阅与首屏加载 Recharts） */}
      {hasDrawerOpen && (
        <ErrorBoundary fallbackTitle="详情抽屉加载失败">
          <Suspense fallback={null}>
            <RightContextDrawer />
          </Suspense>
        </ErrorBoundary>
      )}

      {/* NBA 2K 虚拟播报模拟室（常规赛 & 季后赛单场，显式绑定 key 确保切场自动重置全部播报状态） */}
      {activeSimCastGameId && (
        <ErrorBoundary key={`eb-reg-${activeSimCastGameId}`} fallbackTitle="虚拟播报室加载异常">
          <Suspense fallback={null}>
            <SimCastModal
              key={`reg-${activeSimCastGameId}`}
              gameId={activeSimCastGameId}
              onFinish={applySimulationResult}
              onClose={closeSimCast}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {activePlayoffSimCastSeriesId && (
        <ErrorBoundary key={`eb-po-${activePlayoffSimCastSeriesId}`} fallbackTitle="季后赛虚拟播报室加载异常">
          <Suspense fallback={null}>
            <SimCastModal
              key={`po-${activePlayoffSimCastSeriesId}`}
              playoffSeriesId={activePlayoffSimCastSeriesId}
              onFinish={(sim) => commitPlayoffSimResult(activePlayoffSimCastSeriesId, sim)}
              onClose={closeSimCast}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {/* 直接模拟终场速报弹窗 */}
      {quickSimResult && (
        <ErrorBoundary fallbackTitle="战报弹窗加载失败">
          <Suspense fallback={null}>
            <QuickSimModal
              sim={quickSimResult}
              onSimNext={hasMoreUpcoming ? () => runQuickSim() : undefined}
              onClose={closeQuickSim}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {/* IndexedDB 本地多槽位与 JSON 存档管理（关闭态零挂载零订阅） */}
      {saveModalOpen && (
        <ErrorBoundary fallbackTitle="存档管理加载失败">
          <Suspense fallback={null}>
            <SaveManagerModal />
          </Suspense>
        </ErrorBoundary>
      )}

      {/* 全局 Cmd/Ctrl + K 全库速查面板（关闭态零挂载零订阅） */}
      {commandPaletteOpen && (
        <ErrorBoundary fallbackTitle="全局速查面板加载失败">
          <Suspense fallback={null}>
            <CommandPalette />
          </Suspense>
        </ErrorBoundary>
      )}
    </div>
  );
};

export default App;
