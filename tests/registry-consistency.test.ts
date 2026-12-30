import { describe, expect, it } from "vitest";
import { NODE_ICONS, NODE_TYPE_NAMES, NODE_TYPES } from "../src/core/constants";
import { getSchemaByType } from "../src/features/schema";
import { getNodeBehavior } from "../src/features/behaviors";
import { DND_ITEMS } from "../src/panel/dnd";
import { BPMN_ELEMENT_TAGS } from "../src/features/export/types";
import { VALID_FLOW_ELEMENTS, XML_TAG_TO_TYPE } from "../src/features/import/types";
import { initElements } from "../src/elements";

const FLOW_NODE_TYPES = Object.values(NODE_TYPES).filter(
    type => type !== NODE_TYPES.PROCESS && type !== NODE_TYPES.SEQUENCE_FLOW
);

describe("节点注册完整性", () => {
    it("每个 BPMN 类型都有名称、Schema、行为与导入导出映射", () => {
        for (const type of Object.values(NODE_TYPES)) {
            if (type === NODE_TYPES.PROCESS) continue;
            const tag = type.slice("bpmn:".length);

            expect(NODE_TYPE_NAMES[type], type).toBeTruthy();
            expect(getSchemaByType(type).length, type).toBeGreaterThan(0);
            if (type !== NODE_TYPES.SEQUENCE_FLOW) {
                expect(getNodeBehavior(type), type).toBeDefined();
            }
            expect(BPMN_ELEMENT_TAGS[type], type).toBe(tag);
            expect(XML_TAG_TO_TYPE[tag], type).toBe(type);
            expect(VALID_FLOW_ELEMENTS.has(tag), type).toBe(true);
        }
    });

    it("每个可拖拽节点都有图标且所有节点均完成元素注册", () => {
        for (const item of DND_ITEMS) {
            expect(item.icon, item.type).toBeTruthy();
        }
        expect(new Set(DND_ITEMS.map(item => item.type)).size).toBe(DND_ITEMS.length);
        expect(DND_ITEMS.map(item => item.type).sort()).toEqual([...FLOW_NODE_TYPES].sort());

        const registered = new Set<string>();
        initElements({
            register: ({ type }: { type: string }) => registered.add(type)
        } as never);

        for (const type of Object.values(NODE_TYPES)) {
            if (type === NODE_TYPES.PROCESS) continue;
            expect(registered.has(type), type).toBe(true);
        }

        for (const [key, type] of Object.entries(NODE_TYPES)) {
            if (key === "PROCESS" || key === "SEQUENCE_FLOW") continue;
            expect(NODE_ICONS[key as keyof typeof NODE_ICONS], type).toBeTruthy();
        }
    });

    it("保留历史导入标签别名", () => {
        expect(XML_TAG_TO_TYPE.expandedSubProcess).toBe(NODE_TYPES.SUB_PROCESS);
        expect(XML_TAG_TO_TYPE.manualTask).toBe(NODE_TYPES.USER_TASK);
        expect(XML_TAG_TO_TYPE.businessRuleTask).toBe(NODE_TYPES.SERVICE_TASK);
        expect(VALID_FLOW_ELEMENTS.has("manualTask")).toBe(true);
    });

    it("不把 process 当作流程元素导出映射", () => {
        expect(BPMN_ELEMENT_TAGS[NODE_TYPES.PROCESS]).toBeUndefined();
        expect(XML_TAG_TO_TYPE.process).toBeUndefined();
    });
});
