import type LogicFlow from "@logicflow/core";
import { BpmnIdGenerator } from "../../helper/id-generator";
import { getProcessContext } from "../context/process";
import { ProcessSchema } from "../schema/process";
import { getSchemaByType } from "../schema";
import { createDefaultForm } from "../schema/form";
import { type Property } from "../schema/types";
import { BPMN_ELEMENT_TAGS } from "./types";
import { type BpmnProperties, type FormModel, getTextValue } from "../../core/domain-types";
import { NODE_TYPES } from "../../core/constants";
import { isActivityNodeType } from "../activity";

/** BPMN 2.0 / Flowable 命名空间 */
const BPMN_NS = "http://www.omg.org/spec/BPMN/20100524/MODEL";
const FLOWABLE_NS = "http://flowable.org/bpmn";
const BPMNDI_NS = "http://www.omg.org/spec/BPMN/20100524/DI";
const DI_NS = "http://www.omg.org/spec/DD/20100524/DI";
const DC_NS = "http://www.omg.org/spec/DD/20100524/DC";
const XSI_NS = "http://www.w3.org/2001/XMLSchema-instance";

/** 事件定义开关字段（含结束事件的终止定义） */
const EVENT_DEFINITION_FIELDS = new Set([
    "timerEventDefinition",
    "messageEventDefinition",
    "signalEventDefinition",
    "errorEventDefinition",
    "terminateAll"
]);

/** 由 extraAttrs 单独处理的连线端点字段 */
const EXTRA_ATTR_FIELDS = new Set(["sourceRef", "targetRef"]);

/** 以空元素输出的 BPMN 事件定义 */
const EVENT_DEFINITIONS = new Set([
    "timerEventDefinition",
    "messageEventDefinition",
    "signalEventDefinition",
    "errorEventDefinition"
]);

/** 需要改写标签名的事件定义字段 */
const TERMINATE_FIELDS = new Set(["terminateAll"]);

/** 需要附加 xsi:type 的子元素字段 */
const CONDITION_EXPRESSION_FIELDS = new Set(["conditionExpression"]);

function isDocumentationField(field: string): boolean {
    return field === "document" || field === "documentation";
}

interface ExportPoint {
    x: number;
    y: number;
}

/**
 * 构建缩进
 */
function indent(level: number): string {
    return "    ".repeat(Math.max(0, level));
}

/**
 * 将字段名转换为 BPMN XML 属性名
 */
function fieldToAttrName(field: string): string {
    if (field === "document") return "documentation";
    return field;
}

/**
 * 判断字段是否为 flowable 扩展属性
 */
function isFlowableField(field: string): boolean {
    return field.startsWith("flowable:");
}

/**
 * 构建 BPMN 元素的属性字符串（仅 inline 类型）
 */
function buildAttributes(form: FormModel, schemas: Property[]): string {
    const parts: string[] = [];

    // sourceRef / targetRef 由 extraAttrs 单独处理，避免重复
    for (const schema of schemas) {
        if (schema.type !== "inline") continue;
        if (EXTRA_ATTR_FIELDS.has(schema.field)) continue;

        const value = form[schema.field];
        const isRequired = schema.field === "id" || schema.field === "name";

        // id / name 始终输出（BPMN 必要属性），其他空值跳过
        if (value == null || value === "") continue;

        if (!isRequired) {
            const isBoolean = schema.component === "boolean";
            if (isBoolean) {
                // 默认值为 true 的布尔属性必须显式输出 false，
                // 否则省略后会被 BPMN 默认语义解释为 true；其他布尔 false 跳过。
                const isFalseValue = value === false || value === "false";
                const mustEmitFalse = schema.default === "true";
                if (isFalseValue && !mustEmitFalse) continue;
            } else if (value === false) {
                continue;
            }
        }

        const attrName = fieldToAttrName(schema.field);

        if (isFlowableField(schema.field)) {
            const bareName = attrName.replace("flowable:", "");
            parts.push(`flowable:${bareName}="${escapeXml(String(value))}"`);
        } else {
            parts.push(`${attrName}="${escapeXml(String(value))}"`);
        }
    }

    return parts.join(" ");
}

