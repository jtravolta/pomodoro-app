import { Component, type ErrorInfo, type ReactNode } from 'react';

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
    let message = 'Something went wrong while rendering your study desk.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string };
      if (parsed && typeof parsed.error === 'string') {
        if (parsed.error.toLowerCase().includes('quota')) {
          message =
            'Cloud sync daily free-tier limit was reached. Your desk will reset at midnight Pacific time.';
        } else if (parsed.error.toLowerCase().includes('permission')) {
          message =
            'Cloud sync permissions prevented this action. Please sign out and sign back in, or refresh the page.';
        } else {
          message = parsed.error;
        }
      }
    } catch {
      if (error.message) {
        message = error.message;
      }
    }
    return { hasError: true, message };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Uncaught application error:', error, info);
  }

  private handleReload = () => {
    window.location.reload();
  };

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-canvas text-ink flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-surface border border-hairline rounded-2xl p-8 text-center">
            <h1 className="font-display text-2xl font-medium tracking-tight mb-3">
              Stilldesk paused unexpectedly
            </h1>
            <p className="text-sm text-ink-muted leading-relaxed mb-6">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="px-5 py-2.5 text-sm font-medium rounded-lg bg-focus text-white dark:text-[#101513] hover:bg-focus-hover transition-colors whitespace-nowrap cursor-pointer"
            >
              Reload Desk
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
