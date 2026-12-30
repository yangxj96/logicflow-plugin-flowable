import type LogicFlow from "@logicflow/core";
import { type App, createApp } from "vue";
import { edgeMenu, nodeMenu } from "./menu.event";
import { closeContextMenu, openContextMenu } from "./menu.state";
import { ContextMenu } from "./menu.ui";

let menuApp: App | null = null;
let menuContainer: HTMLElement | null = null;
let activeRegistrations = 0;

/**
 * 挂载上下文菜单（已挂载且容器仍有效时复用）
 */
export function mountContextMenu() {
    if (menuApp && menuContainer?.isConnected) return;
    if (menuApp) {
        try {
            menuApp.unmount();
        } catch {
            // 忽略已卸载异常
        }
    }
    menuContainer?.remove();

    const el = document.createElement("div");
    document.body.appendChild(el);
    menuApp = createApp(ContextMenu);
    menuApp.mount(el);
    menuContainer = el;
}

function unmountContextMenuIfUnused() {
    if (activeRegistrations > 0) return;
    closeContextMenu();
    if (menuApp) {
        menuApp.unmount();
        menuApp = null;
    }
    menuContainer?.remove();
    menuContainer = null;
}

/**
 * 注册上下文菜单
 * @param lf LogicFlow 实例
 * @returns 清理函数
 */
export function registerContextMenu(lf: LogicFlow): () => void {
    activeRegistrations += 1;
    mountContextMenu();

    const handleNodeContextMenu = ({ e, data }: { e: Event; data?: unknown }) => {
        e.preventDefault();
        openContextMenu(e as MouseEvent, nodeMenu, { lf, type: "node", data: data as never });
    };

    const handleEdgeContextMenu = ({ e, data }: { e: Event; data?: unknown }) => {
        e.preventDefault();
        openContextMenu(e as MouseEvent, edgeMenu, { lf, type: "edge", data: data as never });
    };

    lf.on("node:contextmenu", handleNodeContextMenu);
    lf.on("edge:contextmenu", handleEdgeContextMenu);

    let disposed = false;
    return () => {
        if (disposed) return;
        disposed = true;
        lf.off("node:contextmenu", handleNodeContextMenu);
        lf.off("edge:contextmenu", handleEdgeContextMenu);
        activeRegistrations = Math.max(0, activeRegistrations - 1);
        unmountContextMenuIfUnused();
    };
}