/**
 * 构建 children 类型的子元素 XML
 */
function buildChildren(form: FormModel, schemas: Property[], level: number): string {
    const lines: string[] = [];

    const rawChildren = form.__rawChildren as Record<string, string> | undefined;

    // BPMN BaseElement 要求 documentation 位于扩展内容之前
    const childSchemas = schemas
        .filter(schema => schema.type === "children")
        .sort((a, b) => Number(isDocumentationField(b.field)) - Number(isDocumentationField(a.field)));

    for (const schema of childSchemas) {
        const value = form[schema.field];
        if (value == null || value === "" || value === false) continue;
        // 布尔型子元素的表单值与 schema 默认值均为字符串 "true"/"false"，
        // false 表示不启用对应子元素，不能输出。
        if (schema.component === "boolean" && value === "false") continue;

        // 导入时保留了原始子元素 XML 的事件定义，优先原样输出
        const rawXml = rawChildren?.[schema.field];
        if (rawXml) {
            lines.push(`${indent(level)}${rawXml}`);
            continue;
        }

        // 事件定义：输出为空元素
        if (EVENT_DEFINITIONS.has(schema.field)) {
            lines.push(`${indent(level)}<${schema.field} />`);
            continue;
        }

        // terminateAll：输出为 terminateEventDefinition
        if (TERMINATE_FIELDS.has(schema.field)) {
            lines.push(`${indent(level)}<terminateEventDefinition />`);
            continue;
        }

        // conditionExpression：添加 xsi:type 属性
        if (CONDITION_EXPRESSION_FIELDS.has(schema.field)) {
            if (schema.cdata) {
                lines.push(
                    `${indent(level)}<conditionExpression xsi:type="tFormalExpression">${wrapCdata(value)}</conditionExpression>`
                );
            } else {
                lines.push(
                    `${indent(level)}<conditionExpression xsi:type="tFormalExpression">${escapeXml(String(value))}</conditionExpression>`
                );
            }
            continue;
        }

        const tagName = fieldToAttrName(schema.field);

        if (schema.cdata) {
            // CDATA 包裹：拆分内容中的 ]]>，避免提前闭合 CDATA
            lines.push(`${indent(level)}<${tagName}>${wrapCdata(value)}</${tagName}>`);
        } else {
            lines.push(`${indent(level)}<${tagName}>${escapeXml(String(value))}</${tagName}>`);
        }
    }

    return lines.join("\n");
}

/**
 * 序列化 CDATA 内容（拆分非法的 `]]>`）
 */
function wrapCdata(value: unknown): string {
    return `<![CDATA[${String(value ?? "").replace(/]]>/g, "]]]]><![CDATA[>")}]]>`;
}

/**
 * 获取 BPMN 元素标签名（去掉 bpmn: 前缀）
 */
function getTagName(type: string): string {
    return BPMN_ELEMENT_TAGS[type] ?? type.replace("bpmn:", "");
}

/**
 * 确保流程 ID 符合 XML NCName 规则。
 *
 * 旧上下文或热更新残留的流程 ID 可能仍是以数字开头的纯 UUID，
 * 这类值会被 Flowable 的 BPMN XSD 校验拒绝。
 */
function normalizeBpmnId(id: unknown, prefix: "process" | "node" | "edge", ensurePrefix = false): string {
    const value = String(id ?? "").trim();
    const hasPrefix = value.startsWith(`${prefix}-`) || value.startsWith(`${prefix}_`);
    if (/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(value) && (!ensurePrefix || hasPrefix)) return value;

    const suffix = value.replace(/[^A-Za-z0-9_.-]/g, "-");
    return suffix ? `${prefix}-${suffix}` : BpmnIdGenerator.generate(prefix);
}

/**
 * 生成不重复的 BPMN ID。
 */
function normalizeUniqueBpmnId(
    id: unknown,
    prefix: "process" | "node" | "edge",
    usedIds: Set<string>,
    ensurePrefix = false
): string {
    const base = normalizeBpmnId(id, prefix, ensurePrefix);
    let candidate = base;
    let suffix = 1;

    while (usedIds.has(candidate)) {
        candidate = `${base}-${suffix}`;
        suffix += 1;
    }

    usedIds.add(candidate);
    return candidate;
}

