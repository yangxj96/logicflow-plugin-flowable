import { describe, expect, it, vi } from "vitest";
import type LogicFlow from "@logicflow/core";
import { toBpmnXml } from "../src/features/export/builder";
import { fromBpmnXml } from "../src/features/import/parser";
import type { ImportResult } from "../src/features/import/types";
import { getProcessContext, initProcessContext } from "../src/features/context/process";

interface MockLf {
    extension: Record<string, never>;
    graphModel: {
        nodes: Array<{ getData: () => LogicFlow.NodeData }>;
        edges: Array<{ getData: () => LogicFlow.EdgeData }>;
    };
    emit: ReturnType<typeof vi.fn>;
    render: ReturnType<typeof vi.fn>;
}

function createMockLf(nodes: LogicFlow.NodeData[] = [], edges: LogicFlow.EdgeData[] = []): LogicFlow {
    const lf: MockLf = {
        extension: {},
        graphModel: {
            nodes: nodes.map(data => ({ getData: () => data })),
            edges: edges.map(data => ({ getData: () => data }))
        },
        emit: vi.fn(),
        render: vi.fn()
    };
    initProcessContext(lf as unknown as LogicFlow);
    return lf as unknown as LogicFlow;
}

/** 将导入结果重新挂到 mock LogicFlow 上，便于再次导出验证往返 */
function loadImportResult(lf: LogicFlow, result: ImportResult): void {
    const mock = lf as unknown as MockLf;
    mock.graphModel.nodes = (result.nodes ?? []).map(data => ({ getData: () => data as LogicFlow.NodeData }));
    mock.graphModel.edges = (result.edges ?? []).map(data => ({ getData: () => data as LogicFlow.EdgeData }));
}

function createNode(overrides: Partial<LogicFlow.NodeData> & { id: string; type: string }): LogicFlow.NodeData {
    return {
        x: 100,
        y: 100,
        width: 36,
        height: 36,
        text: overrides.id,
        properties: {},
        ...overrides
    } as LogicFlow.NodeData;
}

describe("BPMN DI 坐标", () => {
    it("导出 Bounds 使用左上角坐标，重新导入后节点中心不变", () => {
        const lf = createMockLf([
            createNode({ id: "node-1", type: "bpmn:startEvent", x: 100, y: 100, width: 36, height: 36 })
        ]);
        const xml = toBpmnXml(lf);

        expect(xml).toContain('<dc:Bounds x="82" y="82" width="36" height="36" />');

        const imported = fromBpmnXml(xml, createMockLf());
        expect(imported.success).toBe(true);
        const node = imported.nodes?.find(item => item.id === "node-1");
        expect(node?.x).toBe(100);
        expect(node?.y).toBe(100);
    });

    it("使用 LogicFlow 模型实际尺寸（properties.width/height）", () => {
        const lf = createMockLf([
            createNode({
                id: "node-1",
                type: "bpmn:endEvent",
                x: 300,
                y: 200,
                properties: { width: 52, height: 52 } as LogicFlow.NodeData["properties"]
            }),
            createNode({ id: "node-host", type: "bpmn:userTask" }),
            createNode({
                id: "node-2",
                type: "bpmn:boundaryEvent",
                x: 400,
                y: 300,
                properties: {
                    width: 44,
                    height: 44,
                    form: { attachedToRef: "node-host" }
                } as LogicFlow.NodeData["properties"]
            })
        ]);
        const xml = toBpmnXml(lf);

        expect(xml).toContain('<dc:Bounds x="274" y="174" width="52" height="52" />');
        expect(xml).toContain('<dc:Bounds x="378" y="278" width="44" height="44" />');
    });
});

