import { describe, expect, it, vi } from "vitest";
import type LogicFlow from "@logicflow/core";
import { toBpmnXml } from "../src/features/export/builder";
import { fromBpmnXml } from "../src/features/import/parser";
import { getProcessContext, initProcessContext } from "../src/features/context/process";
import type { ImportResult } from "../src/features/import/types";
import { IntermediateThrowEventSchema } from "../src/features/schema/nodes/event/intermediate-throw-event";

interface MockLf {
    extension: Record<string, never>;
    graphModel: {
        nodes: Array<{ getData: () => any }>;
        edges: Array<{ getData: () => any; pointsList?: Array<{ x: number; y: number }> }>;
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
    mock.graphModel.nodes = (result.nodes ?? []).map(data => ({ getData: () => data }));
    mock.graphModel.edges = (result.edges ?? []).map(data => ({ getData: () => data }));
}

function wrapXml(body: string, ns = "http://www.omg.org/spec/BPMN/20100524/MODEL"): string {
    return `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="${ns}" xmlns:flowable="http://flowable.org/bpmn" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
    <process id="process-1" name="demo" isExecutable="true">
${body}
    </process>
</definitions>`;
}

describe("P2 导出约束", () => {
    it("禁止静默平铺子流程内部节点", () => {
        const lf = createMockLf([
            {
                id: "node-sub",
                type: "bpmn:subProcess",
                x: 100,
                y: 100,
                text: "sub",
                children: ["node-child"],
                properties: {}
            }
        ]);
        expect(() => toBpmnXml(lf)).toThrow(/暂不支持导出包含子节点的子流程/);
    });

    it("同一事件启用多个事件定义时报错", () => {
        const lf = createMockLf([
            {
                id: "node-host",
                type: "bpmn:userTask",
                x: 100,
                y: 100,
                text: "host",
                properties: {}
            },
            {
                id: "node-1",
                type: "bpmn:boundaryEvent",
                x: 200,
                y: 100,
                text: "boundary",
                properties: {
                    form: {
                        attachedToRef: "node-host",
                        timerEventDefinition: "true",
                        messageEventDefinition: "true"
                    }
                }
            }
        ]);
        expect(() => toBpmnXml(lf)).toThrow(/只能启用一个事件定义/);
    });

    it("文档子元素排在脚本/事件定义之前", () => {
        const lf = createMockLf([
            {
                id: "node-1",
                type: "bpmn:scriptTask",
                x: 100,
                y: 100,
                text: "script",
                properties: { form: { script: "return 1;", document: "说明" } }
            }
        ]);
        const xml = toBpmnXml(lf);
        expect(xml.indexOf("<documentation>说明</documentation>")).toBeGreaterThan(-1);
        expect(xml.indexOf("<documentation>说明</documentation>")).toBeLessThan(xml.indexOf("<script><![CDATA["));
    });

    it("CDATA 内容中的 ]]> 被拆分并可往返解析", () => {
        const script = `const x = "]]>";`;
        const lf = createMockLf([
            {
                id: "node-1",
                type: "bpmn:scriptTask",
                x: 100,
                y: 100,
                text: "script",
                properties: { form: { script } }
            }
        ]);
        const xml = toBpmnXml(lf);
        expect(xml).toContain("]]]]><![CDATA[>");

        const imported = fromBpmnXml(xml, createMockLf());
        expect(imported.success).toBe(true);
        const form = imported.nodes?.[0]?.properties?.form as Record<string, string>;
        expect(form.script).toBe(script);
    });

    it('非布尔字符串值 "false" 不再被跳过', () => {
        const lf = createMockLf([
            {
                id: "node-1",
                type: "bpmn:userTask",
                x: 100,
                y: 100,
                text: "task",
                properties: { form: { "flowable:priority": "false" } }
            }
        ]);
        expect(toBpmnXml(lf)).toContain('flowable:priority="false"');
    });

    it("子流程独占模式默认输出 true，关闭时输出 false", () => {
        const defaultLf = createMockLf([
            { id: "node-1", type: "bpmn:subProcess", x: 100, y: 100, text: "sub", properties: {} }
        ]);
        expect(toBpmnXml(defaultLf)).toContain('flowable:exclusive="true"');

        const disabledLf = createMockLf([
            {
                id: "node-1",
                type: "bpmn:subProcess",
                x: 100,
                y: 100,
                text: "sub",
                properties: { form: { "flowable:exclusive": "false" } }
            }
        ]);
        expect(toBpmnXml(disabledLf)).toContain('flowable:exclusive="false"');
    });
});

describe("P2 导入约束", () => {
    it("保留事件定义内部配置并往返导出", () => {
        const xml = wrapXml(
            `<userTask id="node-host" name="审批" />
        <boundaryEvent id="node-1" name="超时" attachedToRef="node-host">
            <timerEventDefinition>
                <timeDuration>PT1H</timeDuration>
            </timerEventDefinition>
        </boundaryEvent>`
        );
        const lf = createMockLf();
        const result = fromBpmnXml(xml, lf);
        expect(result.success).toBe(true);
        const boundary = result.nodes?.find(node => node.id === "node-1");
        const form = boundary?.properties?.form as Record<string, any>;
        expect(form.timerEventDefinition).toBe("true");
        expect(form.__rawChildren?.timerEventDefinition).toContain("PT1H");

        loadImportResult(lf, result);
        const exported = toBpmnXml(lf);
        expect(exported).toContain("<timeDuration>PT1H</timeDuration>");
    });

    it("重复 ID 的节点生成唯一 ID，引用通过映射解析", () => {
        const xml = wrapXml(
            `<userTask id="dup" name="first" />
        <endEvent id="dup" name="second" />
        <sequenceFlow id="edge-1" sourceRef="dup" targetRef="dup" />`
        );
        const lf = createMockLf();
        const result = fromBpmnXml(xml, lf);
        expect(result.success).toBe(true);
        const ids = (result.nodes ?? []).map(node => node.id);
        expect(new Set(ids).size).toBe(2);
        expect(result.edges?.[0]?.sourceNodeId).toBe(ids[0]);
    });

    it("非法边界事件宿主导入时发出告警而非静默", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const xml = wrapXml(`<boundaryEvent id="node-1" name="b" />`);
        const lf = createMockLf();
        const result = fromBpmnXml(xml, lf);
        expect(result.success).toBe(true);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("缺少宿主活动"));
        warn.mockRestore();
    });