/**
 * 将节点引用转换为导出后的节点 ID。
 */
function normalizeNodeReference(id: unknown, nodeIdMap: Map<string, string>): string {
    const value = String(id ?? "");
    return nodeIdMap.get(value) ?? normalizeBpmnId(value, "node", true);
}

/**
 * 获取节点/连线的完整 form 数据
 *
 * 策略：先按 schema 构建默认值，再用实际存储的 form 值覆盖。
 * 这样无论 properties.form 是否存在、是否完整，都能导出正确的用户修改值。
 */
function getFormData(data: LogicFlow.NodeData | LogicFlow.EdgeData, schemas: Property[]): FormModel {
    // 1. 从 schema 构建完整默认值（确保所有属性字段都存在）
    const rawText = getTextValue(data.text);
    const form = createDefaultForm(schemas, {
        id: data.id ?? undefined,
        name: rawText !== undefined && rawText !== null ? String(rawText) : undefined
    });

    // 2. 用实际存储的 form 值覆盖（用户修改过的值优先）
    const storedForm = (data.properties as BpmnProperties | undefined)?.form;
    if (storedForm) {
        for (const key of Object.keys(storedForm)) {
            if (storedForm[key] != null && storedForm[key] !== "") {
                form[key] = storedForm[key];
            }
        }
    }

    // 3. id / name 最终以 data 为准
    if (data.id) form.id = data.id;
    if (rawText) form.name = rawText;

    return form;
}

/**
 * 从 LogicFlow 实例导出 BPMN 2.0 XML
 */
