import { describe, expect, it, vi } from "vitest";
import { edgeMenu, nodeMenu } from "../src/features/context-menu/menu.event";

describe("节点右键菜单", () => {
    it("删除节点通过 lf.deleteNode 以保留 guards 和 DynamicGroup 清理", () => {
        const deleteNode = vi.fn();
        const graphDeleteNode = vi.fn();
        const lf = {
            deleteNode,
            graphModel: { deleteNode: graphDeleteNode }
        };

        nodeMenu[0].onClick({ lf, type: "node", data: { id: "node-1" } } as any);

        expect(deleteNode).toHaveBeenCalledWith("node-1");
        expect(graphDeleteNode).not.toHaveBeenCalled();
    });
});

describe("连线右键菜单", () => {
    it("仅当源节点是排他/包容网关时显示并写入默认流", () => {
        const setProperties = vi.fn();
        const form = { id: "gateway-1", name: "gw" };
        const gatewayModel = {
            id: "gateway-1",
            type: "bpmn:exclusiveGateway",
            getData: () => ({ properties: { form } })
        };
        const lf = {
            getNodeModelById: vi.fn((id: string) => (id === "gateway-1" ? gatewayModel : undefined)),
            setProperties
        };
        const ctx = { lf, type: "edge", data: { id: "edge-1", sourceNodeId: "gateway-1" } } as any;

        expect(edgeMenu[0].show?.(ctx)).toBe(true);
        edgeMenu[0].onClick(ctx);
        expect(setProperties).toHaveBeenCalledWith("gateway-1", {
            form: { id: "gateway-1", name: "gw", default: "edge-1" }
        });

        const nonGateway = {
            getNodeModelById: vi.fn(() => ({ id: "task-1", type: "bpmn:userTask" }))
        };
        expect(
            edgeMenu[0].show?.({
                lf: nonGateway,
                type: "edge",
                data: { id: "edge-1", sourceNodeId: "task-1" }
            } as any)
        ).toBe(false);
    });
});
