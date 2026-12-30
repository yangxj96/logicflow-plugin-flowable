import type { FormItemRule } from "element-plus";
import { type Property } from "../../features/schema/types";

/**
 * 将属性 Schema 的校验规则转换为 Element Plus 表单规则
 */
export function buildFormItemRules(schema: Property): FormItemRule[] | undefined {
    const rules = schema.rules;
    if (!rules) return undefined;

    const trigger = ["blur", "change"];
    const formRules: FormItemRule[] = [];

    if (rules.required) {
        formRules.push({
            required: true,
            message: rules.message ?? `${schema.label}不能为空`,
            trigger
        });
    }
    if (rules.minLength != null) {
        formRules.push({
            min: rules.minLength,
            message: rules.message ?? `${schema.label}至少 ${rules.minLength} 个字符`,
            trigger
        });
    }
    if (rules.maxLength != null) {
        formRules.push({
            max: rules.maxLength,
            message: rules.message ?? `${schema.label}最多 ${rules.maxLength} 个字符`,
            trigger
        });
    }
    if (rules.pattern) {
        formRules.push({
            pattern: new RegExp(rules.pattern),
            message: rules.message ?? `${schema.label}格式不正确`,
            trigger
        });
    }

    return formRules.length > 0 ? formRules : undefined;
}
