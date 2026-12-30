import { type FormModel } from "../../core/domain-types";
import { type Property } from "./types";

/**
 * 表单默认值上下文
 */
export interface FormDefaultContext {
    /**
     * 节点 / 连线 ID
     */
    id?: string;
    /**
     * 节点 / 连线名称
     */
    name?: string;
    /**
     * 顺序流源节点 ID
     */
    sourceRef?: string;
    /**
     * 顺序流目标节点 ID
     */
    targetRef?: string;
}

/**
 * 解析单个字段的表单默认值
 * @param schema 属性 Schema
 * @param context 模型上下文
 */
export function resolveFieldDefault(schema: Property, context: FormDefaultContext = {}): unknown {
    if (schema.field === "id") return context.id ?? schema.default;
    if (schema.field === "name") return context.name ?? schema.default;
    if (schema.field === "sourceRef") return context.sourceRef ?? schema.default;
    if (schema.field === "targetRef") return context.targetRef ?? schema.default;
    return schema.default;
}

/**
 * 按 Schema 创建完整表单默认值
 * @param schemas 属性 Schema 列表
 * @param context 模型上下文
 */
export function createDefaultForm(schemas: Property[], context: FormDefaultContext = {}): FormModel {
    const form: FormModel = {};
    for (const schema of schemas) {
        form[schema.field] = resolveFieldDefault(schema, context);
    }
    return form;
}

/**
 * 补全已有表单中缺失的 Schema 字段
 * @param form 表单模型
 * @param schemas 属性 Schema 列表
 * @param context 模型上下文
 * @returns 是否补全了字段
 */
export function fillMissingFormFields(form: FormModel, schemas: Property[], context: FormDefaultContext = {}): boolean {
    let changed = false;
    for (const schema of schemas) {
        if (schema.field in form) continue;
        form[schema.field] = resolveFieldDefault(schema, context);
        changed = true;
    }
    return changed;
}
