// UIComposition.tsx - Asks Steam to keep our layer composited over the game

import { FC, useEffect } from "react";
import * as DeckyUI from "@decky/ui";
import { findModuleExport } from "@decky/ui";
import { logger } from "./Logger";

export enum UIComposition {
    Hidden = 0,
    Notification = 1,
    Overlay = 2,
    Opaque = 3,
    OverlayKeyboard = 4,
}

type CompositionHook = (composition: UIComposition) => void;

interface CompositionStateStoreLike {
    AddMinimumCompositionStateRequest?: (level: number) => string;
    ChangeMinimumCompositionStateRequest?: (id: string, level: number) => void;
    RemoveMinimumCompositionStateRequest?: (id: string) => void;
}

const getCompositionStateStore = (): CompositionStateStoreLike | null => {
    try {
        const store = (globalThis as any)?.SteamUIStore?.WindowStore?.GamepadUIMainWindowInstance?.CompositionStateStore;
        if (
            store &&
            typeof store.AddMinimumCompositionStateRequest === "function" &&
            typeof store.RemoveMinimumCompositionStateRequest === "function"
        ) {
            return store as CompositionStateStoreLike;
        }
    } catch {
        // Ignore and fall back to hook lookup
    }
    return null;
};

const isCompositionHook = (value: unknown): boolean => {
    if (typeof value !== "function") return false;
    const source = value.toString();
    return source.includes("AddMinimumCompositionStateRequest") &&
        source.includes("ChangeMinimumCompositionStateRequest") &&
        source.includes("RemoveMinimumCompositionStateRequest") &&
        !source.includes("m_mapCompositionStateRequests");
};

const findCompositionHook = (): CompositionHook | null => {
    // Up to Decky 3 Steam exports this hook, from Decky 4 on it is a private variable that only findVar can reach.
    const hook = findModuleExport(isCompositionHook) ?? (DeckyUI as any).findVar?.(isCompositionHook);
    return typeof hook === "function" ? (hook as CompositionHook) : null;
};

const fallbackUseUIComposition = findCompositionHook();

const useSafeUIComposition: CompositionHook = (level: UIComposition) => {
    const directStore = getCompositionStateStore();

    useEffect(() => {
        if (!directStore) return;
        const reqId = directStore.AddMinimumCompositionStateRequest?.(level);
        return () => {
            if (reqId) {
                directStore.RemoveMinimumCompositionStateRequest?.(reqId);
            }
        };
    }, [directStore, level]);

    if (!directStore) {
        if (fallbackUseUIComposition) {
            fallbackUseUIComposition(level);
        } else {
            logger.error("UIComposition", "Steam's composition store/hook was not found, the overlay may not show over games");
        }
    }
};

// Unmounting releases the request, so Steam's own UI can get input focus again.
export const CompositionRequest: FC<{ level: UIComposition }> = ({ level }) => {
    useSafeUIComposition(level);
    return null;
};
