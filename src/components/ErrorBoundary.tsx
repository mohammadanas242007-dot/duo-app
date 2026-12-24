import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    let message = 'Something paused unexpectedly in DUO.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string };
      if (parsed?.error) {
        message = parsed.error.includes('Missing or insufficient permissions')
          ? 'Access was blocked by DUO privacy rules. Make sure you are signed in with an authorized account.'
          : parsed.error;
      }
    } catch {
      if (error.message && error.message.length < 180) {
        message = error.message;
      }
    }
    return { hasError: true, message };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('DUO ErrorBoundary caught:', error, info);
  }

  private handleReload = () => {
    this.setState({ hasError: false, message: '' });
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[100dvh] flex items-center justify-center p-6 bg-[#FFFBF8] dark:bg-[#151012] text-[#2B1F23] dark:text-[#F6ECEF]">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#20191C] border border-[#F0DCE2] dark:border-[#382B30] p-8 text-center shadow-sm">
            <p className="font-display text-3xl font-semibold tracking-wide text-[#8F354E] dark:text-[#EBA0B4]">
              DUO
            </p>
            <h2 className="mt-4 text-lg font-semibold">We hit a small pause</h2>
            <p className="mt-2 text-sm text-[#786269] dark:text-[#B9A3AA] leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="mt-6 inline-flex items-center justify-center gap-2 rounded-full bg-[#B44D69] hover:bg-[#9E3E58] text-white px-6 py-3 text-sm font-medium transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Reload DUO
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
