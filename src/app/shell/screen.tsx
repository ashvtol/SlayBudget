import { Component, createContext, Fragment, useContext, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/button';
import { useNavStore } from '@/lib/stores/nav-store';

interface ScreenState {
  /** This screen is the one shown. */
  active: boolean;
  /** Counts the times the screen was shown again after being hidden; add it to data effects to refresh on return. */
  activation: number;
}

const ScreenContext = createContext<ScreenState>({ active: true, activation: 0 });

/** The keep-alive state of the screen this component is in (always active outside the app shell). */
export function useScreen(): ScreenState {
  return useContext(ScreenContext);
}

/** Keeps a screen mounted once shown; when hidden it keeps its layout (so scroll positions survive)
 *  but is invisible, inert and hidden from assistive tech. */
export function KeptScreen({ id, active, children }: { id: string; active: boolean; children: React.ReactNode }) {
  const [activation, setActivation] = useState(0);
  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current) setActivation((n) => n + 1);
    wasActive.current = active;
  }, [active]);
  // Cmd+R: the shown screen re-reads its data (the same path as coming back to it).
  const activeRef = useRef(active);
  useEffect(() => {
    activeRef.current = active;
  }, [active]);
  useEffect(
    () =>
      useNavStore.subscribe((state, previous) => {
        if (state.refreshTick !== previous.refreshTick && activeRef.current) setActivation((n) => n + 1);
      }),
    [],
  );
  return (
    <div
      data-screen={id}
      className="absolute inset-0 flex"
      style={{ visibility: active ? 'visible' : 'hidden', zIndex: active ? 1 : 0 }}
      inert={!active}
      aria-hidden={!active}
    >
      <ScreenContext.Provider value={{ active, activation }}>
        <PageErrorBoundary>{children}</PageErrorBoundary>
      </ScreenContext.Provider>
    </div>
  );
}

/** A page that throws while drawing shows what happened and a Reload, instead of taking the whole app down. */
export class PageErrorBoundary extends Component<{ children: React.ReactNode }, { error: Error | null; attempt: number }> {
  state = { error: null as Error | null, attempt: 0 };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('A page failed to draw:', error);
  }

  render() {
    if (!this.state.error) return <Fragment key={this.state.attempt}>{this.props.children}</Fragment>;
    return (
      <div role="alert" className="m-auto flex max-w-[420px] flex-col items-center gap-3 px-8 text-center text-[13px]">
        <p className="m-0 text-[15px] font-semibold">Something went wrong on this page</p>
        <p className="m-0" style={{ color: 'var(--muted)' }}>
          Your data is safe. Reload the page to try again; the rest of the app still works.
        </p>
        <Button variant="primary" onClick={() => this.setState((s) => ({ error: null, attempt: s.attempt + 1 }))}>
          Reload
        </Button>
      </div>
    );
  }
}
