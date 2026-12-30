import { type PropertyEventOptions } from "./types";
import { getSchemaByType } from "../../features/schema";
import { type Property } from "../../features/schema/types";
import { getProcessContext } from "../../features/context/process";
import { type BpmnProperties, type FlowElementData, type FormModel, getTextValue } from "../../core/domain-types";
import type LogicFlow from "@logicflow/core";

/**
 * 注册属性面板相关事件
 */
export function registerPropertyEvents(options: PropertyEventOptions): () => void {
    const { lf, app, state, syncForm } = options;

    // ===== 节点点击 =====
    const handleNodeClick = ({ data }: { data: LogicFlow.NodeData }) => {
        syncForm.flush();
        state.pickerGuard.invalidateAll();
        run(() => {
            state.mode.value = "node";
            state.currentNode.value = data;
            state.currentEdge.value = undefined;
            ensureAndSyncForm(lf, data);
        });
    };

    // ===== 边点击 =====
    const handleEdgeClick = ({ data }: { data: LogicFlow.EdgeData }) => {
        syncForm.flush();
        state.pickerGuard.invalidateAll();
        run(() => {
            state.mode.value = "edge";
            state.currentNode.value = undefined;
            state.currentEdge.value = data;
            ensureAndSyncForm(lf, data);
        });
    };

    // ===== 画布点击 =====
    const handleBlankClick = () => {
        syncForm.flush();
        state.pickerGuard.invalidateAll();
        run(() => {
            state.mode.value = "process";
            state.currentNode.value = undefined;
            state.currentEdge.value = undefined;
        });
    };

    // 流程 XML 导入后刷新流程属性面板。
    // 导入逻辑更新的是 LogicFlow 上的原始上下文对象，不能依赖 Vue 自动追踪该变更。
    const handleProcessChange = () => {
        run(() => {
            state.process.value = { ...getProcessContext(lf) };
        });
    };

    // 图数据被整体替换（导入 XML、外部 lf.render 等）后，旧选中元素已不存在，
    // 需要重置面板并丢弃旧表单的待写入内容，避免写入新图或同 ID 节点。
    const handleGraphReplace = () => {
        syncForm.cancel();
        state.pickerGuard.invalidateAll();
        run(() => {
            reset();
            state.graphVersion.value += 1;
            state.process.value = { ...getProcessContext(lf) };
        });
    };

    // 节点/边属性或文本变化时递增版本，驱动活动宿主候选项等派生数据刷新
    const handleGraphMutation = () => {
        state.graphVersion.value += 1;
    };

    // ===== 新增节点（DND / add）=====
    const handleNodeAdd = ({ data }: { data: LogicFlow.NodeData }) => {
        syncForm.flush();
        lf.selectElementById(data.id);

        state.pickerGuard.invalidateAll();
        run(() => {
            state.mode.value = "node";
            state.currentNode.value = data;
            state.currentEdge.value = undefined;
            state.graphVersion.value += 1;
            ensureAndSyncForm(lf, data);
        });
    };

    // ===== 新增边 =====
    const handleEdgeAdd = ({ data }: { data: LogicFlow.EdgeData }) => {
        syncForm.flush();
        lf.selectElementById(data.id);

        state.pickerGuard.invalidateAll();
        run(() => {
            state.mode.value = "edge";
            state.currentNode.value = undefined;
            state.currentEdge.value = data;
            state.graphVersion.value += 1;
            ensureAndSyncForm(lf, data);
        });
    };

    // ===== 删除时重置 =====
    const handleDelete = ({ data }: { data: FlowElementData }) => {
        syncForm.flush();
        state.pickerGuard.invalidateAll();
        run(() => {
            state.graphVersion.value += 1;
            if (state.currentNode.value?.id === data.id) {
                reset();
            }
            if (state.currentEdge.value?.id === data.id) {
                reset();
            }
        });
    };

    // LogicFlow 的 undo/redo 直接调用 graphDataToModel 替换整张图，不触发 graph:rendered；
    // 在方法外层包装以同步重置属性面板并丢弃旧图的待写入表单。
    type Undo = typeof lf.undo;
    type Redo = typeof lf.redo;
    const originalUndo = lf.undo;
    const originalRedo = lf.redo;
    const resetAfterHistoryReplace = () => {
        state.pickerGuard.invalidateAll();
        run(() => {
            reset();
            state.graphVersion.value += 1;
        });
    };
    const handleUndo = (...args: Parameters<Undo>): ReturnType<Undo> => {
        syncForm.cancel();
        const result = originalUndo.apply(lf, args);
        resetAfterHistoryReplace();
        return result;
    };
    const handleRedo = (...args: Parameters<Redo>): ReturnType<Redo> => {
        syncForm.cancel();
        const result = originalRedo.apply(lf, args);
        resetAfterHistoryReplace();
        return result;
    };
    lf.undo = handleUndo;
    lf.redo = handleRedo;

    function reset() {
        state.mode.value = "process";
        state.currentNode.value = undefined;
        state.currentEdge.value = undefined;
    }

    function run(fn: () => void) {
        if (app?.runWithContext) {
            app.runWithContext(fn);
        } else {
            fn();
        }
    }

    lf.on("node:click", handleNodeClick);
    lf.on("edge:click", handleEdgeClick);
    lf.on("blank:click", handleBlankClick);
    lf.on("process:change", handleProcessChange);
    lf.on("graph:rendered", handleGraphReplace);
    lf.on("node:add", handleNodeAdd);
    lf.on("node:dnd-add", handleNodeAdd);
    lf.on("edge:add", handleEdgeAdd);
    lf.on("node:delete", handleDelete);
    lf.on("edge:delete", handleDelete);
    lf.on("node:properties-change", handleGraphMutation);
    lf.on("text:update", handleGraphMutation);

    return () => {
        state.pickerGuard.invalidateAll();
        if (lf.undo === handleUndo) lf.undo = originalUndo;
        if (lf.redo === handleRedo) lf.redo = originalRedo;
        lf.off("node:click", handleNodeClick);
        lf.off("edge:click", handleEdgeClick);
        lf.off("blank:click", handleBlankClick);
        lf.off("process:change", handleProcessChange);
        lf.off("graph:rendered", handleGraphReplace);
        lf.off("node:add", handleNodeAdd);
        lf.off("node:dnd-add", handleNodeAdd);
        lf.off("edge:add", handleEdgeAdd);
        lf.off("node:delete", handleDelete);
        lf.off("edge:delete", handleDelete);
        lf.off("node:properties-change", handleGraphMutation);
        lf.off("text:update", handleGraphMutation);
    };
}