    it("跳过外来命名空间中的同名元素，并正确解析 isExecutable=0", () => {
        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:ext="http://example.com/ext">
    <process id="process-1" name="demo" isExecutable="0">
        <ext:userTask id="ext-task" name="external" />
        <ext:documentation>外部说明</ext:documentation>
        <startEvent id="node-1" name="start" />
    </process>
</definitions>`;
        const lf = createMockLf();
        const result = fromBpmnXml(xml, lf);
        expect(result.success).toBe(true);
        expect(result.nodes?.map(node => node.id)).toEqual(["node-1"]);
        expect(getProcessContext(lf).isExecutable).toBe(false);
        expect(getProcessContext(lf).documentation).toBe("");
    });
});

describe("P2 DI 与 Schema", () => {
    it("优先导出边的实际 pointsList 路径点", () => {
        const startNode = { id: "node-1", type: "bpmn:startEvent", x: 50, y: 50, text: "s", properties: {} };
        const endNode = { id: "node-2", type: "bpmn:endEvent", x: 250, y: 110, text: "e", properties: {} };
        const edgeData = {
            id: "edge-1",
            type: "bpmn:sequenceFlow",
            sourceNodeId: "node-1",
            targetNodeId: "node-2",
            properties: {}
        };
        const lf = {
            extension: {},
            graphModel: {
                nodes: [{ getData: () => startNode }, { getData: () => endNode }],
                edges: [
                    {
                        getData: () => edgeData,
                        pointsList: [
                            { x: 40, y: 50 },
                            { x: 150, y: 50 },
                            { x: 150, y: 110 },
                            { x: 190, y: 110 }
                        ]
                    }
                ]
            },
            emit: vi.fn(),
            render: vi.fn()
        };
        initProcessContext(lf as unknown as LogicFlow);
        const xml = toBpmnXml(lf as unknown as LogicFlow);

        expect(xml).toContain('<di:waypoint x="40" y="50" />');
        expect(xml).toContain('<di:waypoint x="150" y="50" />');
        expect(xml).toContain('<di:waypoint x="190" y="110" />');
    });

    it("中间抛出事件不再暴露 timerEventDefinition", () => {
        expect(IntermediateThrowEventSchema.some(item => item.field === "timerEventDefinition")).toBe(false);
    });
});