export function toBpmnXml(lf: LogicFlow): string {
    // 先同步属性面板的防抖编辑，保证“编辑后立即导出”读取到最新值
    const flowable = (lf as LogicFlow & { extension?: { flowable?: { flush?: () => void } } }).extension?.flowable;
    flowable?.flush?.();

    // 直接从 graphModel 的 model 实例获取最新数据（包含用户通过属性面板修改的 properties.form）
    const graphModel = lf.graphModel;
    const nodes = graphModel.nodes.map(model => model.getData());
    const rawEdgePoints = new Map<string, ExportPoint[]>();
    const edges = graphModel.edges.map(model => {
        const data = model.getData();
        const points = (model as unknown as { pointsList?: unknown }).pointsList;
        if (Array.isArray(points) && points.length >= 2 && data?.id) {
            const normalizedPoints = points
                .filter(
                    (point): point is ExportPoint =>
                        Boolean(point) && typeof point.x === "number" && typeof point.y === "number"
                )
                .map(point => ({ x: point.x, y: point.y }));
            if (normalizedPoints.length >= 2) {
                rawEdgePoints.set(String(data.id), normalizedPoints);
            }
        }
        return data;
    });

    // 获取流程上下文
    const process = getProcessContext(lf);
    const usedIds = new Set<string>();
    const processId = normalizeUniqueBpmnId(process.id, "process", usedIds);
    process.id = processId;

    const nodeIdMap = new Map<string, string>();
    const normalizedNodes = nodes.map(node => {
        const originalId = String(node.id ?? "");
        const id = normalizeUniqueBpmnId(originalId, "node", usedIds, true);
        if (originalId) nodeIdMap.set(originalId, id);
        return { ...node, id };
    });
    const edgeIdMap = new Map<string, string>();
    const edgeWaypointMap = new Map<string, ExportPoint[]>();
    const normalizedEdges = edges.map(edge => {
        const originalId = String(edge.id ?? "");
        const id = normalizeUniqueBpmnId(edge.id, "edge", usedIds, true);
        if (originalId) edgeIdMap.set(originalId, id);
        const points = rawEdgePoints.get(originalId);
        if (points) edgeWaypointMap.set(id, points);
        return {
            ...edge,
            id,
            sourceNodeId: normalizeNodeReference(edge.sourceNodeId, nodeIdMap),
            targetNodeId: normalizeNodeReference(edge.targetNodeId, nodeIdMap)
        };
    });

    // 子流程容器结构：建立“子节点 → 所属容器”映射，并校验成员关系
    const normalizedNodeById = new Map(normalizedNodes.map(node => [String(node.id), node]));
    const parentByChild = new Map<string, string>();
    const childrenByParent = new Map<string, string[]>();

    for (const node of normalizedNodes) {
        const rawChildren =
            (node as unknown as { children?: unknown }).children ??
            (node.properties as BpmnProperties | undefined)?.children;
        if (!Array.isArray(rawChildren) || rawChildren.length === 0) continue;

        const nodeId = String(node.id);
        if (node.type !== NODE_TYPES.SUB_PROCESS) {
            throw new Error(`只有嵌入式子流程可以包含子节点（"${getNodeLabel(node)}"）`);
        }

        const childIds: string[] = [];
        for (const rawChild of rawChildren) {
            const originalChildId = String(rawChild ?? "");
            if (!originalChildId) continue;
            // 子节点成员保存的是画布原始 ID，需要跟随节点 ID 规范化一起映射
            const childId = nodeIdMap.get(originalChildId) ?? originalChildId;
            if (childId === nodeId) {
                throw new Error(`子流程「${getNodeLabel(node)}」不能包含自身`);
            }
            const childNode = normalizedNodeById.get(childId);
            if (!childNode) {
                throw new Error(`子流程「${getNodeLabel(node)}」引用了不存在的子节点：${childId}`);
            }
            const existingParent = parentByChild.get(childId);
            if (existingParent && existingParent !== nodeId) {
                throw new Error(`节点「${getNodeLabel(childNode)}」不能同时属于多个子流程`);
            }
            if (!childIds.includes(childId)) {
                parentByChild.set(childId, nodeId);
                childIds.push(childId);
            }
        }
        childrenByParent.set(nodeId, childIds);
    }

    // 子流程不允许循环嵌套
    for (const nodeId of normalizedNodeById.keys()) {
        const visited = new Set<string>();
        let current: string | undefined = nodeId;
        while (current) {
            if (visited.has(current)) {
                const cyclicNode = normalizedNodeById.get(current);
                throw new Error(`子流程嵌套存在循环引用（"${cyclicNode ? getNodeLabel(cyclicNode) : current}"）`);
            }
            visited.add(current);
            current = parentByChild.get(current);
        }
    }

    const normalizedNodeIds = new Set(normalizedNodes.map(node => node.id));
    const ROOT_CONTAINER = "__flowable_process_root__";
    const nodesByContainer = new Map<string, typeof normalizedNodes>();
    for (const node of normalizedNodes) {
        const containerId = parentByChild.get(String(node.id)) ?? ROOT_CONTAINER;
        const list = nodesByContainer.get(containerId) ?? [];
        list.push(node);
        nodesByContainer.set(containerId, list);
    }
    const edgesByContainer = new Map<string, typeof normalizedEdges>();

    for (const edge of normalizedEdges) {
        const sourceExists = normalizedNodeIds.has(edge.sourceNodeId);
        const targetExists = normalizedNodeIds.has(edge.targetNodeId);
        // 悬空边在写出阶段按原有校验顺序报错，这里先归入根容器
        if (!sourceExists || !targetExists) {
            const list = edgesByContainer.get(ROOT_CONTAINER) ?? [];
            list.push(edge);
            edgesByContainer.set(ROOT_CONTAINER, list);
            continue;
        }
        const sourceContainer = parentByChild.get(String(edge.sourceNodeId)) ?? ROOT_CONTAINER;
        const targetContainer = parentByChild.get(String(edge.targetNodeId)) ?? ROOT_CONTAINER;
        if (sourceContainer !== targetContainer) {
            const edgeSchemas = (edge.properties?.schemas ?? getSchemaByType(edge.type)) as Property[];
            const edgeForm = getFormData(edge, edgeSchemas);
            throw new Error(
                `顺序流「${String(edgeForm.name || edge.id)}」不能跨越子流程边界，请将连线两端放在同一流程或同一子流程内`
            );
        }
        const list = edgesByContainer.get(sourceContainer) ?? [];
        list.push(edge);
        edgesByContainer.set(sourceContainer, list);
    }

    const processForm: FormModel = {
        id: processId,
        name: process.name,
        category: process.category ?? "",
        documentation: process.documentation ?? "",
        isExecutable: String(process.isExecutable ?? true)
    };

    const lines: string[] = [];

    // XML 声明 + definitions 根元素
    lines.push('<?xml version="1.0" encoding="UTF-8"?>');
    lines.push(
        `<definitions` +
            ` xmlns="${BPMN_NS}"` +
            ` xmlns:flowable="${FLOWABLE_NS}"` +
            ` xmlns:bpmndi="${BPMNDI_NS}"` +
            ` xmlns:di="${DI_NS}"` +
            ` xmlns:dc="${DC_NS}"` +
            ` xmlns:xsi="${XSI_NS}"` +
            ` targetNamespace="${escapeXml(process.category || "http://flowable.org/process")}"` +
            `>`
    );

    // process 开始标签（含属性 + 文档子元素）
    const processAttrs = buildAttributes(processForm, ProcessSchema);
    // buildAttributes 已按 schema 输出 isExecutable，此处仅兜底异常缺省值
    const isExecutable = String(process.isExecutable ?? true) !== "false";
    const processAttrStr = processAttrs.includes('isExecutable="')
        ? processAttrs
        : `${processAttrs} isExecutable="${isExecutable}"`;
    const processDocs = buildChildren(processForm, ProcessSchema, 2);

    lines.push("");
    lines.push(`${indent(1)}<process ${processAttrStr.trim()}>`);
    if (processDocs) lines.push(processDocs);

    const buildContainerElements = (containerId: string, level: number): string => {
        const content: string[] = [];
        const containerNodes = nodesByContainer.get(containerId) ?? [];

        for (const node of containerNodes) {
            const tagName = getTagName(node.type);
            if (!tagName || tagName === "sequenceFlow") continue;

            const schemas = (node.properties?.schemas ?? getSchemaByType(node.type)) as Property[];
            const form = getFormData(node, schemas);

            // 边界事件必须指向当前流程中的宿主活动，同时同步导出后的节点 id
            if (node.type === NODE_TYPES.BOUNDARY_EVENT) {
                const nodeName = String(form.name || node.id);
                const rawHostId = String(form.attachedToRef ?? "").trim();
                if (!rawHostId) {
                    throw new Error(`边界事件「${nodeName}」缺少宿主活动，请先选择「附加到」`);
                }
                const hostId = normalizeNodeReference(rawHostId, nodeIdMap);
                const host = normalizedNodeById.get(hostId);
                if (!host) {
                    throw new Error(`边界事件「${nodeName}」的宿主活动不存在：${rawHostId}`);
                }
                if (!isActivityNodeType(host.type)) {
                    throw new Error(`边界事件「${nodeName}」只能附加到任务、子流程等活动节点`);
                }
                const boundaryContainer = parentByChild.get(String(node.id)) ?? ROOT_CONTAINER;
                const hostContainer = parentByChild.get(hostId) ?? ROOT_CONTAINER;
                if (boundaryContainer !== hostContainer) {
                    throw new Error(`边界事件「${nodeName}」必须与宿主活动位于同一流程或同一子流程内`);
                }
                form.attachedToRef = hostId;
            }

            // 一个事件只能启用一个事件定义
            const enabledEventDefinitions = schemas.filter(schema => {
                if (!EVENT_DEFINITION_FIELDS.has(schema.field) || schema.component !== "boolean") return false;
                const value = form[schema.field];
                return value === true || value === "true";
            });
            if (enabledEventDefinitions.length > 1) {
                throw new Error(`事件「${String(form.name || node.id)}」只能启用一个事件定义`);
            }

            // 网关默认流引用随导出边 ID 规范化并校验必须是当前网关的出线
            if (schemas.some(schema => schema.field === "default" && schema.type === "inline")) {
                const rawDefault = String(form.default ?? "").trim();
                if (rawDefault) {
                    const gatewayName = String(form.name || node.id);
                    const defaultEdgeId =
                        edgeIdMap.get(rawDefault) ??
                        (normalizedEdges.some(edge => edge.id === rawDefault) ? rawDefault : "");
                    const defaultEdge = normalizedEdges.find(edge => edge.id === defaultEdgeId);
                    if (!defaultEdge) {
                        throw new Error(`网关「${gatewayName}」的默认流不存在：${rawDefault}`);
                    }
                    if (defaultEdge.sourceNodeId !== node.id) {
                        throw new Error(`网关「${gatewayName}」的默认流必须是该网关的出线`);
                    }
                    form.default = defaultEdgeId;
                }
            }

            const hasNestedChildren = (childrenByParent.get(String(node.id))?.length ?? 0) > 0;
            const nestedContent = hasNestedChildren ? buildContainerElements(String(node.id), level + 1) : "";
            content.push(buildElement(tagName, form, schemas, level, undefined, nestedContent));
        }

        for (const edge of edgesByContainer.get(containerId) ?? []) {
            const tagName = getTagName(edge.type);
            if (!tagName) continue;

            const schemas = (edge.properties?.schemas ?? getSchemaByType(edge.type)) as Property[];
            const form = getFormData(edge, schemas);
            if (!normalizedNodeIds.has(edge.sourceNodeId) || !normalizedNodeIds.has(edge.targetNodeId)) {
                throw new Error(`顺序流「${String(form.name || edge.id)}」引用了不存在的节点`);
            }
            const extraAttrs = [
                `sourceRef="${escapeXml(edge.sourceNodeId)}"`,
                `targetRef="${escapeXml(edge.targetNodeId)}"`
            ].join(" ");

            content.push(buildElement(tagName, form, schemas, level, extraAttrs));
        }

        return content.join("\n");
    };

    const processContent = buildContainerElements(ROOT_CONTAINER, 2);
    if (processContent) lines.push(processContent);

    // 关闭 process
    lines.push(`${indent(1)}</process>`);

    // BPMN DI（位置信息）
    lines.push("");
    lines.push(buildBpmnDi(processId, normalizedNodes, normalizedEdges, edgeWaypointMap));

    // 关闭 definitions
    lines.push(`</definitions>`);
    lines.push("");

    return lines.join("\n");
}

