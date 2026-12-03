"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useSounder } from "../SounderToggle";

type Sounder = ReturnType<typeof useSounder>;

const SounderContext = createContext<Sounder | null>(null);

/** One sounder for the whole page: the nav toggles it, the office clicks it. */
export function SounderProvider({ children }: { children: ReactNode }) {
  const { on, toggle, click } = useSounder();
  const value = useMemo(() => ({ on, toggle, click }), [on, toggle, click]);
  return <SounderContext.Provider value={value}>{children}</SounderContext.Provider>;
}

export function useSounderContext(): Sounder {
  const value = useContext(SounderContext);
  if (!value) throw new Error("useSounderContext must be used inside <SounderProvider>.");
  return value;
}
