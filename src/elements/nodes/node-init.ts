import type LogicFlow from "@logicflow/core";
import { NODE_TYPE_NAMES } from "../../core/constants";
import { type BpmnProperties, type FormModel, getTextValue } from "../../core/domain-types";
import { getSchemaByType } from "../../features/schema";
import { createDefaultForm, fillMissingFormFields } from "../../features/schema/form";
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
        fillMissingFormFields(form, schemas, {
            id: data.id,
            name: hasText ? String(rawText) : undefined
        });
    } else {
        if (!hasText) {
            data.text = displayText;
        }
        form = createDefaultForm(schemas, { id: data.id, name: displayText });
    }

    const rules = properties.rules ?? {};
    model.setProperties({ form, schemas, rules });
    data.properties = { ...(data.properties ?? {}), form, schemas, rules };
}
