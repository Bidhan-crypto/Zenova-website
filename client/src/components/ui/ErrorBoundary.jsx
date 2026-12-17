import React from 'react';

/**
 * Catches render errors so a single broken page never leaves the app on a
 * blank screen. When `resetKey` changes (for example on route navigation) the
 * boundary clears its error and tries to render its children again.
 */
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null, errorKey: null };
    this.handleReset = this.handleReset.bind(this);
    this.handleReload = this.handleReload.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidUpdate(prevProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  componentDidCatch(error, info) {
    console.error('Zenova UI error boundary caught a render failure:', error, info);
    if (typeof this.props.onError === 'function') {
      try {
        this.props.onError(error, info);
      } catch {
        // Error reporting must never throw from the boundary itself.
      }
    }
  }

  handleReset() {
    this.setState({ error: null });
    if (typeof this.props.onReset === 'function') {
      this.props.onReset();
    }
  }

  handleReload() {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  }

  render() {
    if (!this.state.error) return this.props.children;

    const title = this.props.title || 'This page could not be displayed';
    const message = this.props.showDetails === false
      ? 'An unexpected error interrupted this page. You can retry or return to the homepage.'
      : (this.state.error?.message || 'An unexpected error occurred while rendering this page.');

    return (
      <div className={this.props.className || 'zn-page'}>
        <div className="zn-error-panel" role="alert">
          <h2>{title}</h2>
          <p>{message}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '14px' }}>
            <button type="button" className="zn-btn zn-btn-secondary" onClick={this.handleReset}>
              Try again
            </button>
            <button type="button" className="zn-btn zn-btn-secondary" onClick={this.handleReload}>
              Reload page
            </button>
            <a className="zn-btn zn-btn-primary" href="/">
              Go to homepage
            </a>
          </div>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
