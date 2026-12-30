import { describe, expect, it, vi } from "vitest";
import type LogicFlow from "@logicflow/core";
import { toBpmnXml } from "../src/features/export/builder";
import { fromBpmnXml } from "../src/features/import/parser";
import { initProcessContext } from "../src/features/context/process";
import type { ImportResult } from "../src/features/import/types";

interface MockLf {
    extension: Record<string, never>;
    graphModel: {
        nodes: Array<{ getData: () => LogicFlow.NodeData }>;
        edges: Array<{ getData: () => LogicFlow.EdgeData }>;
    };
    emit: ReturnType<typeof vi.fn>;
    render: ReturnType<typeof vi.fn>;
}

function createMockLf(nodes: any[] = [], edges: any[] = []): LogicFlow {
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

function loadImportResult(lf: LogicFlow, result: ImportResult): void {
    const mock = lf as unknown as MockLf;
    mock.graphModel.nodes = (result.nodes ?? []).map(data => ({ getData: () => data as LogicFlow.NodeData }));
    mock.graphModel.edges = (result.edges ?? []).map(data => ({ getData: () => data as LogicFlow.EdgeData }));
}

function node(id: string, type: string, overrides: Record<string, unknown> = {}) {
    return {
        id,
        type,
        x: 100,
        y: 100,
        text: id,
        properties: {},
        ...overrides
    };
}

function edge(id: string, sourceNodeId: string, targetNodeId: string) {
    return {
        id,
        type: "bpmn:sequenceFlow",
        sourceNodeId,
        targetNodeId,
        text: id,
        properties: {}
    };
}

function findById(root: Document | Element, id: string): Element | undefined {
    return Array.from(root.getElementsByTagName("*")).find(el => el.getAttribute("id") === id);
}

function parentElementId(el: Element | undefined): string | null {
    return el?.parentElement?.getAttribute("id") ?? el?.parentElement?.localName ?? null;
}

function wrapXml(body: string, di = ""): string {
    return `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:flowable="http://flowable.org/bpmn"
    xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
    xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
    xmlns:di="http://www.omg.org/spec/DD/20100524/DI">
    <process id="process-1" name="demo" isExecutable="true">
${body}
    </process>
${di}
</definitions>`;
}

const NESTED_PROCESS_BODY = `
        <startEvent id="node-top-start" name="开始" />
        <subProcess id="node-sub-1" name="子流程">
            <startEvent id="node-inner-start" name="内开始" />
            <userTask id="node-inner-task" name="内任务" />
            <endEvent id="node-inner-end" name="内结束" />
            <sequenceFlow id="edge-inner-flow-1" sourceRef="node-inner-start" targetRef="node-inner-task" />
            <sequenceFlow id="edge-inner-flow-2" sourceRef="node-inner-task" targetRef="node-inner-end" />
        </subProcess>
        <endEvent id="node-top-end" name="结束" />
        <sequenceFlow id="edge-top-flow-1" sourceRef="node-top-start" targetRef="node-sub-1" />
        <sequenceFlow id="edge-top-flow-2" sourceRef="node-sub-1" targetRef="node-top-end" />
`;

describe("子流程嵌套导出", () => {
    it("将子节点与内部连线写入 subProcess 容器", () => {
        const lf = createMockLf(
            [
                node("node-start", "bpmn:startEvent"),
                node("node-sub", "bpmn:subProcess", {
                    children: ["node-inner-start", "node-inner-task"],
                    properties: { width: 320, height: 180 } as any
                }),
                node("node-inner-start", "bpmn:startEvent"),
                node("node-inner-task", "bpmn:userTask"),
                node("node-end", "bpmn:endEvent")
            ],
            [
                edge("edge-top-1", "node-start", "node-sub"),
                edge("edge-top-2", "node-sub", "node-end"),
                edge("edge-inner", "node-inner-start", "node-inner-task")
            ]
        );
        const xml = toBpmnXml(lf);
        const doc = new DOMParser().parseFromString(xml, "application/xml");

        const sub = findById(doc, "node-sub");
        expect(sub?.localName).toBe("subProcess");
        expect(parentElementId(findById(doc, "node-inner-start"))).toBe("node-sub");
        expect(parentElementId(findById(doc, "node-inner-task"))).toBe("node-sub");
        expect(parentElementId(findById(doc, "edge-inner"))).toBe("node-sub");
        expect(parentElementId(findById(doc, "edge-top-1"))).not.toBe("node-sub");
        expect(parentElementId(findById(doc, "edge-top-2"))).not.toBe("node-sub");
        // 子节点不会作为 process 的直接元素重复输出
        expect(doc.getElementsByTagName("userTask").length).toBe(1);
        expect(doc.getElementsByTagName("sequenceFlow").length).toBe(3);
    });

    it("嵌套子流程导出保留多级容器结构", () => {
        const lf = createMockLf([
            node("node-outer", "bpmn:subProcess", {
                children: ["node-inner-sub", "node-outer-task"],
                properties: {}
            }),
            node("node-inner-sub", "bpmn:subProcess", {
                children: ["node-inner-task"],
                properties: {}
            }),
            node("node-outer-task", "bpmn:userTask"),
            node("node-inner-task", "bpmn:userTask")
        ]);
        const xml = toBpmnXml(lf);
        const doc = new DOMParser().parseFromString(xml, "application/xml");

        expect(parentElementId(findById(doc, "node-inner-sub"))).toBe("node-outer");
        expect(parentElementId(findById(doc, "node-outer-task"))).toBe("node-outer");
        expect(parentElementId(findById(doc, "node-inner-task"))).toBe("node-inner-sub");
    });

    it("子节点使用无前缀 UUID 时随节点 ID 规范化映射", () => {
        const subId = "11111111-1111-4111-8111-111111111111";
        const childId = "22222222-2222-4222-8222-222222222222";
        const lf = createMockLf([
            node(subId, "bpmn:subProcess", { children: [childId], properties: {} }),
            node(childId, "bpmn:userTask")
        ]);
        const xml = toBpmnXml(lf);
        const doc = new DOMParser().parseFromString(xml, "application/xml");

        expect(findById(doc, `node-${subId}`)?.localName).toBe("subProcess");
        expect(parentElementId(findById(doc, `node-${childId}`))).toBe(`node-${subId}`);
    });

    it("跨子流程边界的顺序流导出报错", () => {
        const lf = createMockLf(
            [
                node("node-sub", "bpmn:subProcess", { children: ["node-inner"], properties: {} }),
                node("node-inner", "bpmn:userTask"),
                node("node-outside", "bpmn:userTask")
            ],
            [edge("edge-cross", "node-inner", "node-outside")]
        );
        expect(() => toBpmnXml(lf)).toThrow(/不能跨越子流程边界/);
    });

    it("边界事件与宿主不在同一容器时导出报错", () => {
        const lf = createMockLf([
            node("node-sub", "bpmn:subProcess", { children: ["node-host"], properties: {} }),
            node("node-host", "bpmn:userTask"),
            node("node-boundary", "bpmn:boundaryEvent", {
                properties: { form: { attachedToRef: "node-host" } } as any
            })
        ]);
        expect(() => toBpmnXml(lf)).toThrow(/必须与宿主活动位于同一流程或同一子流程内/);
    });

    it("节点同时属于多个子流程时导出报错", () => {
        const lf = createMockLf([
            node("node-sub-a", "bpmn:subProcess", { children: ["node-inner"], properties: {} }),
            node("node-sub-b", "bpmn:subProcess", { children: ["node-inner"], properties: {} }),
            node("node-inner", "bpmn:userTask")
        ]);
        expect(() => toBpmnXml(lf)).toThrow(/不能同时属于多个子流程/);
    });

    it("子流程循环嵌套时导出报错", () => {
        const lf = createMockLf([
            node("node-sub-a", "bpmn:subProcess", { children: ["node-sub-b"], properties: {} }),
            node("node-sub-b", "bpmn:subProcess", { children: ["node-sub-a"], properties: {} })
        ]);
        expect(() => toBpmnXml(lf)).toThrow(/循环引用/);
    });
});

describe("子流程嵌套导入", () => {
    it("递归导入子流程内部节点与连线并写入容器成员", () => {
        const lf = createMockLf();
        const result = fromBpmnXml(wrapXml(NESTED_PROCESS_BODY), lf);
        expect(result.success).toBe(true);

        const sub = result.nodes?.find(item => item.id === "node-sub-1");
        const children = (sub?.properties as { children?: string[] } | undefined)?.children;
        expect(children).toEqual(["node-inner-start", "node-inner-task", "node-inner-end"]);

        expect(result.nodes?.map(item => item.id)).toEqual(
            expect.arrayContaining([
                "node-top-start",
                "node-sub-1",
                "node-inner-start",
                "node-inner-task",
                "node-inner-end",
                "node-top-end"
            ])
        );
        expect(result.edges?.map(item => item.id)).toEqual(
            expect.arrayContaining(["edge-inner-flow-1", "edge-inner-flow-2", "edge-top-flow-1", "edge-top-flow-2"])
        );
    });

    it("导入后再次导出保持嵌套结构（往返）", () => {
        const lf = createMockLf();
        const result = fromBpmnXml(wrapXml(NESTED_PROCESS_BODY), lf);
        expect(result.success).toBe(true);
        loadImportResult(lf, result);

        const exported = toBpmnXml(lf);
        const doc = new DOMParser().parseFromString(exported, "application/xml");
        expect(parentElementId(findById(doc, "node-inner-start"))).toBe("node-sub-1");
        expect(parentElementId(findById(doc, "node-inner-task"))).toBe("node-sub-1");
        expect(parentElementId(findById(doc, "edge-inner-flow-1"))).toBe("node-sub-1");
        expect(parentElementId(findById(doc, "edge-top-flow-1"))).not.toBe("node-sub-1");

        // 再次导入，结构仍稳定
        const second = fromBpmnXml(exported, createMockLf());
        expect(second.success).toBe(true);
        const sub = second.nodes?.find(item => item.id === "node-sub-1");
        expect((sub?.properties as { children?: string[] } | undefined)?.children).toEqual([
            "node-inner-start",
            "node-inner-task",
            "node-inner-end"
        ]);
    });

    it("恢复子流程 DI 尺寸与内部节点坐标", () => {
        const di = `
    <bpmndi:BPMNDiagram>
        <bpmndi:BPMNPlane bpmnElement="process-1">
            <bpmndi:BPMNShape bpmnElement="node-sub-1">
                <dc:Bounds x="100" y="100" width="400" height="260" />
            </bpmndi:BPMNShape>
            <bpmndi:BPMNShape bpmnElement="node-inner-task">
                <dc:Bounds x="180" y="180" width="120" height="70" />
            </bpmndi:BPMNShape>
        </bpmndi:BPMNPlane>
    </bpmndi:BPMNDiagram>`;
        const result = fromBpmnXml(wrapXml(NESTED_PROCESS_BODY, di), createMockLf());
        expect(result.success).toBe(true);

        const sub = result.nodes?.find(item => item.id === "node-sub-1");
        expect(sub?.properties?.width).toBe(400);
        expect(sub?.properties?.height).toBe(260);
        expect(sub?.x).toBe(300);
        expect(sub?.y).toBe(230);

        const task = result.nodes?.find(item => item.id === "node-inner-task");
        expect(task?.x).toBe(240);
        expect(task?.y).toBe(215);
    });

    it("没有 DI 时子流程内部节点自动布局在容器范围内", () => {
        const result = fromBpmnXml(wrapXml(NESTED_PROCESS_BODY), createMockLf());
        expect(result.success).toBe(true);

        const sub = result.nodes?.find(item => item.id === "node-sub-1")!;
        const width = sub.properties?.width as number;
        const height = sub.properties?.height as number;
        expect(width).toBeGreaterThan(200);
        expect(height).toBeGreaterThan(160);

        const innerNodes = ["node-inner-start", "node-inner-task", "node-inner-end"].map(id =>
            result.nodes?.find(item => item.id === id)!
        );
        for (const inner of innerNodes) {
            expect(Math.abs((inner.x ?? 0) - (sub.x ?? 0))).toBeLessThan(width / 2);
            expect(Math.abs((inner.y ?? 0) - (sub.y ?? 0))).toBeLessThan(height / 2);
        }
    });

    it("支持嵌套子流程递归导入", () => {
        const xml = wrapXml(`
        <subProcess id="outer" name="外层">
            <subProcess id="inner" name="内层">
                <userTask id="node-inner-task" name="任务" />
            </subProcess>
        </subProcess>`);
        const result = fromBpmnXml(xml, createMockLf());
        expect(result.success).toBe(true);

        const outer = result.nodes?.find(item => item.id === "outer");
        const inner = result.nodes?.find(item => item.id === "inner");
        expect((outer?.properties as { children?: string[] } | undefined)?.children).toEqual(["inner"]);
        expect((inner?.properties as { children?: string[] } | undefined)?.children).toEqual(["node-inner-task"]);
    });
});
