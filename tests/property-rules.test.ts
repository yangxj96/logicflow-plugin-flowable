import { describe, expect, it } from "vitest";
import { buildFormItemRules } from "../src/panel/property/property.rules";
import { BoundaryEventSchema } from "../src/features/schema/nodes/event/boundary-event";
import { type Property } from "../src/features/schema/types";

function createSchema(overrides: Partial<Property> = {}): Property {
    return {
        field: "code",
        label: "编码",
        type: "inline",
        component: "string",
        default: "",
        ...overrides
    };
}

describe("buildFormItemRules", () => {
    it("没有 rules 时返回 undefined", () => {
        expect(buildFormItemRules(createSchema())).toBeUndefined();
    });

    it("映射必填、长度与正则校验规则", () => {
        const rules = buildFormItemRules(
            createSchema({
                rules: {
                    required: true,
                    minLength: 2,
                    maxLength: 8,
                    pattern: "^[a-z]+$"
                }
            })
        );

        expect(rules).toHaveLength(4);
        expect(rules?.[0]).toMatchObject({ required: true, message: "编码不能为空" });
        expect(rules?.[1]).toMatchObject({ min: 2, message: "编码至少 2 个字符" });
        expect(rules?.[2]).toMatchObject({ max: 8, message: "编码最多 8 个字符" });
        expect(rules?.[3]?.pattern).toBeInstanceOf(RegExp);
        expect((rules?.[3]?.pattern as RegExp).test("abc")).toBe(true);
        expect((rules?.[3]?.pattern as RegExp).test("ABC")).toBe(false);
        expect(rules?.[3]).toMatchObject({ message: "编码格式不正确" });
    });

    it("自定义提示优先用于全部规则", () => {
        const rules = buildFormItemRules(
            createSchema({
                rules: {
                    required: true,
                    minLength: 3,
                    message: "自定义提示"
                }
            })
        );

        expect(rules?.map(rule => rule.message)).toEqual(["自定义提示", "自定义提示"]);
    });

    it("边界事件 Schema 的必填约束可转换为表单规则", () => {
        const schema = BoundaryEventSchema.find(item => item.field === "attachedToRef")!;
        const rules = buildFormItemRules(schema);

        expect(rules?.[0]).toMatchObject({
            required: true,
            message: "请选择边界事件附着的宿主活动"
        });
    });
});
