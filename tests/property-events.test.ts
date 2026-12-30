import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import type LogicFlow from "@logicflow/core";
import { registerPropertyEvents } from "../src/panel/property/property.events";
import { initProcessContext } from "../src/features/context/process";
import { getSchemaByType } from "../src/features/schema";
import { createDefaultForm } from "../src/features/schema/form";
import type { PropertyPanelState } from "../src/panel/property/types";

function createEventLf() {
    const handlers = new Map<string, Set<(...args: any[]) => void>>();
    const lf: any = {
        graphModel: { nodes: [], edges: [] },
        on: vi.fn((event: string, fn: (...args: any[]) => void) => {
            if (!handlers.has(event)) handlers.set(event, new Set());
            handlers.get(event)!.add(fn);
        }),
        off: vi.fn((event: string, fn: (...args: any[]) => void) => {
            handlers.get(event)?.delete(fn);
        }),
        emit: vi.fn(),
        selectElementById: vi.fn(),
        setProperties: vi.fn(),
        undo: vi.fn(),
        redo: vi.fn()
    };
    initProcessContext(lf as LogicFlow);
    return { lf: lf as LogicFlow & Record<string, any>, handlers };
}

function createState(): PropertyPanelState {
    const invalidateAll = vi.fn();
    return {
        lf: undefined as unknown as LogicFlow,
        mode: ref("process"),
        process: ref({ id: "process-1", name: "demo", isExecutable: true }),
        graphVersion: ref(0),
        currentNode: ref(undefined),
        currentEdge: ref(undefined),
        formKey: ref("form-process"),
        pickers: [],
        disposed: ref(false),
        pickerGuard: {
            begin: vi.fn(),
            invalidateAll,
            dispose: vi.fn()
        }
    } as unknown as PropertyPanelState;
}

function createSyncForm() {
    return {
        sync: vi.fn(),
        flush: vi.fn(),
        cancel: vi.fn(),
        dispose: vi.fn()
    };
}

describe("registerPropertyEvents", () => {
    it("切换节点前先 flush 表单，并支持 graph:rendered 重置", () => {
        const { lf, handlers } = createEventLf();
        const state = createState();
        const syncForm = createSyncForm();
        const dispose = registerPropertyEvents({
            lf,
            app: undefined as any,
            state,
            syncForm
        });

        state.mode.value = "node";
        state.currentNode.value = { id: "old-node", type: "bpmn:userTask", properties: {} } as any;

        const nodeClick = [...handlers.get("node:click")!][0];
        nodeClick({ data: { id: "node-1", type: "bpmn:userTask", text: "task", properties: {} } });

        expect(syncForm.flush).toHaveBeenCalled();
        expect(state.mode.value).toBe("node");
        expect(state.currentNode.value?.id).toBe("node-1");

        const graphRendered = [...handlers.get("graph:rendered")!][0];
        graphRendered();

        expect(syncForm.cancel).toHaveBeenCalled();
        expect(state.mode.value).toBe("process");
        expect(state.currentNode.value).toBeUndefined();
        expect(state.currentEdge.value).toBeUndefined();

        dispose();
        expect(lf.on).toHaveBeenCalled();
        expect(lf.off).toHaveBeenCalledWith("node:click", nodeClick);
    });

    it("包装 undo/redo 以在撤销重做后重置面板并取消待写入表单", () => {
        const { lf } = createEventLf();
        const state = createState();
        const syncForm = createSyncForm();
        const originalUndo = lf.undo;
        const originalRedo = lf.redo;
        const dispose = registerPropertyEvents({
            lf,
            app: undefined as any,
            state,
            syncForm
        });

        expect(lf.undo).not.toBe(originalUndo);
        expect(lf.redo).not.toBe(originalRedo);

        state.mode.value = "node";
        state.currentNode.value = { id: "node-1", type: "bpmn:userTask", properties: {} } as any;
        lf.undo();
        expect(originalUndo).toHaveBeenCalledTimes(1);
        expect(syncForm.cancel).toHaveBeenCalled();
        expect(state.mode.value).toBe("process");
        expect(state.currentNode.value).toBeUndefined();

        state.mode.value = "node";
        state.currentNode.value = { id: "node-1", type: "bpmn:userTask", properties: {} } as any;
        lf.redo();
        expect(originalRedo).toHaveBeenCalledTimes(1);
        expect(state.mode.value).toBe("process");

        dispose();
        expect(lf.undo).toBe(originalUndo);
        expect(lf.redo).toBe(originalRedo);
    });

    it("属性/文本变化递增 graphVersion，点击时同步名称与连线端点", () => {
        const { lf, handlers } = createEventLf();
        const state = createState();
        const syncForm = createSyncForm();
        const dispose = registerPropertyEvents({ lf, app: undefined as any, state, syncForm });

        const propertiesChange = [...handlers.get("node:properties-change")!][0];
        propertiesChange();
        expect(state.graphVersion.value).toBe(1);
        const textUpdate = [...handlers.get("text:update")!][0];
        textUpdate();
        expect(state.graphVersion.value).toBe(2);

        const nodeClick = [...handlers.get("node:click")!][0];
        nodeClick({
            data: {
                id: "node-1",
                type: "bpmn:userTask",
                text: "新名称",
                properties: { form: { id: "node-1", name: "旧名称" } }
            }
        });
        expect((lf.setProperties as any).mock.calls.at(-1)[1].form.name).toBe("新名称");

        const edgeClick = [...handlers.get("edge:click")!][0];
        edgeClick({
            data: {
                id: "edge-1",
                type: "bpmn:sequenceFlow",
                text: "flow",
                sourceNodeId: "node-a",
                targetNodeId: "node-b",
                properties: { form: { id: "edge-1", name: "flow", sourceRef: "old-a", targetRef: "old-b" } }
            }
        });
        const edgeForm = (lf.setProperties as any).mock.calls.at(-1)[1].form;
        expect(edgeForm.sourceRef).toBe("node-a");
        expect(edgeForm.targetRef).toBe("node-b");

        dispose();
    });

    it("已初始化节点点击时不重复写入 properties，缺失字段时仍补全写入", () => {
        const { lf, handlers } = createEventLf();
        const state = createState();
        const syncForm = createSyncForm();
        const dispose = registerPropertyEvents({ lf, app: undefined as any, state, syncForm });
        const nodeClick = [...handlers.get("node:click")!][0];
        const schemas = getSchemaByType("bpmn:userTask");

        nodeClick({
            data: {
                id: "node-1",
                type: "bpmn:userTask",
                text: "任务",
                properties: {
                    form: createDefaultForm(schemas, { id: "node-1", name: "任务" }),
                    schemas
                }
            }
        });
        expect(lf.setProperties).not.toHaveBeenCalled();

        nodeClick({
            data: {
                id: "node-2",
                type: "bpmn:userTask",
                text: "任务",
                properties: {
                    form: { id: "node-2", name: "任务" },
                    schemas
                }
            }
        });
        expect(lf.setProperties).toHaveBeenCalledTimes(1);
        const writtenForm = (lf.setProperties as any).mock.calls[0][1].form;
        expect(Object.keys(writtenForm).sort()).toEqual(schemas.map(schema => schema.field).sort());

        dispose();
    });
});
