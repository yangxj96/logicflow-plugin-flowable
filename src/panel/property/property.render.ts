import { computed, h, type VNode } from "vue";
import {
    ElButton,
    ElCard,
    ElForm,
    ElFormItem,
    ElInput,
    ElInputNumber,
    ElSelect,
    ElOption,
    ElSwitch,
    ElTag
} from "element-plus";
import { NODE_TYPE_NAMES } from "../../core/constants";
import { getProcessContext } from "../../features/context/process";
import { getSchemaByType, ProcessSchema } from "../../features/schema";
import { type PickerRequestPayload, type Property, type PropertyComponent } from "../../features/schema/types";
import { type PropertyPanelState } from "./types";
import { type BpmnProperties, type FormModel } from "../../core/domain-types";
import { createFormSync, type FormSyncController } from "./form-sync";
import { getPropertyTargetKey } from "./picker-request";
import { getActivityHostOptions } from "../../features/activity";

export function usePropertyRender(state: PropertyPanelState) {
    const syncForm = createFormSync({
        isDisposed: () => state.disposed.value,
        write: (targetId, model) => {
            try {
                state.lf.setProperties(targetId, {
                    form: { ...model },
                    name: model.name
                });
            } catch {
                // 忽略
            }
        }
    });
    // 面板标题
    const title = computed(() => {
        const { mode, currentNode, currentEdge } = state;

        if (mode.value === "process") {
            return "流程属性";
        }
        if (mode.value === "node") {
            const type = currentNode.value?.type;
            return (type && NODE_TYPE_NAMES[type]) || "节点属性";
        }
        if (mode.value === "edge") {
            const type = currentEdge.value?.type;
            return (type && NODE_TYPE_NAMES[type]) || "线属性";
        }
        return "";
    });

    // 当前生效的 schema 列表
    const currentSchemas = computed<Property[]>(() => {
        if (state.mode.value === "process") {
            return ProcessSchema;
        }
        if (state.mode.value === "node" && state.currentNode.value) {
            return state.currentNode.value.properties?.schemas ?? getSchemaByType(state.currentNode.value.type);
        }
        if (state.mode.value === "edge" && state.currentEdge.value) {
            return state.currentEdge.value.properties?.schemas ?? getSchemaByType(state.currentEdge.value.type);
        }
        return [];
    });

    // 当前表单数据对象
    const currentModel = computed<FormModel>(() => {
        if (state.mode.value === "process") {
            return state.process.value as unknown as FormModel;
        }
        if (state.mode.value === "node" && state.currentNode.value) {
            return (state.currentNode.value.properties as BpmnProperties | undefined)?.form ?? {};
        }
        if (state.mode.value === "edge" && state.currentEdge.value) {
            return (state.currentEdge.value.properties as BpmnProperties | undefined)?.form ?? {};
        }
        return {};
    });

    /**
     * 渲染函数
     */
    function render() {
        return h(
            ElCard,
            {
                class: "lf-property-card",
                shadow: "never",
                style: { width: "100%", height: "100%", border: "none" }
            },
            {
                header: () => h("span", { style: { fontWeight: 600 } }, title.value),
                default: () =>
                    h(
                        ElForm,
                        {
                            key: state.formKey.value,
                            ref: state.formRef,
                            model: currentModel.value,
                            labelPosition: "top",
                            size: "small"
                        },
                        () =>
                            currentSchemas.value.map(schema =>
                                renderFormItem(schema, currentModel.value, state, syncForm)
                            )
                    )
            }
        );
    }

    return { render, syncForm };
}

/**
 * 根据 schema 渲染单个表单项
 */
function renderFormItem(
    schema: Property,
    model: FormModel,
    state: PropertyPanelState,
    syncForm: FormSyncController
): VNode {
    const field = schema.field;

    return h(
        ElFormItem,
        {
            key: field,
            label: schema.label,
            prop: field,
            rules: schema.rules
                ? [
                      {
                          required: schema.rules.required,
                          message: schema.rules.message ?? `${schema.label}不能为空`,
                          trigger: ["blur", "change"]
                      }
                  ]
                : undefined
        },
        () => renderControl(schema, model, state, syncForm)
    );
}

