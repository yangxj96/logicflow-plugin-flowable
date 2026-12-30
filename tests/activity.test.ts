import { describe, expect, it } from "vitest";
import { getActivityHostOptions, getNodeDisplayName, isActivityNodeType } from "../src/features/activity";
import { BoundaryEventSchema } from "../src/features/schema/nodes/event/boundary-event";

describe("边界事件宿主候选", () => {
    it("只保留可挂载边界事件的活动节点", () => {
        expect(isActivityNodeType("bpmn:userTask")).toBe(true);
        expect(isActivityNodeType("bpmn:serviceTask")).toBe(true);
        expect(isActivityNodeType("bpmn:scriptTask")).toBe(true);
        expect(isActivityNodeType("bpmn:receiveTask")).toBe(true);
        expect(isActivityNodeType("bpmn:subProcess")).toBe(true);
        expect(isActivityNodeType("bpmn:callActivity")).toBe(true);
        expect(isActivityNodeType("bpmn:startEvent")).toBe(false);
        expect(isActivityNodeType("bpmn:boundaryEvent")).toBe(false);
        expect(isActivityNodeType("bpmn:exclusiveGateway")).toBe(false);
    });

    it("过滤自身并按文本 / form.name / id 生成候选项", () => {
        const options = getActivityHostOptions(
            [
                { id: "task-1", type: "bpmn:userTask", text: "审批", properties: { form: { name: "审批节点" } } },
                { id: "task-2", type: "bpmn:serviceTask", text: { value: "自动处理" } },
                { id: "task-3", type: "bpmn:userTask", properties: {} },
                { id: "start-1", type: "bpmn:startEvent", text: "开始" },
                { id: "gateway-1", type: "bpmn:exclusiveGateway", text: "判断" },
                { id: "task-self", type: "bpmn:userTask", text: "自身" }
            ],
            "task-self"
        );

        expect(options).toEqual([
            { value: "task-1", label: "审批" },
            { value: "task-2", label: "自动处理" },
            { value: "task-3", label: "task-3" }
        ]);
    });

    it("getNodeDisplayName 优先文本再回退 form.name 与 id", () => {
        expect(
            getNodeDisplayName({
                id: "a",
                type: "bpmn:userTask",
                text: "文本",
                properties: { form: { name: "表单" } }
            })
        ).toBe("文本");
        expect(
            getNodeDisplayName({
                id: "a",
                type: "bpmn:userTask",
                properties: { form: { name: "表单" } }
            })
        ).toBe("表单");
        expect(getNodeDisplayName({ id: "a", type: "bpmn:userTask", text: { value: "文本对象" } })).toBe("文本对象");
        expect(
            getNodeDisplayName({
                id: "a",
                type: "bpmn:userTask",
                text: "文本",
                properties: { form: { name: "" } }
            })
        ).toBe("文本");
        expect(getNodeDisplayName({ id: "a", type: "bpmn:userTask" })).toBe("a");
    });

    it("边界事件 attachedToRef 使用 activity picker 且必填", () => {
        const schema = BoundaryEventSchema.find(item => item.field === "attachedToRef");
        expect(schema?.component).toBe("picker");
        expect(schema?.pickerType).toBe("activity");
        expect(schema?.rules?.required).toBe(true);
    });
});
