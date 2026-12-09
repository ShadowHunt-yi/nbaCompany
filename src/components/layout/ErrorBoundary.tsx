import React from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallbackTitle?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * 全局动态分包与渲染异常容错边界：防止离线/弱网 chunk 加载失败或局部异常导致整页白屏
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message =
      error instanceof Error
        ? error.message
        : '页面模块加载失败（可能因网络波动或缓存过期）';
    return { hasError: true, message };
  }

  private handleRetry = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[280px] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl bg-[#0D111A]/95 border border-[var(--border-gold)]/45 p-5 text-center space-y-3 shadow-2xl">
            <div className="w-10 h-10 mx-auto rounded-full bg-[#F06060]/15 border border-[#F06060]/40 flex items-center justify-center">
              <ShieldAlert className="w-5 h-5 text-[#F06060]" />
            </div>
            <h3 className="font-display text-lg font-bold text-[var(--text-primary)]">
              {this.props.fallbackTitle ?? '模块加载遇到临时异常'}
            </h3>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed break-words">
              {this.state.message}
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={this.handleRetry}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--accent-gold)] text-[#070A12] text-xs font-bold cursor-pointer hover:brightness-110 transition"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>重试渲染</span>
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-white/[0.06] border border-white/15 text-[var(--text-primary)] text-xs font-medium cursor-pointer hover:bg-white/[0.12] transition"
              >
                <span>刷新页面</span>
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
