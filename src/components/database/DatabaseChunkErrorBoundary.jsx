import React from 'react';
import { RefreshCw } from 'lucide-react';

export class DatabaseChunkErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error?.message || 'Failed to load workspace module.',
    };
  }

  handleRetry = () => {
    this.setState({ hasError: false, message: '' });
    if (typeof this.props.onRetry === 'function') {
      this.props.onRetry();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="zc-empty-state glass-panel"
          role="alert"
          data-testid="database-chunk-error-boundary"
          style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}
        >
          <p style={{ margin: 0, fontWeight: 600, color: 'var(--text-primary)' }}>
            {this.props.title || 'Unable to load Database module'}
          </p>
          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            {this.state.message}
          </p>
          <button
            type="button"
            className="button-primary"
            onClick={this.handleRetry}
            data-testid="database-chunk-retry-btn"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
          >
            <RefreshCw size={14} />
            <span>Retry</span>
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default DatabaseChunkErrorBoundary;
