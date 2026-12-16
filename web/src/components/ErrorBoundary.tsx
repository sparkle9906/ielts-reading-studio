import { Component, type ReactNode } from "react";
import styles from "./Components.module.css";

type State = { error: Error | null };

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className={styles.errorCard}>
          <h1 className={styles.errorTitle}>页面加载遇到异常</h1>
          <p className={styles.errorMsg}>{this.state.error.message || "未知渲染错误"}</p>
          <button
            type="button"
            className={styles.btnPrimary}
            onClick={() => {
              this.setState({ error: null });
              location.hash = "#/";
            }}
          >
            返回题库首页
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
