import { Component, type ErrorInfo, type ReactNode } from 'react';

// Catches render/effect errors so a single broken section can never leave the
// visitor with a blank white page. Shows a friendly message, a way back, and a
// short technical line (useful when reporting the problem).
export default class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Sayfa hatası:', error, info.componentStack);
  }

  componentDidUpdate(prev: { resetKey?: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="grid min-h-screen place-items-center bg-slate-950 px-6 text-center text-slate-200">
        <div className="max-w-sm">
          <h1 className="text-lg font-bold text-white">Bir sorun oluştu</h1>
          <p className="mt-2 text-sm text-slate-400">Sayfa yüklenirken beklenmedik bir hata oldu. Ana sayfaya dönüp tekrar deneyebilirsiniz.</p>
          <div className="mt-5 flex justify-center gap-2">
            <button onClick={() => { window.location.hash = '/'; window.location.reload(); }} className="btn-primary !py-2 !text-sm">Ana sayfa</button>
            <button onClick={() => window.location.reload()} className="btn-ghost !py-2 !text-sm">Yenile</button>
          </div>
          <p className="mt-6 break-words text-[11px] text-slate-600">{String(this.state.error?.message ?? this.state.error).slice(0, 200)}</p>
        </div>
      </div>
    );
  }
}
