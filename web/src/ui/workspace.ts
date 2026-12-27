import { createContext, useContext } from "react";
import type { Workspace } from "../library/workspace";

export const CurrentWorkspace = createContext<Workspace | null>(null);
export const useWorkspace = () => useContext(CurrentWorkspace);
