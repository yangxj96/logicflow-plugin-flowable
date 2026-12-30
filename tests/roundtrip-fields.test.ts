import { describe, expect, it, vi } from "vitest";
import type LogicFlow from "@logicflow/core";
import { toBpmnXml } from "../src/features/export/builder";
import { fromBpmnXml } from "../src/features/import/parser";
import { getProcessContext, initProcessContext } from "../src/features/context/process";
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

function loadImportResult(lf: LogicFlow, result: ImportResult): void {
    const mock = lf as unknown as MockLf;
    mock.graphModel.nodes = (result.nodes ?? []).map(data => ({ getData: () => data as LogicFlow.NodeData }));
    mock.graphModel.edges = (result.edges ?? []).map(data => ({ getData: () => data as LogicFlow.EdgeData }));
}

function wrapXml(body: string, namespace = "http://flowable.org/process"): string {
    return `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:flowable="http://flowable.org/bpmn" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" targetNamespace="${namespace}">
    <process id="process-1" name="demo" isExecutable="true">
${body}
    </process>
</definitions>`;
}

describe("流程级字段往返", () => {
    it("导入并导出 targetNamespace/documentation，缺失时清空旧值", () => {
        const lf = createMockLf();
        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="http://example.com/custom">
    <process id="process-1" name="demo" isExecutable="true">
        <documentation>流程说明</documentation>
        <startEvent id="node-1" name="start" />
    </process>
</definitions>`;
        const result = fromBpmnXml(xml, lf);
        expect(result.success).toBe(true);
        const ctx = getProcessContext(lf);
        expect(ctx.category).toBe("http://example.com/custom");
        expect(ctx.documentation).toBe("流程说明");

        loadImportResult(lf, result);
        const exported = toBpmnXml(lf);
        expect(exported).toContain('targetNamespace="http://example.com/custom"');
        expect(exported).toContain("<documentation>流程说明</documentation>");

        // 同一实例导入无分类/说明的流程时显式清空
        const second = fromBpmnXml(wrapXml(`<startEvent id="node-2" name="s2" />`), lf);
        expect(second.success).toBe(true);
        expect(getProcessContext(lf).category).toBe("");
        expect(getProcessContext(lf).documentation).toBe("");
    });
});

describe("顺序流字段往返", () => {
    it("导入并导出 skipExpression/文档/条件表达式", () => {
        const lf = createMockLf();
        const xml = wrapXml(
            `<startEvent id="node-1" name="start" />
        <endEvent id="node-2" name="end" />
        <sequenceFlow id="edge-1" name="flow" sourceRef="node-1" targetRef="node-2" flowable:skipExpression="\${skip}">
            <documentation>连线说明</documentation>
            <conditionExpression xsi:type="tFormalExpression">\${ok}</conditionExpression>
        </sequenceFlow>`
        );
        const result = fromBpmnXml(xml, lf);
        expect(result.success).toBe(true);
        const form = result.edges?.[0]?.properties?.form as Record<string, string>;
        expect(form["flowable:skipExpression"]).toBe("${skip}");
        expect(form.document).toBe("连线说明");
        expect(form.conditionExpression).toBe("${ok}");

        loadImportResult(lf, result);
        const exported = toBpmnXml(lf);
        expect(exported).toContain('flowable:skipExpression="${skip}"');
        expect(exported).toContain("<documentation>连线说明</documentation>");
        expect(exported).toContain("<conditionExpression");
    });
});

describe("无名节点往返", () => {
    it("无 name 的节点导入导出不会写入标签名", () => {
        const lf = createMockLf();
        const result = fromBpmnXml(wrapXml(`<userTask id="node-1" />`), lf);
        expect(result.success).toBe(true);
        const node = result.nodes?.[0];
        expect(node?.properties?.form?.name).toBe("");
        expect(node?.text).toBe("");

        loadImportResult(lf, result);
        const exported = toBpmnXml(lf);
        expect(exported).toMatch(/<userTask id="node-1" \/>/);
        expect(exported).not.toContain('name="userTask"');
    });
});

describe("网关默认流映射", () => {
    function createGatewayLf(defaultValue: string, edgeSource = "gateway-1") {
        const nodes = [
            {
                id: "gateway-1",
                type: "bpmn:exclusiveGateway",
                x: 100,
                y: 100,
                text: "gw",
                properties: { form: { default: defaultValue } }
            },
            { id: "9-target", type: "bpmn:endEvent", x: 300, y: 100, text: "end", properties: {} }
        ] as unknown as LogicFlow.NodeData[];
        const edges = [
            {
                id: "9-edge",
                type: "bpmn:sequenceFlow",
                sourceNodeId: edgeSource,
                targetNodeId: "9-target",
                text: "flow",
                properties: {}
            } as unknown as LogicFlow.EdgeData
        ];
        return createMockLf(nodes, edges);
    }

    it("default 随边 ID 规范化一起映射", () => {
        const xml = toBpmnXml(createGatewayLf("9-edge"));
        expect(xml).toContain('id="edge-9-edge"');
        expect(xml).toContain('default="edge-9-edge"');
    });

    it("default 指向不存在的边时报错", () => {
        expect(() => toBpmnXml(createGatewayLf("missing-edge"))).toThrow(/默认流不存在/);
    });

    it("default 不是当前网关出线时报错", () => {
        expect(() => toBpmnXml(createGatewayLf("9-edge", "other-source"))).toThrow(/必须是该网关的出线/);
    });

    it("顺序流引用不存在节点时导出报错", () => {
        const lf = createMockLf(
            [{ id: "node-1", type: "bpmn:startEvent", x: 0, y: 0, text: "s", properties: {} } as any],
            [
                {
                    id: "edge-1",
                    type: "bpmn:sequenceFlow",
                    sourceNodeId: "node-1",
                    targetNodeId: "missing",
                    text: "flow",
                    properties: {}
                } as any
            ]
        );
        expect(() => toBpmnXml(lf)).toThrow(/引用了不存在的节点/);
    });
});
