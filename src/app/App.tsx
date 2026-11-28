import { Component, type ErrorInfo, type ReactNode } from "react";
import { Briefing } from "./screens/Briefing";
import { EntrySetup } from "./screens/EntrySetup";
import { Compare } from "./screens/Report";
import { Explore } from "./screens/Explore";
import { Setup } from "./screens/Setup";
import { Start } from "./screens/Start";
import { AppShell } from "./shell/AppShell";
import { STORAGE_KEY } from "./state/persist";
import { StoreProvider, useStore } from "./state/store";
import { Button, Notice } from "./ui/primitives";

/** A render error must never leave a blank page during a demo: say what happened and offer the way out. */
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("ReCon render error", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="frame" style={{ paddingTop: 96, maxWidth: 720 }}>
        <Notice
          tone="error"
          title="This screen failed to render"
          action={
            <Button
              size="sm"
              icon="reset"
              onClick={() => {
                try {
                  window.localStorage.removeItem(STORAGE_KEY);
                } catch {
                  /* storage unavailable: nothing to clear */
                }
                window.location.hash = "#/start";
                window.location.reload();
              }}
            >
              Clear the saved game and reload
            </Button>
          }
        >
          {this.state.error.message}. The saved game may come from an older build.
        </Notice>
      </div>
    );
  }
}

function Screens() {
  const { state } = useStore();
  if (!state.game) return <Setup />;
  switch (state.screen) {
    case "briefing":
      return <Briefing />;
    case "entry":
      return <EntrySetup />;
    case "war-room":
      return <Explore />;
    case "compare":
      return <Compare />;
    default:
      return <Setup />;
  }
}

export function App() {
  return (
    <ErrorBoundary>
      <StoreProvider>
        <AppShell>
          <Screens />
        </AppShell>
      </StoreProvider>
    </ErrorBoundary>
  );
}
