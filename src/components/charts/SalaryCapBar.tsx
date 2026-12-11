import React from 'react';
import { formatMoney, getCapTier, getCapTierLabel, type LeagueCapRules } from '@/domain';
import { Term } from '@/components/glossary/Term';

interface SalaryCapBarProps {
  payroll: number;
  capRules: LeagueCapRules;
  projectedPayroll?: number;
  hardCapped?: boolean;
  compact?: boolean;
}

/**
 * 球队薪资帽四档红线可视化进度条
 * 每一档（薪资帽线 / 奢侈税线 / 第一土豪线 / 第二土豪线）均内置 <Term> 悬停/点击释义
 */
export const SalaryCapBar: React.FC<SalaryCapBarProps> = ({
  payroll,
  capRules,
  projectedPayroll,
  hardCapped,
  compact = false,
}) => {
  const maxScale = Math.max(capRules.secondApron * 1.14, payroll * 1.06, (projectedPayroll ?? 0) * 1.06);
  const toPct = (v: number) => Math.min(100, Math.max(0, (v / maxScale) * 100));

  const tier = getCapTier(projectedPayroll ?? payroll, capRules);
  const tierInfo = getCapTierLabel(tier);

  const barColor =
    tier === 'second-apron'
      ? 'var(--status-danger)'
      : tier === 'first-apron'
        ? '#E07B38'
        : tier === 'luxury-tax'
          ? 'var(--status-warning)'
          : tier === 'over-cap'
            ? 'var(--accent-team)'
            : 'var(--status-success)';

  const markers = [
    { id: 'salary-cap', label: '薪资帽', value: capRules.salaryCap, color: '#5896F7' },
    { id: 'luxury-tax', label: '奢侈税线', value: capRules.luxuryTax, color: '#E0A938' },
    { id: 'first-apron', label: '第一土豪线', value: capRules.firstApron, color: '#E07B38' },
    { id: 'second-apron', label: '第二土豪线', value: capRules.secondApron, color: '#EB5E5E' },
  ];

  const effectivePayroll = projectedPayroll ?? payroll;
  const capSpace = Math.max(0, capRules.salaryCap - effectivePayroll);

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2.5">
        <div className="flex items-baseline gap-2.5">
          <span className="font-display text-2xl font-bold tabular-nums text-[var(--text-primary)]">
            {formatMoney(projectedPayroll ?? payroll)}
          </span>
          {projectedPayroll !== undefined && projectedPayroll !== payroll && (
            <span className="text-xs text-[var(--text-secondary)] tabular-nums">
              （原 {formatMoney(payroll)}）
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 text-xs">
          {hardCapped && (
            <span className="px-2 py-0.5 rounded bg-[#EB5E5E]/15 border border-[#EB5E5E]/35 text-[#F69494] font-medium">
              <Term id="hard-cap">硬帽锁定</Term>
            </span>
          )}
          <span
            className="px-2 py-0.5 rounded font-medium border"
            style={{
              backgroundColor: 'rgba(255,255,255,0.04)',
              borderColor: 'var(--border-strong)',
              color: barColor,
            }}
          >
            <Term id={tierInfo.glossaryId}>{tierInfo.label}</Term>
          </span>
        </div>
      </div>

      {/* 进度条主体 + 红线锚标 */}
      <div className="relative h-4 rounded-md bg-[var(--bg-deep)] border border-[var(--border-subtle)] overflow-hidden">
        <div
          className="h-full transition-all duration-300"
          style={{
            width: `${toPct(projectedPayroll ?? payroll)}%`,
            backgroundColor: barColor,
            opacity: 0.82,
          }}
        />
        {markers.map((m) => (
          <div
            key={m.id}
            style={{ left: `${toPct(m.value)}%` }}
            className="absolute top-0 bottom-0 w-[1.5px] bg-white/55 pointer-events-none"
          />
        ))}
      </div>

      {/* 四档红线可点击术语刻度卡 */}
      {!compact && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 mt-3">
          {markers.map((m) => {
            const diff = (projectedPayroll ?? payroll) - m.value;
            const over = diff >= 0;
            return (
              <div
                key={m.id}
                className="rounded-lg bg-[var(--bg-deep)]/70 border border-[var(--border-subtle)] px-2.5 py-2"
              >
                <div className="flex items-center justify-between gap-1 text-xs">
                  <span className="flex items-center gap-1.5 text-[var(--text-primary)] font-medium">
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: m.color }}
                    />
                    <Term id={m.id}>{m.label}</Term>
                  </span>
                  <span className="font-mono-code text-[11px] text-[var(--text-secondary)] tabular-nums">
                    {formatMoney(m.value)}
                  </span>
                </div>
                <div
                  className={`mt-1 text-[11px] tabular-nums ${
                    over ? 'text-[#F69494]' : 'text-[var(--status-success)]'
                  }`}
                >
                  {over ? `超出 +${formatMoney(diff)}` : `剩余 ${formatMoney(-diff)}`}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {!compact && (
        <div className="mt-2.5 flex items-center justify-between text-xs text-[var(--text-secondary)]">
          <span>
            当前可用 <Term id="cap-space">薪资空间</Term>：
            <strong className="text-[var(--text-primary)] tabular-nums ml-1">
              {formatMoney(capSpace)}
            </strong>
          </span>
          <span>
            {capRules.seasonLabel} 赛季 CBA 基准 · 悬停或点击任意红线名称查看详细口径
          </span>
        </div>
      )}
    </div>
  );
};