/**
 * 读取节点实际渲染尺寸。
 *
 * LogicFlow 的 model.getData() 把实际尺寸写在 properties.width / properties.height，
 * 不保证存在顶层 width / height；旧数据或外部数据可能只带顶层尺寸。
 */
function getNodeSize(node: LogicFlow.NodeData): { width: number; height: number } {
    const properties = node.properties as { width?: unknown; height?: unknown } | undefined;

    let width = 120;
    if (typeof properties?.width === "number") {
        width = properties.width;
    } else if (typeof node.width === "number") {
        width = node.width;
    }

    let height = 70;
    if (typeof properties?.height === "number") {
        height = properties.height;
    } else if (typeof node.height === "number") {
        height = node.height;
    }

    return { width, height };
}

function isExportPoint(value: unknown): value is ExportPoint {
    if (!value || typeof value !== "object") return false;
    const point = value as { x?: unknown; y?: unknown };
    return (
        typeof point.x === "number" &&
        typeof point.y === "number" &&
        Number.isFinite(point.x) &&
        Number.isFinite(point.y)
    );
}

/**
 * 构建 BPMN DI 段（节点坐标 + 连线路径点）
 */
function buildBpmnDi(
    processId: string,
    nodes: LogicFlow.NodeData[],
    edges: LogicFlow.EdgeData[],
    edgeWaypoints?: Map<string, ExportPoint[]>
): string {
    const lines: string[] = [];
    const nodeById = new Map(nodes.map(node => [String(node.id), node]));
    lines.push(`${indent(1)}<bpmndi:BPMNDiagram>`);
    lines.push(`${indent(2)}<bpmndi:BPMNPlane bpmnElement="${escapeXml(processId)}">`);

    // BPMNShape for each node
    for (const node of nodes) {
        const tagName = getTagName(node.type);
        if (!tagName || tagName === "sequenceFlow") continue;

        const { width: w, height: h } = getNodeSize(node);
        // LogicFlow 节点使用中心点坐标，BPMN DI 的 Bounds 使用左上角坐标。
        const x = Math.round((node.x ?? 0) - w / 2);
        const y = Math.round((node.y ?? 0) - h / 2);

        lines.push(
            `${indent(3)}<bpmndi:BPMNShape id="shape-${escapeXml(node.id)}" bpmnElement="${escapeXml(node.id)}">`
        );
        lines.push(`${indent(4)}<dc:Bounds x="${x}" y="${y}" width="${w}" height="${h}" />`);
        lines.push(`${indent(3)}</bpmndi:BPMNShape>`);
    }

    // BPMNEdge for each sequence flow
    for (const edge of edges) {
        const tagName = getTagName(edge.type);
        if (!tagName) continue;

        const source = nodeById.get(String(edge.sourceNodeId));
        const target = nodeById.get(String(edge.targetNodeId));
        if (!source || !target) continue;

        const explicitWaypoints = edgeWaypoints?.get(edge.id);
        let waypoints: ExportPoint[];
        if (explicitWaypoints && explicitWaypoints.length >= 2) {
            waypoints = explicitWaypoints;
        } else {
            const rawEdge = edge as unknown as { startPoint?: unknown; endPoint?: unknown };
            if (isExportPoint(rawEdge.startPoint) && isExportPoint(rawEdge.endPoint)) {
                waypoints = [rawEdge.startPoint, rawEdge.endPoint];
            } else {
                const { width: sourceWidth } = getNodeSize(source);
                const { width: targetWidth } = getNodeSize(target);
                waypoints = [
                    { x: (source.x ?? 0) + sourceWidth / 2, y: source.y ?? 0 },
                    { x: (target.x ?? 0) - targetWidth / 2, y: target.y ?? 0 }
                ];
            }
        }

        lines.push(`${indent(3)}<bpmndi:BPMNEdge id="edge-${escapeXml(edge.id)}" bpmnElement="${escapeXml(edge.id)}">`);
        for (const point of waypoints) {
            lines.push(`${indent(4)}<di:waypoint x="${Math.round(point.x)}" y="${Math.round(point.y)}" />`);
        }
        lines.push(`${indent(3)}</bpmndi:BPMNEdge>`);
    }

    lines.push(`${indent(2)}</bpmndi:BPMNPlane>`);
    lines.push(`${indent(1)}</bpmndi:BPMNDiagram>`);

    return lines.join("\n");
}

