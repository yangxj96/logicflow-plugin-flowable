import { describe, expect, it, vi } from "vitest";
import type LogicFlow from "@logicflow/core";
import { initBpmnNodeData } from "../src/elements/nodes/node-init";

function createModel(type: string, properties: Record<string, unknown> = {}) {
    return {
        type,
        properties,
        setProperties: vi.fn((next: Record<string, unknown>) => {
            Object.assign(properties, next);
        })
    };
}

describe("initBpmnNodeData", () => {
    it("保留外部传入的 id 和 text，并初始化 form/schemas", () => {
        const model = createModel("bpmn:userTask");
        const data = {
            id: "start-1",
            type: "bpmn:userTask",
            text: "提交",
            properties: {}
        } as unknown as LogicFlow.NodeConfig;

        initBpmnNodeData(model, data);

        expect(data.id).toBe("start-1");
        expect(data.text).toBe("提交");
        const props = data.properties as Record<string, any>;
        expect(props.form.id).toBe("start-1");
        expect(props.form.name).toBe("提交");
        expect(props.schemas.length).toBeGreaterThan(0);
        expect(props.rules).toEqual({});
    });

    it("无 id/text 时生成合法默认值", () => {
        const model = createModel("bpmn:startEvent");
        const data = { type: "bpmn:startEvent", properties: {} } as unknown as LogicFlow.NodeConfig;

        initBpmnNodeData(model, data);

        expect(String(data.id)).toMatch(/^node-/);
        expect(data.text).toBe("开始事件");
        const form = (data.properties as Record<string, any>).form;
        expect(form.id).toBe(data.id);
        expect(form.name).toBe("开始事件");
    });

    it("已有 form 时保留原值并只补缺失字段", () => {
        const model = createModel("bpmn:userTask");
        const data = {
            id: "node-1",
            type: "bpmn:userTask",
            text: "",
            properties: { form: { id: "node-1", name: "" } }
        } as unknown as LogicFlow.NodeConfig;

        initBpmnNodeData(model, data);

        const props = data.properties as Record<string, any>;
        expect(data.text).toBe("");
        expect(props.form.name).toBe("");
        expect(props.form.id).toBe("node-1");
        expect("flowable:assignee" in props.form).toBe(true);
    });
});