/**
 * 根据 schema.component 渲染对应的表单控件
 */
function renderControl(
    schema: Property,
    model: FormModel,
    state: PropertyPanelState,
    syncForm: FormSyncController
): VNode {
    const field = schema.field;
    const component = schema.component as PropertyComponent;

    const currentTargetId = () => {
        if (state.mode.value === "node") return state.currentNode.value?.id;
        if (state.mode.value === "edge") return state.currentEdge.value?.id;
        return undefined;
    };

    /**
     * 表单值更新回调 — 更新内存 form、同步节点文本、防抖持久化到模型
     */
    function onUpdate(val: unknown) {
        model[field] = val;

        // 流程表单使用的是响应式快照，编辑时需要同步回 LogicFlow 上的真实上下文，
        // 导出 BPMN XML 和后续流程操作才能读取到最新值。
        if (state.mode.value === "process") {
            const normalizedValue = component === "boolean" ? toBoolean(val) : val;
            (getProcessContext(state.lf) as unknown as FormModel)[field] = normalizedValue;
            model[field] = normalizedValue;
            return;
        }

        const targetId = currentTargetId();
        if (!targetId) return;

        // name 字段：立即更新节点显示文本（所有节点类型通用）
        if (field === "name") {
            try {
                state.lf.updateText(targetId, String(val ?? ""));
            } catch {
                // 忽略
            }
        }

        syncForm.sync(model, targetId);
    }

    switch (component) {
        case "textarea":
            return h(ElInput, {
                modelValue: String(model[field] ?? ""),
                type: "textarea",
                rows: 3,
                placeholder: `请输入${schema.label}`,
                "onUpdate:modelValue": onUpdate
            });

        case "number":
            return h(ElInputNumber, {
                modelValue: model[field] != null ? Number(model[field]) : undefined,
                placeholder: `请输入${schema.label}`,
                controlsPosition: "right",
                style: { width: "100%" },
                "onUpdate:modelValue": onUpdate
            });

        case "boolean":
            return h(ElSwitch, {
                modelValue: toBoolean(model[field]),
                "onUpdate:modelValue": (val: string | number | boolean) => onUpdate(String(val))
            });

        case "select":
            return h(
                ElSelect,
                {
                    modelValue: String(model[field] ?? ""),
                    placeholder: `请选择${schema.label}`,
                    style: { width: "100%" },
                    "onUpdate:modelValue": onUpdate
                },
                () =>
                    (schema.options ?? []).map(opt =>
                        h(ElOption, { key: opt.value, label: opt.label, value: opt.value })
                    )
            );

        case "expression":
            return h(ElInput, {
                modelValue: String(model[field] ?? ""),
                placeholder: `请输入${schema.label}（支持表达式）`,
                "onUpdate:modelValue": onUpdate
            });

        case "picker": {
            const pickerType = schema.pickerType;
            const enabled = Boolean(pickerType && state.pickers.includes(pickerType));
            const labelField = `${field}Label`;

            // activity 默认使用插件内置的画布活动选择器；
            // 若使用方在 pickers 中显式声明 activity，则改由 property:picker 交给宿主接管。
            if (pickerType === "activity" && !enabled) {
                // 读取版本号以在图数据变化时重新计算候选列表
                state.graphVersion.value;
                const options = getActivityHostOptions(
                    state.lf.graphModel.nodes.map(node => node.getData()),
                    state.currentNode.value?.id
                );
                const currentValue = String(model[field] ?? "");
                return h(
                    ElSelect,
                    {
                        modelValue: currentValue || undefined,
                        placeholder: `请选择${schema.label}`,
                        clearable: true,
                        filterable: true,
                        style: { width: "100%" },
                        "onUpdate:modelValue": (val: string | undefined) => {
                            const value = val ?? "";
                            const option = options.find(item => item.value === value);
                            model[labelField] = option?.label ?? value;
                            onUpdate(value);
                        }
                    },
                    () =>
                        options.map(option =>
                            h(ElOption, { key: option.value, label: option.label, value: option.value })
                        )
                );
            }

            if (!enabled) {
                return h(ElInput, {
                    modelValue: String(model[field] ?? ""),
                    placeholder: `请输入${schema.label}`,
                    clearable: true,
                    "onUpdate:modelValue": onUpdate
                });
            }

            const multiple = schema.pickerMultiple ?? false;

            function onPick() {
                const nodeId = state.currentNode.value?.id;
                const request = state.pickerGuard.begin(
                    getPropertyTargetKey(state.mode.value, nodeId, state.currentEdge.value?.id)
                );

                const payload: PickerRequestPayload = {
                    pickerType: schema.pickerType!,
                    field,
                    currentValue: String(model[field] ?? ""),
                    multiple,
                    nodeId,
                    nodeType: state.currentNode.value?.type,
                    options:
                        schema.pickerType === "activity"
                            ? getActivityHostOptions(
                                  state.lf.graphModel.nodes.map(node => node.getData()),
                                  nodeId
                              )
                            : undefined,
                    requestId: request.requestId,
                    resolve: (value: string, label?: string) => {
                        if (!request.isActive()) return;
                        request.complete();
                        model[labelField] = label ?? value;
                        onUpdate(value);
                    },
                    cancel: () => request.cancel()
                };
                state.lf.emit("property:picker", payload);
            }

            const vals = String(model[field] ?? "")
                .split(",")
                .filter(Boolean);
            const labs = String(model[labelField] ?? "")
                .split(",")
                .filter(Boolean);

            function removeAt(index: number) {
                const v = [...vals];
                const l = [...labs];
                v.splice(index, 1);
                l.splice(index, 1);
                model[field] = v.join(",");
                model[labelField] = l.join(",");
                const targetId = currentTargetId();
                if (targetId) syncForm.sync(model, targetId);
            }

            function clearAll() {
                model[field] = "";
                model[labelField] = "";
                const targetId = currentTargetId();
                if (targetId) syncForm.sync(model, targetId);
            }

            const placeholder = h("span", { class: "lf-picker-placeholder" }, `请选择${schema.label}`);

            const display = multiple
                ? h(
                      "div",
                      { class: "lf-picker-display", onClick: onPick },
                      vals.length > 0
                          ? vals.map((v, i) =>
                                h(
                                    ElTag,
                                    {
                                        key: `${v}-${i}`,
                                        size: "small",
                                        closable: true,
                                        onClose: (e: MouseEvent) => {
                                            e.stopPropagation();
                                            removeAt(i);
                                        }
                                    },
                                    () => labs[i] || v
                                )
                            )
                          : [placeholder]
                  )
                : h(
                      "div",
                      { class: "lf-picker-display lf-picker-single", onClick: onPick },
                      vals.length > 0
                          ? [
                                h("span", { class: "lf-picker-single-text" }, labs[0] || vals[0]),
                                h(
                                    "span",
                                    {
                                        class: "lf-picker-clear",
                                        onClick: (e: MouseEvent) => {
                                            e.stopPropagation();
                                            clearAll();
                                        }
                                    },
                                    "×"
                                )
                            ]
                          : [placeholder]
                  );

            return h("div", { style: { display: "flex", gap: "8px", width: "100%", alignItems: "flex-start" } }, [
                display,
                h(ElButton, { type: "primary", onClick: onPick }, () => "选择")
            ]);
        }

        case "string":
        default:
            return h(ElInput, {
                modelValue: String(model[field] ?? ""),
                placeholder: `请输入${schema.label}`,
                clearable: !schema.readonly,
                disabled: Boolean(schema.readonly),
                "onUpdate:modelValue": onUpdate
            });
    }
}

/**
 * 将值转为布尔
 */
function toBoolean(val: unknown): boolean {
    if (typeof val === "boolean") return val;
    if (val === "true" || val === "1") return true;
    return false;
}
