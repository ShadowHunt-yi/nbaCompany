import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  FolderOpen,
  HardDrive,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  deleteSaveSlot,
  listSaveSlots,
  parseSavePayload,
  serializeSavePayload,
  type SaveSlotMeta,
} from '@/storage/saveRepository';
import { useGameStore } from '@/store/useGameStore';
import { Button } from '@/components/primitives/Button';
import { cn } from '@/utils/cn';

export const SaveManagerModal: React.FC = () => {
  const open = useGameStore((s) => s.saveModalOpen);
  const setOpen = useGameStore((s) => s.setSaveModalOpen);
  const hasCompletedOnboarding = useGameStore((s) => s.hasCompletedOnboarding);
  const league = useGameStore((s) => s.league);
  const mode = useGameStore((s) => s.mode);
  const tradeHistory = useGameStore((s) => s.tradeHistory);
  const lastSavedAt = useGameStore((s) => s.lastSavedAt);
  const saveManualSlot = useGameStore((s) => s.saveManualSlot);
  const loadSaveSlot = useGameStore((s) => s.loadSaveSlot);
  const importSavePayload = useGameStore((s) => s.importSavePayload);

  const [slots, setSlots] = useState<SaveSlotMeta[]>([]);
  const [slotName, setSlotName] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [pendingConfirmKey, setPendingConfirmKey] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    if (!pendingConfirmKey) return;
    const timer = window.setTimeout(() => setPendingConfirmKey(null), 3000);
    return () => window.clearTimeout(timer);
  }, [pendingConfirmKey]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshSlots = async () => {
    try {
      const list = await listSaveSlots();
      if (mountedRef.current) setSlots(list);
    } catch (err) {
      if (mountedRef.current) {
        setImportError(err instanceof Error ? err.message : '读取本地存档列表失败');
      }
    }
  };

  // 仅在弹窗打开瞬间初始化默认存档名，防止后台 league 变动覆盖玩家正在输入的自定义名称
  useEffect(() => {
    if (!open) return;
    const latestLeague = useGameStore.getState().league;
    const team = latestLeague.teams[latestLeague.userTeamId];
    setSlotName(
      `${team?.name ?? ''} ${latestLeague.capRules.seasonLabel} (${team?.wins ?? 0}-${team?.losses ?? 0})`
    );
    setImportError(null);
    setPendingConfirmKey(null);
    void refreshSlots();
  }, [open]);

  // Escape 快捷键关闭存档弹窗（若上层抽屉或速查面板开启则交由上层优先处理）
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const st = useGameStore.getState();
        if (st.commandPaletteOpen || st.drawerStack.length > 0) return;
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setOpen]);

  if (!open) return null;

  const handleSaveNew = async () => {
    const id = `slot-${Date.now()}`;
    await saveManualSlot(id, slotName.trim() || '未命名王朝存档');
    await refreshSlots();
  };

  const handleOverwriteSlot = async (slot: SaveSlotMeta) => {
    await saveManualSlot(slot.slotId, slot.name);
    await refreshSlots();
  };

  const handleDelete = async (slotId: string) => {
    try {
      await deleteSaveSlot(slotId);
      await refreshSlots();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '删除存档失败');
    }
  };

  const handleExportJson = () => {
    const json = serializeSavePayload({
      version: 1,
      mode,
      league,
      tradeHistory,
    });
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dynasty-${league.userTeamId.toLowerCase()}-${league.seasonYear}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleLoadSlot = async (slotId: string) => {
    setImportError(null);
    const ok = await loadSaveSlot(slotId);
    if (!ok) {
      setImportError('读取存档失败：该档位可能已损坏或数据结构不完整。');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const payload = parseSavePayload(text);
      importSavePayload(payload);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '导入失败，请确认 JSON 文件完整');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
      className="fixed inset-0 z-[var(--z-modal)] bg-[#04060A]/80 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-manager-modal-title"
        className="w-full max-w-[640px] max-h-[92vh] flex flex-col gm-elevated border border-[var(--border-gold)]/50 overflow-hidden"
      >
        <div className="px-5 py-3.5 shrink-0 bg-[#090C14] border-b border-white/10 flex items-center justify-between">
          <div
            id="save-manager-modal-title"
            className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]"
          >
            <HardDrive className="w-4 h-4 text-[var(--accent-gold)]" />
            <span>王朝存档管理（IndexedDB 本地持久化 + JSON 备份）</span>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="关闭存档管理"
            className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 flex-1 min-h-0 overflow-y-auto">
          {/* 新建手动存档（冷启动尚未建档时禁止写入/覆盖，严防用默认 0-0 湖人覆盖玩家真实王朝存档！） */}
          <div className="rounded-xl bg-black/45 border border-white/10 p-3.5 space-y-2.5">
            {hasCompletedOnboarding ? (
              <>
                <div className="text-xs font-semibold text-[var(--accent-gold-hover)]">
                  保存当前王朝进度
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={slotName}
                    onChange={(e) => setSlotName(e.target.value)}
                    placeholder="输入存档名称..."
                    className="flex-1 h-9 px-3 rounded-lg bg-[var(--bg-deep)] border border-white/15 text-xs text-[var(--text-primary)]"
                  />
                  <Button variant="gold" size="sm" onClick={handleSaveNew}>
                    <Save className="w-3.5 h-3.5" />
                    <span>写入新档位</span>
                  </Button>
                </div>
              </>
            ) : (
              <div className="text-xs text-[var(--text-secondary)]">
                当前位于主菜单（尚未进入王朝存档）：可在此直接<strong className="text-[var(--accent-gold-hover)]">读取已有档位</strong>或<strong className="text-[var(--accent-gold-hover)]">导入 .JSON 备份</strong>。
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {hasCompletedOnboarding && (
                <Button variant="secondary" size="sm" onClick={handleExportJson}>
                  <Download className="w-3.5 h-3.5" />
                  <span>导出 .JSON 备份</span>
                </Button>
              )}
              <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()}>
                <Upload className="w-3.5 h-3.5" />
                <span>导入 .JSON 恢复</span>
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept=".json"
                onChange={handleImportFile}
                className="hidden"
              />
              {importError && <span className="text-xs text-[#FCA5A5]">{importError}</span>}
            </div>
          </div>

          {/* 已有存档列表 */}
          <div className="space-y-2 max-h-[290px] overflow-y-auto pr-1">
            <div className="text-xs font-semibold text-[var(--text-secondary)] flex items-center justify-between gap-2">
              <span>本地存档槽位（每次比赛、交易、选队与推进均自动写入自动存档）</span>
              {lastSavedAt && (
                <span className="text-[11px] font-mono-code text-[#6EE7A8]">
                  最近保存 {lastSavedAt}
                </span>
              )}
            </div>
            {slots.length === 0 ? (
              <div className="rounded-xl bg-black/30 border border-white/8 p-6 text-center text-xs text-[var(--text-muted)]">
                暂无本地存档，点击上方「写入新档位」或模拟一场比赛即可自动创建。
              </div>
            ) : (
              slots.map((slot) => (
                <div
                  key={slot.slotId}
                  className="rounded-xl bg-black/45 border border-white/10 px-3.5 py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                        {slot.name}
                      </span>
                      {slot.isAutoSave && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)] border border-[var(--border-gold)] shrink-0">
                          自动存档
                        </span>
                      )}
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/8 text-[var(--text-secondary)] shrink-0">
                        {slot.mode === 'pro' ? '专业模式' : '简易模式'}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                      {slot.teamLabel} · {slot.seasonLabel} ({slot.record}) · {slot.currentDate}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {hasCompletedOnboarding && !slot.isAutoSave && (() => {
                      const owKey = `overwrite:${slot.slotId}`;
                      const confirmingOw = pendingConfirmKey === owKey;
                      return (
                        <Button
                          variant={confirmingOw ? 'danger' : 'secondary'}
                          size="sm"
                          onClick={() => {
                            if (!confirmingOw) {
                              setPendingConfirmKey(owKey);
                              return;
                            }
                            setPendingConfirmKey(null);
                            void handleOverwriteSlot(slot);
                          }}
                          title={
                            confirmingOw
                              ? '再次点击确认用当前进度覆盖该存档（3 秒后自动取消）'
                              : '用当前最新进度覆盖该档位'
                          }
                        >
                          <Save
                            className={cn(
                              'w-3.5 h-3.5',
                              confirmingOw ? 'text-[#FCA5A5]' : 'text-[#6EE7A8]'
                            )}
                          />
                          <span>{confirmingOw ? '确认覆盖?' : '覆盖'}</span>
                        </Button>
                      );
                    })()}
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleLoadSlot(slot.slotId)}
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                      <span>读档</span>
                    </Button>
                    {!slot.isAutoSave && (() => {
                      const delKey = `delete:${slot.slotId}`;
                      const confirmingDel = pendingConfirmKey === delKey;
                      return confirmingDel ? (
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => {
                            setPendingConfirmKey(null);
                            void handleDelete(slot.slotId);
                          }}
                          title="再次点击永久删除该存档（3 秒后自动取消）"
                        >
                          <span>确认删除?</span>
                        </Button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setPendingConfirmKey(delKey)}
                          aria-label="删除存档"
                          title="删除该存档槽位"
                          className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--text-muted)] hover:text-[#F06060] hover:bg-[#F06060]/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      );
                    })()}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
