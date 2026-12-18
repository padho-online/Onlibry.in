import React from 'react';

export default class ReaderErrorBoundary extends React.Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <div>
      <p role="alert">{this.props.message} <button type="button" onClick={() => this.setState({ failed: false })}>Retry</button></p>
      {this.props.fallback}
    </div>;
  }
}