/**
 * 获取节点 / 连线的显示名称，用于错误提示。
 */
function getNodeLabel(node: { id?: unknown; text?: unknown; properties?: unknown }): string {
    const properties = node.properties as BpmnProperties | undefined;
    const text = getTextValue(node.text as LogicFlow.TextConfig | string | undefined);
    const formName = properties?.form?.name;
    const label = text !== undefined && text !== null && String(text) !== "" ? text : formName;
    return label !== undefined && label !== null && String(label) !== "" ? String(label) : String(node.id ?? "");
}

/**
 * 构建单个 BPMN 元素的 XML
 */
function buildElement(
    tagName: string,
    form: FormModel,
    schemas: Property[],
    level: number,
    extraAttrs?: string,
    nestedContent?: string
): string {
    const attrs = buildAttributes(form, schemas);
    const schemaChildren = buildChildren(form, schemas, level + 1);
    const children = [schemaChildren, nestedContent].filter(Boolean).join("\n");

    const attrStr = [attrs, extraAttrs].filter(Boolean).join(" ");
    const hasChildren = children.length > 0;

    if (hasChildren) {
        return [
            `${indent(level)}<${tagName}${attrStr ? " " + attrStr : ""}>`,
            children,
            `${indent(level)}</${tagName}>`
        ].join("\n");
    }

    return `${indent(level)}<${tagName}${attrStr ? " " + attrStr : ""} />`;
}

/**
 * XML 转义
 */
function escapeXml(str: string): string {
    return str
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
}