/**
 * 确保节点/边的 properties.form 存在并同步
 *
 * model.getData() 返回的 properties 可能是浅拷贝——直接修改不会持久化到 model。
 * 因此通过 lf.setProperties() 将 form 写入模型，保证后续点击/导出都能读到。
 */
function ensureAndSyncForm(lf: LogicFlow, data: FlowElementData) {
    if (!data || !data.type || !data.id) return;

    const schemas = getSchemaByType(data.type);
    if (!schemas || schemas.length === 0) return;

    // 确保 properties 存在
    data.properties ??= {};
    const properties = data.properties as BpmnProperties;

    let form = properties.form;
    const sourceNodeId = getEdgeEndpoint(data, "sourceNodeId");
    const targetNodeId = getEdgeEndpoint(data, "targetNodeId");

    if (!form) {
        // 首次初始化：从 schema 构建默认值
        form = buildFormDefaults(schemas, data);
    } else {
        // 已存在：确保所有 schema 字段都在 form 中（补全新增字段）
        for (const schema of schemas) {
            if (!(schema.field in form)) {
                form[schema.field] = getFieldDefault(schema, data, sourceNodeId, targetNodeId);
            }
        }
        // 由模型决定的只读字段始终以当前模型为准
        form.id = data.id;
        const rawText = getTextValue(data.text);
        if (rawText !== undefined && rawText !== null) {
            form.name = String(rawText);
        }
        if (schemas.some(schema => schema.field === "sourceRef") && sourceNodeId !== undefined) {
            form.sourceRef = sourceNodeId;
        }
        if (schemas.some(schema => schema.field === "targetRef") && targetNodeId !== undefined) {
            form.targetRef = targetNodeId;
        }
    }

    // 持久化到模型（解决 getData() 浅拷贝导致的数据丢失）
    try {
        lf.setProperties(data.id, { form, schemas });
    } catch {
        // 忽略
    }

    // 挂载到当前事件 data 上供属性面板渲染
    properties.form = form;
    properties.schemas = schemas;
}

/**
 * 根据 schema 和当前数据构建 form 默认值
 */
function buildFormDefaults(schemas: Property[], data: FlowElementData): FormModel {
    const form: FormModel = {};
    const sourceNodeId = getEdgeEndpoint(data, "sourceNodeId");
    const targetNodeId = getEdgeEndpoint(data, "targetNodeId");
    for (const schema of schemas) {
        form[schema.field] = getFieldDefault(schema, data, sourceNodeId, targetNodeId);
    }
    return form;
}

function getFieldDefault(
    schema: Property,
    data: FlowElementData,
    sourceNodeId: string | undefined,
    targetNodeId: string | undefined
): unknown {
    if (schema.field === "id") return data.id ?? schema.default;
    if (schema.field === "name") {
        const rawText = getTextValue(data.text);
        return rawText !== undefined && rawText !== null ? String(rawText) : schema.default;
    }
    if (schema.field === "sourceRef" && sourceNodeId !== undefined) return sourceNodeId;
    if (schema.field === "targetRef" && targetNodeId !== undefined) return targetNodeId;
    return schema.default;
}

function getEdgeEndpoint(data: FlowElementData, key: "sourceNodeId" | "targetNodeId"): string | undefined {
    const value = (data as unknown as Record<string, unknown>)[key];
    return typeof value === "string" ? value : undefined;
}