describe("流程 isExecutable", () => {
    it('默认导出 isExecutable="true"', () => {
        const lf = createMockLf([createNode({ id: "node-1", type: "bpmn:startEvent" })]);
        const xml = toBpmnXml(lf);
        expect(xml).toContain('isExecutable="true"');
    });

    it('boolean false 导出为 isExecutable="false"', () => {
        const lf = createMockLf([createNode({ id: "node-1", type: "bpmn:startEvent" })]);
        getProcessContext(lf).isExecutable = false;
        const xml = toBpmnXml(lf);
        expect(xml).toContain('isExecutable="false"');
    });

    it('面板写入的字符串 "false" 导出为 isExecutable="false"', () => {
        const lf = createMockLf([createNode({ id: "node-1", type: "bpmn:startEvent" })]);
        (getProcessContext(lf) as unknown as { isExecutable: unknown }).isExecutable = "false";
        const xml = toBpmnXml(lf);
        expect(xml).toContain('isExecutable="false"');
    });

    it('导入 isExecutable="false" 后再次导出仍为 false', () => {
        const source = createMockLf([createNode({ id: "node-1", type: "bpmn:startEvent" })]);
        getProcessContext(source).isExecutable = false;
        const xml = toBpmnXml(source);

        const target = createMockLf();
        const result = fromBpmnXml(xml, target);
        expect(result.success).toBe(true);
        expect(getProcessContext(target).isExecutable).toBe(false);

        loadImportResult(target, result);
        expect(toBpmnXml(target)).toContain('isExecutable="false"');
    });
});

describe("默认值为 true 的布尔属性", () => {
    it("cancelActivity=false 不会丢失", () => {
        const lf = createMockLf([
            createNode({ id: "node-host", type: "bpmn:userTask" }),
            createNode({
                id: "node-2",
                type: "bpmn:boundaryEvent",
                x: 200,
                y: 150,
                properties: {
                    form: { cancelActivity: "false", attachedToRef: "node-host" }
                } as LogicFlow.NodeData["properties"]
            })
        ]);

        const xml = toBpmnXml(lf);
        expect(xml).toContain('cancelActivity="false"');
        expect(xml).toContain('attachedToRef="node-host"');
    });
});

