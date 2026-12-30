import { describe, expect, it, vi } from "vitest";
import type LogicFlow from "@logicflow/core";
import { fromBpmnXml } from "../src/features/import/parser";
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

function createMockLf(): LogicFlow {
    const lf: MockLf = {
        extension: {},
        graphModel: { nodes: [], edges: [] },
        emit: vi.fn(),
        render: vi.fn()
    };
    initProcessContext(lf as unknown as LogicFlow);
    return lf as unknown as LogicFlow;
}

function wrapXml(body: string): string {
    return `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:flowable="http://flowable.org/bpmn">
    <process id="process-1" name="demo" isExecutable="true">
${body}
    </process>
</definitions>`;
}

describe("XML 预处理", () => {
    it("不修改 CDATA 脚本中的标签样式文本", () => {
        const script = `const html = '<div class="a" class="b">x</div>';`;
        const lf = createMockLf();
        const result = fromBpmnXml(
            wrapXml(
                `<scriptTask id="node-1" name="script" scriptFormat="javascript"><script><![CDATA[${script}]]></script></scriptTask>`
            ),
            lf
        );

        expect(result.success).toBe(true);
        const form = result.nodes?.[0]?.properties?.form as Record<string, string>;
        expect(form.script).toBe(script);
    });

    it("保留含 > 和 / 的属性值，并去除真实标签中的重复属性", () => {
        const lf = createMockLf();
        const result = fromBpmnXml(
            wrapXml(
                `<!-- <comment a="1" a="2"> -->` +
                    `<userTask id="node-1" name="A > B" name="duplicate" flowable:formKey="a/b" flowable:formKey="c/d" />`
            ),
            lf
        );

        expect(result.success).toBe(true);
        const form = result.nodes?.[0]?.properties?.form as Record<string, string>;
        expect(form.name).toBe("A > B");
        expect(form["flowable:formKey"]).toBe("a/b");
    });
});

describe("导入健壮性", () => {
    it("过滤引用不存在节点的悬空连线", () => {
        const lf = createMockLf();
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const result = fromBpmnXml(
            wrapXml(
                `<startEvent id="node-1" name="start" />` +
                    `<endEvent id="node-2" name="end" />` +
                    `<sequenceFlow id="edge-1" sourceRef="node-1" targetRef="missing" />`
            ),
            lf
        );
        warn.mockRestore();

        expect(result.success).toBe(true);
        expect(result.edges).toHaveLength(0);
        expect((lf as unknown as MockLf).render).toHaveBeenCalledWith(expect.objectContaining({ edges: [] }));
    });

    it("render 抛错时返回失败结果且不污染流程上下文", () => {
        const lf = createMockLf();
        const mock = lf as unknown as MockLf;
        mock.render.mockImplementation(() => {
            throw new Error("render boom");
        });
        const before = { ...getProcessContext(lf) };

        const result = fromBpmnXml(wrapXml(`<startEvent id="node-1" name="changed" />`), lf);

        expect(result.success).toBe(false);
        expect(result.message).toContain("render boom");
        expect(getProcessContext(lf)).toEqual(before);
        expect(mock.emit).not.toHaveBeenCalledWith("process:change", expect.anything());
    });
});
