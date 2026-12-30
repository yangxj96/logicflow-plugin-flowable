import { describe, expect, it } from "vitest";
import { createSourceRules, createTargetRules } from "../src/features/behaviors/rules";

function createMockNode(id: string, edgeId: string, sourceId: string, targetId: string) {
    const edge = { id: edgeId, sourceNodeId: sourceId, targetNodeId: targetId };
    const node: any = {
        id,
        type: "bpmn:userTask",
        graphModel: {
            getNodeEdges: () => [edge]
        }
    };
    return { node, edge };
}

describe("连线规则排除当前调整的边", () => {
    const maxOutOne = {
        type: "用户任务",
        allowIn: true,
        allowOut: true,
        minIn: 1,
        maxIn: 1,
        minOut: 1,
        maxOut: 1
    };

    it("maxOut 规则在调整自身边时放行", () => {
        const { node } = createMockNode("node-a", "edge-1", "node-a", "node-b");
        const rules = createSourceRules(maxOutOne as any);
        const maxOutRule = rules.find(rule => rule.message.includes("最多只能连出"))!;
        const target: any = { id: "node-b" };

        expect(maxOutRule.validate(node, target, undefined, undefined, "edge-1")).toBe(true);
        expect(maxOutRule.validate(node, target, undefined, undefined, "edge-2")).toBe(false);
    });

    it("重复连线规则在调整自身边时放行", () => {
        const { node } = createMockNode("node-a", "edge-1", "node-a", "node-b");
        const rules = createSourceRules(maxOutOne as any);
        const duplicateRule = rules.find(rule => rule.message.includes("已存在连线"))!;
        const target: any = { id: "node-b" };

        expect(duplicateRule.validate(node, target, undefined, undefined, "edge-1")).toBe(true);
        expect(duplicateRule.validate(node, target, undefined, undefined, "edge-other")).toBe(false);
    });

    it("maxIn 规则在调整自身边时放行", () => {
        const { node } = createMockNode("node-b", "edge-1", "node-a", "node-b");
        const rules = createTargetRules(maxOutOne as any);
        const maxInRule = rules.find(rule => rule.message.includes("最多只能连入"))!;
        const source: any = { id: "node-a" };

        expect(maxInRule.validate(source, node, undefined, undefined, "edge-1")).toBe(true);
        expect(maxInRule.validate(source, node, undefined, undefined, "edge-2")).toBe(false);
    });
});