describe("children 布尔字段", () => {
    it("结束事件默认不输出 terminateEventDefinition", () => {
        const lf = createMockLf([createNode({ id: "node-1", type: "bpmn:endEvent" })]);
        const xml = toBpmnXml(lf);
        expect(xml).not.toContain("terminateEventDefinition");
    });

    it("结束事件启用终止全部时输出 terminateEventDefinition", () => {
        const lf = createMockLf([
            createNode({
                id: "node-1",
                type: "bpmn:endEvent",
                properties: { form: { terminateAll: "true" } } as LogicFlow.NodeData["properties"]
            })
        ]);
        const xml = toBpmnXml(lf);
        expect(xml).toContain("<terminateEventDefinition />");
    });

    it("结束事件的 terminateEventDefinition 导入后可往返导出", () => {
        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL">
    <process id="process-1" name="demo" isExecutable="true">
        <endEvent id="node-1" name="end">
            <terminateEventDefinition />
        </endEvent>
    </process>
</definitions>`;

        const lf = createMockLf();
        const result = fromBpmnXml(xml, lf);
        expect(result.success).toBe(true);

        const form = result.nodes?.[0]?.properties?.form as Record<string, string> | undefined;
        expect(form?.terminateAll).toBe("true");

        loadImportResult(lf, result);
        expect(toBpmnXml(lf)).toContain("<terminateEventDefinition />");
    });

    it("边界事件默认不输出任何事件定义", () => {
        const lf = createMockLf([
            createNode({ id: "node-host", type: "bpmn:userTask" }),
            createNode({
                id: "node-1",
                type: "bpmn:boundaryEvent",
                properties: { form: { attachedToRef: "node-host" } } as LogicFlow.NodeData["properties"]
            })
        ]);
        const xml = toBpmnXml(lf);
        expect(xml).not.toContain("EventDefinition");
    });

    it("边界事件按开关输出指定的事件定义", () => {
        const lf = createMockLf([
            createNode({ id: "node-host", type: "bpmn:userTask" }),
            createNode({
                id: "node-1",
                type: "bpmn:boundaryEvent",
                properties: {
                    form: { attachedToRef: "node-host", timerEventDefinition: "true" }
                } as LogicFlow.NodeData["properties"]
            })
        ]);
        const xml = toBpmnXml(lf);
        expect(xml).toContain("<timerEventDefinition />");
        expect(xml).not.toContain("messageEventDefinition");
        expect(xml).not.toContain("signalEventDefinition");
        expect(xml).not.toContain("errorEventDefinition");
    });

    it("边界事件的事件定义导入后可往返导出", () => {
        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL">
    <process id="process-1" name="demo" isExecutable="true">
        <userTask id="node-host" name="审批" />
        <boundaryEvent id="node-1" name="timeout" cancelActivity="false" attachedToRef="node-host">
            <timerEventDefinition />
        </boundaryEvent>
    </process>
</definitions>`;

        const lf = createMockLf();
        const result = fromBpmnXml(xml, lf);
        expect(result.success).toBe(true);

        const boundary = result.nodes?.find(item => item.id === "node-1");
        const form = boundary?.properties?.form as Record<string, string> | undefined;
        expect(form?.attachedToRef).toBe("node-host");
        expect(form?.attachedToRefLabel).toBe("审批");
        expect(form?.timerEventDefinition).toBe("true");
        expect(form?.messageEventDefinition).toBe("false");
        expect(form?.signalEventDefinition).toBe("false");
        expect(form?.errorEventDefinition).toBe("false");
        expect(form?.cancelActivity).toBe("false");

        loadImportResult(lf, result);
        const exported = toBpmnXml(lf);
        expect(exported).toContain("<timerEventDefinition />");
        expect(exported).not.toContain("messageEventDefinition");
        expect(exported).toContain('cancelActivity="false"');
        expect(exported).toContain('attachedToRef="node-host"');
    });

    it('非布尔 children 字段内容为 "false" 时照常输出', () => {
        const lf = createMockLf([
            createNode({
                id: "node-1",
                type: "bpmn:startEvent",
                properties: { form: { document: "false" } } as LogicFlow.NodeData["properties"]
            })
        ]);
        const xml = toBpmnXml(lf);
        expect(xml).toContain("<documentation>false</documentation>");
    });
});

describe("边界事件宿主 attachedToRef", () => {
    it("缺少 attachedToRef 时导出报错", () => {
        const lf = createMockLf([
            createNode({ id: "node-host", type: "bpmn:userTask" }),
            createNode({ id: "node-1", type: "bpmn:boundaryEvent", text: { x: 0, y: 0, value: "超时" } })
        ]);
        expect(() => toBpmnXml(lf)).toThrow(/缺少宿主活动/);
    });

    it("宿主不存在时导出报错", () => {
        const lf = createMockLf([
            createNode({
                id: "node-1",
                type: "bpmn:boundaryEvent",
                properties: { form: { attachedToRef: "missing-host" } } as LogicFlow.NodeData["properties"]
            })
        ]);
        expect(() => toBpmnXml(lf)).toThrow(/宿主活动不存在/);
    });

    it("宿主不是活动节点时导出报错", () => {
        const lf = createMockLf([
            createNode({ id: "node-start", type: "bpmn:startEvent" }),
            createNode({
                id: "node-1",
                type: "bpmn:boundaryEvent",
                properties: { form: { attachedToRef: "node-start" } } as LogicFlow.NodeData["properties"]
            })
        ]);
        expect(() => toBpmnXml(lf)).toThrow(/只能附加到/);
    });

    it("导出时 attachedToRef 随节点 id 规范化一起映射", () => {
        const lf = createMockLf([
            createNode({ id: "9-host", type: "bpmn:userTask" }),
            createNode({
                id: "node-1",
                type: "bpmn:boundaryEvent",
                properties: { form: { attachedToRef: "9-host" } } as LogicFlow.NodeData["properties"]
            })
        ]);
        const xml = toBpmnXml(lf);
        expect(xml).toContain('id="node-9-host"');
        expect(xml).toContain('attachedToRef="node-9-host"');
    });
});
