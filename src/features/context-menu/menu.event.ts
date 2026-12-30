import { type ContextMenuItem } from "./types";

/**
 * node上下文菜单
 */
export const nodeMenu: ContextMenuItem[] = [
    {
        key: "delete",
        label: "删除节点",
        onClick: ({ lf, data }) => {
            if (!data) return;
            // 走 lf.deleteNode 以保留 guards.beforeDelete 与 DynamicGroup 的删除清理逻辑
            lf.deleteNode(data.id);
        }
    }
];

/**
 * edge上下文菜单
 */
export const edgeMenu: ContextMenuItem[] = [
    {
        key: "default",
        label: "设置为默认流",
        onClick: ({ lf, data }) => {
            console.log("默认流", lf, data);
        }
    },
    {
        key: "delete",
        label: "删除顺序流",
        onClick: ({ lf, data }) => {
            if (!data) return;
            lf.deleteEdge(data.id);
        }
    }
];
