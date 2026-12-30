import { type App, createApp } from "vue";
import { createDndPanel } from "./dnd.ui";
import { NODE_ICONS, NODE_TYPES } from "../../core/constants";
import { type DndNodeMeta, type DndPanelOptions } from "./types";

interface DndPanelEntry {
    lf: DndPanelOptions["lf"];
    app: App;
    dispose: () => void;
}

const appMap = new WeakMap<HTMLElement, DndPanelEntry>();

/**
 * DND 面板句柄
 */
export interface DndPanelHandle {
    /**
     * 释放 DND 面板
     */
    dispose: () => void;
}

/**
 * 注册DND面板
 * @param lf Logicflow实例
 * @param container 容器
 */
export function registerDndPanel({ lf, container }: DndPanelOptions): DndPanelHandle {
    if (!container) return { dispose: () => {} };

    const existing = appMap.get(container);
    if (existing) {
        if (existing.lf === lf) {
            return { dispose: existing.dispose };
        }
        existing.dispose();
    }

    let disposed = false;
    const app = createApp(createDndPanel(lf));
    app.mount(container);

    const dispose = () => {
        if (disposed) return;
        disposed = true;
        app.unmount();
        appMap.delete(container);
    };

    appMap.set(container, { lf, app, dispose });

    return { dispose };
}

/**
 * 默认DND列表
 */
export const DND_ITEMS = [
    {
        type: NODE_TYPES.START_EVENT,
        label: "开始",
        icon: NODE_ICONS.START_EVENT,
        group: "事件"
    },
    {
        type: NODE_TYPES.END_EVENT,
        label: "结束",
        icon: NODE_ICONS.END_EVENT,
        group: "事件"
    },
    {
        type: NODE_TYPES.INTERMEDIATE_CATCH_EVENT,
        label: "中间捕获",
        icon: NODE_ICONS.INTERMEDIATE_CATCH_EVENT,
        group: "事件"
    },
    {
        type: NODE_TYPES.INTERMEDIATE_THROW_EVENT,
        label: "中间抛出",
        icon: NODE_ICONS.INTERMEDIATE_THROW_EVENT,
        group: "事件"
    },
    {
        type: NODE_TYPES.BOUNDARY_EVENT,
        label: "边界",
        icon: NODE_ICONS.BOUNDARY_EVENT,
        group: "事件"
    },
    {
        type: NODE_TYPES.SUB_PROCESS,
        label: "嵌入式子流程",
        icon: NODE_ICONS.SUB_PROCESS,
        group: "子流程"
    },
    {
        type: NODE_TYPES.CALL_ACTIVITY,
        label: "调用活动",
        icon: NODE_ICONS.CALL_ACTIVITY,
        group: "子流程"
    },
    {
        type: NODE_TYPES.EXCLUSIVE_GATEWAY,
        label: "排他网关",
        icon: NODE_ICONS.EXCLUSIVE_GATEWAY,
        group: "网关"
    },
    {
        type: NODE_TYPES.INCLUSIVE_GATEWAY,
        label: "包容网关",
        icon: NODE_ICONS.INCLUSIVE_GATEWAY,
        group: "网关"
    },
    {
        type: NODE_TYPES.PARALLEL_GATEWAY,
        label: "并行网关",
        icon: NODE_ICONS.PARALLEL_GATEWAY,
        group: "网关"
    },
    {
        type: NODE_TYPES.RECEIVE_TASK,
        label: "接收任务",
        icon: NODE_ICONS.RECEIVE_TASK,
        group: "任务"
    },
    {
        type: NODE_TYPES.SCRIPT_TASK,
        label: "脚本任务",
        icon: NODE_ICONS.SCRIPT_TASK,
        group: "任务"
    },
    {
        type: NODE_TYPES.SERVICE_TASK,
        label: "服务任务",
        icon: NODE_ICONS.SERVICE_TASK,
        group: "任务"
    },
    {
        type: NODE_TYPES.USER_TASK,
        label: "用户任务",
        icon: NODE_ICONS.USER_TASK,
        group: "任务"
    }
] as DndNodeMeta[];
