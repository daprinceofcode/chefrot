import React from 'react';
import { RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Something unexpected happened.' };
  }

  componentDidCatch(error: Error) {
    console.error('ChefRot ErrorBoundary:', error);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-cream flex items-center justify-center p-6">
        <div className="sketch-card max-w-md w-full rounded-3xl p-8 text-center">
          <h1 className="text-2xl font-semibold text-ink mb-2">A quick kitchen spill</h1>
          <p className="text-sm text-walnut leading-relaxed mb-6">
            ChefRot ran into an unexpected error while syncing your cookbook. Reload to get back to cooking.
          </p>
          <p className="text-xs text-walnut/80 bg-linen rounded-xl p-3 mb-6 break-words text-left font-mono">
            {this.state.message.slice(0, 260)}
          </p>
          <button
            onClick={() => window.location.reload()}
            className="sketch-btn-primary inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold min-h-[44px]"
          >
            <RefreshCw className="w-4 h-4" />
            Reload ChefRot
          </button>
        </div>
      </div>
    );
  }
}
