import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'Bilinmeyen uygulama hatası' };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Uygulama başlatılamadı:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="grid min-h-screen place-items-center bg-slate-950 px-6 text-center text-slate-100">
          <div className="max-w-md">
            <h1 className="text-2xl font-bold">Sayfa yüklenemedi</h1>
            <p className="mt-3 text-sm text-slate-400">Sayfayı yenileyin. Sorun devam ederse aşağıdaki hata bilgisini paylaşın.</p>
            <code className="mt-5 block break-words rounded-xl border border-red-500/30 bg-red-950/30 p-4 text-left text-xs text-red-200">{this.state.message}</code>
            <button type="button" onClick={() => window.location.reload()} className="btn-primary mt-5">Sayfayı Yenile</button>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>,
);
