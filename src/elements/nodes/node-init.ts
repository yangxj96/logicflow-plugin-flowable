import type LogicFlow from "@logicflow/core";
import { NODE_TYPE_NAMES } from "../../core/constants";
import { type BpmnProperties, type FormModel, getTextValue } from "../../core/domain-types";
import { getSchemaByType } from "../../features/schema";
import { BpmnIdGenerator } from "../../helper/id-generator";

interface BpmnNodeModelLike {
    type: string;
    properties?: unknown;
    setProperties: (properties: Record<string, unknown>) => void;
}

/**
 * 统一初始化节点业务 form / schemas / rules。
 *
 * 保留调用方已传入的 id、文本与已有 form；仅在缺失时补全默认值。
 */
export function initBpmnNodeData(model: BpmnNodeModelLike, data: LogicFlow.NodeConfig): void {
    if (!data.id) {
        data.id = BpmnIdGenerator.generate("node");
    }

    const schemas = getSchemaByType(model.type);
    if (schemas.length === 0) return;

    const properties =
        (data.properties as BpmnProperties | undefined) ?? (model.properties as BpmnProperties | undefined) ?? {};
    const existingForm = properties.form;
    const rawText = getTextValue(data.text);
    const hasText = rawText !== undefined && rawText !== null && String(rawText) !== "";
    const displayText = hasText ? String(rawText) : (NODE_TYPE_NAMES[model.type] ?? model.type);

    let form: FormModel;
    if (existingForm) {
        form = existingForm;
        for (const schema of schemas) {
            if (schema.field in form) continue;
            if (schema.field === "id") {
                form[schema.field] = data.id;
            } else if (schema.field === "name") {
                form[schema.field] = hasText ? String(rawText) : schema.default;
            } else {
                form[schema.field] = schema.default;
            }
        }
    } else {
        if (!hasText) {
            data.text = displayText;
        }
        form = {};
        for (const schema of schemas) {
            if (schema.field === "id") {
                form[schema.field] = data.id;
            } else if (schema.field === "name") {
                form[schema.field] = displayText;
            } else {
                form[schema.field] = schema.default;
            }
        }
    }

    const rules = properties.rules ?? {};
    model.setProperties({ form, schemas, rules });
    data.properties = { ...(data.properties ?? {}), form, schemas, rules };
}
