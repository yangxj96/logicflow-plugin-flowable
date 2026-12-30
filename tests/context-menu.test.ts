import { describe, expect, it, vi } from "vitest";
import { nodeMenu } from "../src/features/context-menu/menu.event";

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
