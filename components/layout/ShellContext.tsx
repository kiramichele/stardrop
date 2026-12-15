"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

// "Focus mode" for pages that need the whole screen (code assignments):
// the sidebar shrinks to an icon rail and the page drops its max width.
// A page opts in by rendering <FocusMode />.

type ShellState = { focus: boolean; setFocus: (on: boolean) => void };

const ShellCtx = createContext<ShellState>({
  focus: false,
  setFocus: () => {},
});

export function ShellProvider({ children }: { children: ReactNode }) {
  const [focus, setFocus] = useState(false);
  return (
    <ShellCtx.Provider value={{ focus, setFocus }}>
      {children}
    </ShellCtx.Provider>
  );
}

export function useShell() {
  return useContext(ShellCtx);
}

/** Render on a page to give it the full width while it's open. */
export function FocusMode() {
  const { setFocus } = useShell();
  useEffect(() => {
    setFocus(true);
    return () => setFocus(false);
  }, [setFocus]);
  return null;
}

/** The page content area; full width in focus mode. */
export function ShellMain({ children }: { children: ReactNode }) {
  const { focus } = useShell();
  return (
    <main
      className={[
        "flex-1 w-full mx-auto animate-fade-in",
        focus ? "px-4 md:px-6 py-6 max-w-none" : "px-6 md:px-10 py-8 max-w-6xl",
      ].join(" ")}
    >
      {children}
    </main>
  );
}
