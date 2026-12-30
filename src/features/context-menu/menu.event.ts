import { type ContextMenuItem, type MenuContext } from "./types";

const DEFAULT_FLOW_GATEWAY_TYPES = new Set(["bpmn:exclusiveGateway", "bpmn:inclusiveGateway"]);

interface GatewayNodeModelLike {
    id: string;
    type: string;
    getData: () => { properties?: { form?: Record<string, unknown> } };
}

function getDefaultFlowGateway(ctx: MenuContext): GatewayNodeModelLike | undefined {
    const data = ctx.data as { sourceNodeId?: unknown } | undefined;
    const sourceId = typeof data?.sourceNodeId === "string" ? data.sourceNodeId : "";
    if (!sourceId) return undefined;
    const model = ctx.lf.getNodeModelById(sourceId) as unknown as GatewayNodeModelLike | undefined;
    if (!model || !DEFAULT_FLOW_GATEWAY_TYPES.has(model.type)) return undefined;
    return model;
}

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
        show: ctx => Boolean(getDefaultFlowGateway(ctx)),
        onClick: ctx => {
            const { lf, data } = ctx;
            if (!data) return;
            const gateway = getDefaultFlowGateway(ctx);
            if (!gateway) return;
            const form = gateway.getData().properties?.form ?? {};
            lf.setProperties(gateway.id, { form: { ...form, default: data.id } });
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
