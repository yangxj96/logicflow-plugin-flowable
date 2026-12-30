import type LogicFlow from "@logicflow/core";
import { getSchemaByType } from "../schema";
import { createDefaultForm } from "../schema/form";
import { type Property } from "../schema/types";
import { XML_TAG_TO_TYPE, VALID_FLOW_ELEMENTS, type ImportResult } from "./types";
import { getProcessContext } from "../context/process";
import { BpmnIdGenerator } from "../../helper/id-generator";
import { type BpmnProperties, type FormModel } from "../../core/domain-types";
import { NODE_TYPES } from "../../core/constants";
import { getNodeDisplayName, isActivityNodeType } from "../activity";

const BPMN_NS = "http://www.omg.org/spec/BPMN/20100524/MODEL";
const BPMNDI_NS = "http://www.omg.org/spec/BPMN/20100524/DI";
const DC_NS = "http://www.omg.org/spec/DD/20100524/DC";
const DI_NS = "http://www.omg.org/spec/DD/20100524/DI";
const FLOWABLE_NS = "http://flowable.org/bpmn";
const DEFAULT_TARGET_NAMESPACE = "http://flowable.org/process";

interface ImportedNode extends Omit<LogicFlow.NodeConfig<BpmnProperties>, "x" | "y"> {
    id: string;
    type: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
}

interface ImportedEdge extends LogicFlow.EdgeConfig<BpmnProperties> {
    id: string;
    type: string;
}

interface AdjustableEdgeModel {
    id: string;
    startPoint?: BpmnPoint;
    endPoint?: BpmnPoint;
    pointsList?: BpmnPoint[];
    orthogonalizePath?: (points: BpmnPoint[]) => BpmnPoint[];
    getPath?: (points: BpmnPoint[]) => string;
    updateAttributes: (attributes: { pointsList: BpmnPoint[]; points: string }) => void;
}

/**
 * 从 BPMN XML 字符串导入流程图
 */
export function fromBpmnXml(xmlString: string, lf: LogicFlow): ImportResult {
    // 0. 预处理：去除重复属性（修复旧版导出的 bug）
    xmlString = dedupeAttrs(xmlString);

    // 1. 解析 XML
    const parser = new DOMParser();
    let doc: Document;
    try {
        doc = parser.parseFromString(xmlString, "application/xml");
    } catch {
        return { success: false, message: "XML 格式错误，无法解析" };
    }

    // 检查解析错误
    const parseError = doc.querySelector("parsererror");
    if (parseError) {
        return { success: false, message: `XML 解析失败: ${parseError.textContent}` };
    }

    // 2. 验证根元素
    const definitions = doc.documentElement;
    if (!definitions || definitions.localName !== "definitions" || !hasNamespace(definitions, BPMN_NS)) {
        return { success: false, message: "不是合法的 BPMN 2.0 文件：缺少 <definitions> 根元素" };
    }

    // 3. 查找 process 元素
    const processEl = findProcessElement(definitions);
    if (!processEl) {
        return { success: false, message: "BPMN 文件中未找到 <process> 元素" };
    }

    // 4. 获取流程属性
    const processId = processEl.getAttribute("id") || BpmnIdGenerator.generate("process");
    const processName = processEl.getAttribute("name") || "导入流程";
    const isExecutableAttr = processEl.getAttribute("isExecutable");
    const isExecutable =
        isExecutableAttr === null ? true : !["false", "0"].includes(isExecutableAttr.trim().toLowerCase());
    const rawNamespace = (definitions.getAttribute("targetNamespace") ?? "").trim();
    const processCategory = rawNamespace === DEFAULT_TARGET_NAMESPACE ? "" : rawNamespace;
    const processDocumentation = findChildElement(processEl, "documentation")?.textContent ?? "";

    // 5. 收集所有流程元素（递归进入子流程，同时记录容器成员关系）
    const nodes: ImportedNode[] = [];
    const edges: ImportedEdge[] = [];
    const usedIds = new Set<string>();
    const flowElements: Element[] = [];
    const nodeIdMap = new Map<string, string>();

    const collectContainer = (container: Element): string[] => {
        const directNodeIds: string[] = [];
        for (const el of container.children) {
            // 使用 localName 去除命名空间前缀（e.g. bpmn:startEvent → startEvent）
            const tagName = el.localName || el.tagName;
            if (!hasNamespace(el, BPMN_NS) || !VALID_FLOW_ELEMENTS.has(tagName)) continue;
            if (tagName === "sequenceFlow") {
                flowElements.push(el);
                continue;
            }

            const originalId = el.getAttribute("id") ?? "";
            const node = parseFlowNode(el, tagName, usedIds);
            if (!node) continue;
            nodes.push(node);
            directNodeIds.push(node.id);
            if (originalId && !nodeIdMap.has(originalId)) {
                nodeIdMap.set(originalId, node.id);
            }

            if (tagName === "subProcess") {
                const childIds = collectContainer(el);
                (node.properties as BpmnProperties).children = childIds;
            }
        }
        return directNodeIds;
    };

    collectContainer(processEl);

    if (nodes.length === 0) {
        return { success: false, message: "流程中没有任何节点元素" };
    }

    const edgeIdMap = new Map<string, string>();
    for (const el of flowElements) {
        const originalId = el.getAttribute("id") ?? "";
        const edge = parseSequenceFlow(el, usedIds, nodeIdMap);
        if (!edge) continue;
        edges.push(edge);
        if (originalId && !edgeIdMap.has(originalId)) {
            edgeIdMap.set(originalId, edge.id);
        }
    }

    // 重映射节点上的引用字段（边界宿主、网关默认流）
    for (const node of nodes) {
        const form = (node.properties as BpmnProperties | undefined)?.form;
        if (!form) continue;
        if (typeof form.attachedToRef === "string" && form.attachedToRef) {
            form.attachedToRef = nodeIdMap.get(form.attachedToRef) ?? form.attachedToRef;
        }
        if (typeof form.default === "string" && form.default) {
            form.default = edgeIdMap.get(form.default) ?? form.default;
        }
    }

    // 边界事件校验宿主并回填显示名称
    for (const node of nodes) {
        if (node.type !== NODE_TYPES.BOUNDARY_EVENT) continue;
        const form = (node.properties as BpmnProperties | undefined)?.form;
        if (!form) continue;
        const nodeName = String(form.name || node.id);
        const attachedToRef = typeof form.attachedToRef === "string" ? form.attachedToRef.trim() : "";
        if (!attachedToRef) {
            console.warn(`[flowable] 边界事件「${nodeName}」缺少宿主活动 attachedToRef`);
            continue;
        }
        const host = nodes.find(item => item.id === attachedToRef);
        if (!host) {
            console.warn(`[flowable] 边界事件「${nodeName}」的宿主活动不存在：${attachedToRef}`);
            continue;
        }
        if (!isActivityNodeType(host.type)) {
            console.warn(`[flowable] 边界事件「${nodeName}」只能附加到任务、子流程等活动节点`);
            continue;
        }
        form.attachedToRefLabel = getNodeDisplayName(host);
    }

    // 过滤引用了未导入节点的悬空连线，避免 lf.render 创建边时异常
    const importedNodeIds = new Set(nodes.map(node => node.id));
    const validEdges = edges.filter(edge => {
        const valid = importedNodeIds.has(edge.sourceNodeId) && importedNodeIds.has(edge.targetNodeId);
        if (!valid) {
            console.warn(`[flowable] 忽略引用了未导入节点的连线 "${edge.id}"`);
        }
        return valid;
    });

    // 6. 读取 BPMN DI 位置信息，有则使用，无则自动布局
    const diPositions = readBpmnDi(definitions);
    if (diPositions.shapes.size > 0) {
        applyPositions(nodes, diPositions);
    } else {
        autoLayout(nodes);
    }
    applyEdgeWaypoints(validEdges, diPositions);

    // 7. 渲染到画布；渲染成功后再提交流程上下文，失败时不污染原上下文
    const ctx = getProcessContext(lf);
    try {
        lf.render({
            nodes: nodes as LogicFlow.NodeConfig[],
            edges: validEdges
        });
        alignImportedEdgeEndpoints(lf, validEdges);
    } catch (error) {
        return {
            success: false,
            message: `导入渲染失败: ${error instanceof Error ? error.message : String(error)}`
        };
    }

    ctx.id = processId;
    ctx.name = processName;
    ctx.isExecutable = isExecutable;
    ctx.category = processCategory;
    ctx.documentation = processDocumentation;
    // 通知属性面板刷新流程级表单。上下文对象本身不是 Vue 响应式对象，
    // 仅修改字段不会触发已经挂载的属性面板更新。
    lf.emit("process:change", { data: { ...ctx } });

    return {
        success: true,
        message: `成功导入流程 "${processName}"，共 ${nodes.length} 个节点、${validEdges.length} 条连线`,
        processName,
        nodes: nodes as LogicFlow.NodeConfig[],
        edges: validEdges
    };
}

interface ParsedAttribute {
    name: string;
    raw: string;
}

/**
 * 去除 XML 中重复的属性（保留第一次出现）。
 *
 * 逐字符扫描而不是整段正则替换：跳过注释、CDATA、处理指令和 DOCTYPE，
 * 并在解析开始标签时识别属性引号范围，避免把属性值或脚本内容中的
 * `<`、`>`、`/` 当作标签边界。
 */
function dedupeAttrs(xml: string): string {
    const len = xml.length;
    let out = "";
    let i = 0;

    const copyUntil = (marker: string, from: number): number => {
        const index = xml.indexOf(marker, from);
        const end = index === -1 ? len : index + marker.length;
        out += xml.slice(i, end);
        return end;
    };

    while (i < len) {
        if (xml.charAt(i) !== "<") {
            const next = xml.indexOf("<", i);
            const end = next === -1 ? len : next;
            out += xml.slice(i, end);
            i = end;
            continue;
        }

        if (xml.startsWith("<!--", i)) {
            i = copyUntil("-->", i + 4);
            continue;
        }
        if (xml.startsWith("<![CDATA[", i)) {
            i = copyUntil("]]>", i + 9);
            continue;
        }
        if (xml.startsWith("<?", i)) {
            i = copyUntil("?>", i + 2);
            continue;
        }
        if (xml.startsWith("<!", i)) {
            // DOCTYPE 等声明：跳过引号与方括号内部，直到顶层 `>`
            let j = i + 2;
            let quote = "";
            let depth = 0;
            while (j < len) {
                const c = xml.charAt(j);
                if (quote) {
                    if (c === quote) quote = "";
                } else if (c === '"' || c === "'") {
                    quote = c;
                } else if (c === "[") {
                    depth++;
                } else if (c === "]") {
                    depth = Math.max(0, depth - 1);
                } else if (c === ">" && depth === 0) {
                    j++;
                    break;
                }
                j++;
            }
            out += xml.slice(i, j);
            i = j;
            continue;
        }
        if (xml.charAt(i + 1) === "/") {
            const endIndex = xml.indexOf(">", i + 2);
            const end = endIndex === -1 ? len : endIndex + 1;
            out += xml.slice(i, end);
            i = end;
            continue;
        }

        // 解析真实开始标签
        let j = i + 1;
        while (j < len && !/[\s/>]/.test(xml.charAt(j))) j++;
        const tagName = xml.slice(i + 1, j);
        if (!tagName) {
            out += "<";
            i++;
            continue;
        }

        const attrs: ParsedAttribute[] = [];
        let cursor = j;
        let closed = false;
        let selfClosing = false;
        let malformed = false;

        while (cursor < len) {
            while (cursor < len && /\s/.test(xml.charAt(cursor))) cursor++;
            if (cursor >= len) break;
            if (xml.charAt(cursor) === ">") {
                cursor++;
                closed = true;
                break;
            }
            if (xml.charAt(cursor) === "/" && xml.charAt(cursor + 1) === ">") {
                cursor += 2;
                closed = true;
                selfClosing = true;
                break;
            }

            const nameStart = cursor;
            while (cursor < len && !/[\s=/>]/.test(xml.charAt(cursor))) cursor++;
            const name = xml.slice(nameStart, cursor);
            if (!name) {
                malformed = true;
                break;
            }
            while (cursor < len && /\s/.test(xml.charAt(cursor))) cursor++;
            if (xml.charAt(cursor) !== "=") {
                malformed = true;
                break;
            }
            cursor++;
            while (cursor < len && /\s/.test(xml.charAt(cursor))) cursor++;
            const quote = xml.charAt(cursor);
            if (quote !== '"' && quote !== "'") {
                malformed = true;
                break;
            }
            cursor++;
            const valueStart = cursor;
            while (cursor < len && xml.charAt(cursor) !== quote) cursor++;
            if (cursor >= len) {
                malformed = true;
                break;
            }
            const value = xml.slice(valueStart, cursor);
            cursor++;
            attrs.push({ name, raw: `${name}=${quote}${value}${quote}` });
        }

        if (!closed || malformed) {
            out += "<";
            i++;
            continue;
        }

        const seen = new Set<string>();
        const unique: ParsedAttribute[] = [];
        let duplicate = false;
        for (const attr of attrs) {
            if (seen.has(attr.name)) {
                duplicate = true;
                continue;
            }
            seen.add(attr.name);
            unique.push(attr);
        }

        if (!duplicate) {
            out += xml.slice(i, cursor);
        } else {
            out += `<${tagName}${unique.map(attr => ` ${attr.raw}`).join("")}${selfClosing ? " />" : ">"}`;
        }
        i = cursor;
    }

    return out;
}

/**
 * 查找 process 元素（支持带或不带命名空间前缀）
 */
function findProcessElement(definitions: Element): Element | null {
    for (const child of definitions.children) {
        if (child.localName === "process" && hasNamespace(child, BPMN_NS)) {
            return child;
        }
    }
    return null;
}

/**
 * 判断元素是否属于指定命名空间（兼容无命名空间 XML）
 */
function hasNamespace(el: Element, namespace: string): boolean {
    return !el.namespaceURI || el.namespaceURI === namespace;
}

/**
 * 解析单个流程节点
 */
function parseFlowNode(el: Element, tagName: string, usedIds: Set<string>): ImportedNode | null {
    const type = XML_TAG_TO_TYPE[tagName];
    if (!type) return null;

    // 生成或获取 id
    let id = el.getAttribute("id");
    if (!id || usedIds.has(id)) {
        id = BpmnIdGenerator.generate("node");
    }
    usedIds.add(id);

    // 获取 name
    const name = el.getAttribute("name") || "";

    // 构建 form 数据
    const schemas = getSchemaByType(type);
    const form = createDefaultForm(schemas);
    applySchemaFieldsFromXml(el, schemas, form);

    // id / name 特殊处理
    form.id = id;
    form.name = name;

    return {
        id,
        type,
        // 无 name 时保持空文本，避免把标签名当作 BPMN name 再次导出
        text: name,
        properties: {
            form,
            schemas
        }
    };
}

/**
 * 按 Schema 从 XML 元素读取 inline 属性与 children 子元素
 */
function applySchemaFieldsFromXml(el: Element, schemas: Property[], form: FormModel): void {
    for (const schema of schemas) {
        if (schema.type === "inline") {
            let attrName = schema.field;
            if (attrName === "document") attrName = "documentation";
            if (attrName.startsWith("flowable:")) {
                const bareName = attrName.slice("flowable:".length);
                let attrValue = el.getAttributeNS(FLOWABLE_NS, bareName) ?? el.getAttribute(attrName);
                // 兼容旧版本导出的无前缀 skipExpression 属性
                if (attrValue == null && schema.field === "flowable:skipExpression") {
                    attrValue = el.getAttribute("skipExpression");
                }
                if (attrValue != null) form[schema.field] = attrValue;
            } else {
                const attrValue = el.getAttribute(attrName);
                if (attrValue != null) form[schema.field] = attrValue;
            }
        } else if (schema.type === "children") {
            // 部分字段名与 BPMN 标签名不一致
            let childTag = schema.field;
            if (childTag === "document") childTag = "documentation";
            if (childTag === "terminateAll") childTag = "terminateEventDefinition";
            const child = findChildElement(el, childTag);
            if (child) {
                if (schema.component === "boolean") {
                    // 布尔型子元素只用 "true"/"false" 表示开关状态
                    form[schema.field] = "true";
                    // 含属性或嵌套内容的子元素原样保存 XML，避免往返丢失定时/消息/错误等配置
                    const hasDetails =
                        child.attributes.length > 0 ||
                        child.children.length > 0 ||
                        (child.textContent ?? "").trim() !== "";
                    if (hasDetails && typeof XMLSerializer !== "undefined") {
                        const rawChildren = (form.__rawChildren as Record<string, string> | undefined) ?? {};
                        rawChildren[schema.field] = new XMLSerializer().serializeToString(child);
                        form.__rawChildren = rawChildren;
                    }
                } else {
                    form[schema.field] = child.textContent || "";
                }
            }
        }
    }
}

/**
 * 查找子元素（支持带或不带命名空间）
 */
function findChildElement(parent: Element, localName: string, namespace = BPMN_NS): Element | null {
    for (const child of parent.children) {
        if (child.localName === localName && hasNamespace(child, namespace)) {
            return child;
        }
    }
    return null;
}

/**
 * 解析 sequenceFlow
 */
function parseSequenceFlow(el: Element, usedIds: Set<string>, nodeIdMap: Map<string, string>): ImportedEdge | null {
    const rawSourceRef = el.getAttribute("sourceRef");
    const rawTargetRef = el.getAttribute("targetRef");

    if (!rawSourceRef || !rawTargetRef) return null;
    const sourceRef = nodeIdMap.get(rawSourceRef) ?? rawSourceRef;
    const targetRef = nodeIdMap.get(rawTargetRef) ?? rawTargetRef;

    let id = el.getAttribute("id");
    if (!id || usedIds.has(id)) {
        id = BpmnIdGenerator.generate("edge");
    }
    usedIds.add(id);

    const name = el.getAttribute("name") || "";
    const schemas = getSchemaByType("bpmn:sequenceFlow");
    const form = createDefaultForm(schemas);
    applySchemaFieldsFromXml(el, schemas, form);
    form.id = id;
    form.name = name;
    form.sourceRef = sourceRef;
    form.targetRef = targetRef;

    return {
        id,
        type: "bpmn:sequenceFlow",
        sourceNodeId: sourceRef,
        targetNodeId: targetRef,
        text: name,
        properties: {
            form,
            schemas
        }
    };
}

/**
 * 从 BPMN DI 段读取节点位置
 */
type BpmnPoint = { x: number; y: number };

interface BpmnDiPositions {
    shapes: Map<string, { x: number; y: number; width: number; height: number }>;
    edges: Map<string, BpmnPoint[]>;
}

/**
 * 读取 BPMN DI 中的节点位置和连线路径点。
 *
 * BPMNEdge 的 bpmnElement 指向 process 中的 sequenceFlow id，
 * di:waypoint 则描述了编辑器保存的实际折线路径。
 */
function readBpmnDi(definitions: Element): BpmnDiPositions {
    const shapes = new Map<string, { x: number; y: number; width: number; height: number }>();
    const edges = new Map<string, BpmnPoint[]>();

    const diagram = findChildElement(definitions, "BPMNDiagram", BPMNDI_NS);
    if (!diagram) return { shapes, edges };

    const plane = findChildElement(diagram, "BPMNPlane", BPMNDI_NS);
    if (!plane) return { shapes, edges };

    for (const child of plane.children) {
        if (child.localName === "BPMNShape" && hasNamespace(child, BPMNDI_NS)) {
            const bpmnElement = child.getAttribute("bpmnElement");
            if (!bpmnElement) continue;

            const bounds = findChildElement(child, "Bounds", DC_NS);
            if (!bounds) continue;

            const x = parseFloat(bounds.getAttribute("x") ?? "0");
            const y = parseFloat(bounds.getAttribute("y") ?? "0");
            const width = parseFloat(bounds.getAttribute("width") ?? "0");
            const height = parseFloat(bounds.getAttribute("height") ?? "0");

            if (!isNaN(x) && !isNaN(y) && width > 0 && height > 0) {
                shapes.set(bpmnElement, { x, y, width, height });
            }
            continue;
        }

        if (child.localName !== "BPMNEdge" || !hasNamespace(child, BPMNDI_NS)) continue;

        const bpmnElement = child.getAttribute("bpmnElement");
        if (!bpmnElement) continue;

        const waypoints = Array.from(child.children)
            .filter(waypoint => waypoint.localName === "waypoint" && hasNamespace(waypoint, DI_NS))
            .map(waypoint => ({
                x: parseFloat(waypoint.getAttribute("x") ?? ""),
                y: parseFloat(waypoint.getAttribute("y") ?? "")
            }))
            .filter(point => !isNaN(point.x) && !isNaN(point.y));

        if (waypoints.length >= 2) {
            edges.set(bpmnElement, waypoints);
        }
    }

    return { shapes, edges };
}

interface ImportedHierarchy {
    nodeById: Map<string, ImportedNode>;
    parentByChild: Map<string, string>;
    childrenByParent: Map<string, string[]>;
}

const SUB_PROCESS_LAYOUT = {
    columns: 3,
    marginX: 40,
    marginTop: 70,
    marginBottom: 40,
    gapX: 40,
    gapY: 40
};

const FLOW_EVENT_TYPES = new Set<string>([
    NODE_TYPES.START_EVENT,
    NODE_TYPES.END_EVENT,
    NODE_TYPES.INTERMEDIATE_CATCH_EVENT,
    NODE_TYPES.INTERMEDIATE_THROW_EVENT
]);

function getImportedChildIds(node: ImportedNode): string[] {
    const raw = (node.properties as BpmnProperties | undefined)?.children;
    if (!Array.isArray(raw)) return [];
    return raw.map(item => String(item)).filter(Boolean);
}

function buildImportedHierarchy(nodes: ImportedNode[]): ImportedHierarchy {
    const nodeById = new Map(nodes.map(node => [node.id, node]));
    const parentByChild = new Map<string, string>();
    const childrenByParent = new Map<string, string[]>();

    for (const node of nodes) {
        const rawChildren = getImportedChildIds(node);
        if (rawChildren.length === 0) continue;
        const childIds = Array.from(new Set(rawChildren)).filter(
            childId => childId !== node.id && nodeById.has(childId)
        );
        if (childIds.length === 0) continue;
        childrenByParent.set(node.id, childIds);
        for (const childId of childIds) {
            if (!parentByChild.has(childId)) parentByChild.set(childId, node.id);
        }
    }

    return { nodeById, parentByChild, childrenByParent };
}

function getNodeLayoutSize(node: ImportedNode): { width: number; height: number } {
    const properties = node.properties as BpmnProperties | undefined;
    const declaredWidth = typeof properties?.width === "number" && properties.width > 0 ? properties.width : undefined;
    const declaredHeight =
        typeof properties?.height === "number" && properties.height > 0 ? properties.height : undefined;

    if (node.type === NODE_TYPES.SUB_PROCESS) {
        return { width: declaredWidth ?? 200, height: declaredHeight ?? 160 };
    }
    if (FLOW_EVENT_TYPES.has(node.type)) {
        return { width: declaredWidth ?? 52, height: declaredHeight ?? 52 };
    }
    if (node.type === NODE_TYPES.BOUNDARY_EVENT) {
        return { width: declaredWidth ?? 44, height: declaredHeight ?? 44 };
    }
    return { width: declaredWidth ?? 120, height: declaredHeight ?? 70 };
}

function setNodeLayoutSize(node: ImportedNode, width: number, height: number): void {
    const properties = (node.properties ?? {}) as BpmnProperties;
    properties.width = width;
    properties.height = height;
    node.properties = properties as LogicFlow.NodeConfig["properties"];
    node.width = width;
    node.height = height;
}

/**
 * 按子节点数量计算子流程容器的最小外框尺寸，同时保留已有的更大尺寸。
 */
function measureSubProcess(
    node: ImportedNode,
    hierarchy: ImportedHierarchy,
    measured: Map<string, { width: number; height: number }>,
    preserveSize?: Set<string>
): { width: number; height: number } {
    const cached = measured.get(node.id);
    if (cached) return cached;

    const existing = getNodeLayoutSize(node);
    let width = existing.width;
    let height = existing.height;
    const childIds = hierarchy.childrenByParent.get(node.id) ?? [];

    if (childIds.length > 0) {
        const childSizes = childIds
            .map(childId => hierarchy.nodeById.get(childId))
            .filter((child): child is ImportedNode => Boolean(child))
            .map(child =>
                child.type === NODE_TYPES.SUB_PROCESS
                    ? measureSubProcess(child, hierarchy, measured, preserveSize)
                    : getNodeLayoutSize(child)
            );

        if (childSizes.length > 0 && !preserveSize?.has(node.id)) {
            const cols = Math.min(SUB_PROCESS_LAYOUT.columns, childIds.length);
            let maxRowWidth = 0;
            let gridHeight = 0;
            for (let start = 0; start < childSizes.length; start += cols) {
                const row = childSizes.slice(start, start + cols);
                const rowWidth =
                    row.reduce((sum, size) => sum + size.width, 0) +
                    Math.max(0, row.length - 1) * SUB_PROCESS_LAYOUT.gapX;
                maxRowWidth = Math.max(maxRowWidth, rowWidth);
                gridHeight += Math.max(...row.map(size => size.height));
            }
            const rows = Math.ceil(childSizes.length / cols);
            gridHeight += Math.max(0, rows - 1) * SUB_PROCESS_LAYOUT.gapY;
            const neededWidth = maxRowWidth + SUB_PROCESS_LAYOUT.marginX * 2;
            const neededHeight = gridHeight + SUB_PROCESS_LAYOUT.marginTop + SUB_PROCESS_LAYOUT.marginBottom;
            width = Math.max(width, neededWidth);
            height = Math.max(height, neededHeight);
        }
    }

    if (!preserveSize?.has(node.id)) {
        setNodeLayoutSize(node, width, height);
    }
    const result = { width, height };
    measured.set(node.id, result);
    return result;
}

/**
 * 将子节点按行放入子流程容器内部。
 *
 * shouldPlace 返回 false 的节点保留外部（通常是 BPMN DI）计算出的坐标。
 */
function placeChildrenInSubProcess(
    parent: ImportedNode,
    hierarchy: ImportedHierarchy,
    shouldPlace: (child: ImportedNode) => boolean = () => true
): void {
    const childIds = hierarchy.childrenByParent.get(parent.id) ?? [];
    if (childIds.length === 0) return;

    const children = childIds
        .map(childId => hierarchy.nodeById.get(childId))
        .filter((child): child is ImportedNode => Boolean(child));
    if (children.length === 0) return;

    const parentSize = getNodeLayoutSize(parent);
    const cols = Math.min(SUB_PROCESS_LAYOUT.columns, children.length);
    const rows: ImportedNode[][] = [];
    for (let index = 0; index < children.length; index += cols) {
        rows.push(children.slice(index, index + cols));
    }

    const rowHeights = rows.map(row => Math.max(...row.map(child => getNodeLayoutSize(child).height)));
    const gridHeight =
        rowHeights.reduce((sum, height) => sum + height, 0) + Math.max(0, rows.length - 1) * SUB_PROCESS_LAYOUT.gapY;

    const parentX = parent.x ?? 0;
    const parentY = parent.y ?? 0;
    const bodyTop = parentY - parentSize.height / 2 + SUB_PROCESS_LAYOUT.marginTop;
    const bodyHeight = Math.max(1, parentSize.height - SUB_PROCESS_LAYOUT.marginTop - SUB_PROCESS_LAYOUT.marginBottom);
    let rowCenterY = bodyTop + bodyHeight / 2 - gridHeight / 2 + (rowHeights[0] ?? 0) / 2;

    rows.forEach((row, rowIndex) => {
        const rowSizes = row.map(getNodeLayoutSize);
        const rowWidth =
            rowSizes.reduce((sum, size) => sum + size.width, 0) + Math.max(0, row.length - 1) * SUB_PROCESS_LAYOUT.gapX;
        let cursorX = parentX - rowWidth / 2;

        row.forEach((child, index) => {
            const size = rowSizes[index];
            if (!size) return;
            if (shouldPlace(child)) {
                child.x = cursorX + size.width / 2;
                child.y = rowCenterY;
            }
            cursorX += size.width + SUB_PROCESS_LAYOUT.gapX;
            if (child.type === NODE_TYPES.SUB_PROCESS) {
                placeChildrenInSubProcess(child, hierarchy, shouldPlace);
            }
        });

        if (rowIndex < rows.length - 1) {
            const currentRowHeight = rowHeights[rowIndex] ?? 0;
            const nextRowHeight = rowHeights[rowIndex + 1] ?? 0;
            rowCenterY += currentRowHeight / 2 + SUB_PROCESS_LAYOUT.gapY + nextRowHeight / 2;
        }
    });
}

/**
 * 将 DI 位置应用到节点上
 */
function applyPositions(
    nodes: ImportedNode[],
    di: { shapes: Map<string, { x: number; y: number; width: number; height: number }> }
): void {
    const hierarchy = buildImportedHierarchy(nodes);
    const positioned = new Set<string>();

    for (const node of nodes) {
        const pos = di.shapes.get(node.id);
        if (!pos) continue;
        // BPMN Bounds 使用左上角坐标，LogicFlow 节点使用中心点坐标。
        node.x = pos.x + pos.width / 2;
        node.y = pos.y + pos.height / 2;
        positioned.add(node.id);
        if (node.type === NODE_TYPES.SUB_PROCESS) {
            setNodeLayoutSize(node, pos.width, pos.height);
        }
    }

    // 确保子流程容器足够容纳子节点（已有 DI 尺寸的容器保持原尺寸）
    const measured = new Map<string, { width: number; height: number }>();
    for (const node of nodes) {
        if (node.type === NODE_TYPES.SUB_PROCESS) {
            measureSubProcess(node, hierarchy, measured, positioned);
        }
    }

    // 没有 DI 位置的顶层节点使用简单偏移
    let offsetY = 100;
    for (const node of nodes) {
        if (hierarchy.parentByChild.has(node.id)) continue;
        if (node.x == null || node.y == null) {
            node.x = 300;
            node.y = offsetY;
            offsetY += 120;
        }
    }

    // 没有 DI 位置的子节点在所属子流程容器内部排版
    const visit = (parentId: string): void => {
        const parent = hierarchy.nodeById.get(parentId);
        if (!parent) return;
        placeChildrenInSubProcess(parent, hierarchy, child => !positioned.has(child.id));
        for (const childId of hierarchy.childrenByParent.get(parentId) ?? []) {
            if (hierarchy.nodeById.get(childId)?.type === NODE_TYPES.SUB_PROCESS) {
                visit(childId);
            }
        }
    };

    for (const node of nodes) {
        if (node.type === NODE_TYPES.SUB_PROCESS && !hierarchy.parentByChild.has(node.id)) {
            visit(node.id);
        }
    }
}

/**
 * 将 BPMN DI 的连线路径恢复到 LogicFlow edge.pointsList。
 */
function applyEdgeWaypoints(edges: ImportedEdge[], di: BpmnDiPositions): void {
    for (const edge of edges) {
        const waypoints = di.edges.get(edge.id);
        if (!waypoints) continue;

        edge.pointsList = waypoints.map(point => ({
            x: point.x,
            y: point.y
        }));
    }
}

/**
 * 将已恢复路径的首尾点对齐到 LogicFlow 实际计算出的节点锚点。
 *
 * BPMN DI 的 waypoint 通常基于 BPMN 元素尺寸，而插件节点可能使用不同的
 * 图形尺寸。若直接使用原始首尾点，边虽然已经绘制出来，但箭头可能落在
 * 节点图形内部，直到移动节点触发 LogicFlow 重算后才显示。
 */
function alignImportedEdgeEndpoints(lf: LogicFlow, importedEdges: ImportedEdge[]): void {
    const graphModel = lf.graphModel;

    const importedEdgeIds = new Set(
        importedEdges.filter(edge => Array.isArray(edge.pointsList) && edge.pointsList.length >= 2).map(edge => edge.id)
    );

    for (const rawEdgeModel of graphModel.edges) {
        const edgeModel = rawEdgeModel as unknown as AdjustableEdgeModel;
        if (!importedEdgeIds.has(edgeModel.id)) continue;
        if (
            !edgeModel.startPoint ||
            !edgeModel.endPoint ||
            !Array.isArray(edgeModel.pointsList) ||
            edgeModel.pointsList.length < 2
        )
            continue;

        const points = edgeModel.pointsList.map((point: BpmnPoint) => ({
            x: point.x,
            y: point.y
        }));
        points[0] = { x: edgeModel.startPoint.x, y: edgeModel.startPoint.y };
        points[points.length - 1] = { x: edgeModel.endPoint.x, y: edgeModel.endPoint.y };

        const normalizedPoints =
            typeof edgeModel.orthogonalizePath === "function" ? edgeModel.orthogonalizePath(points) : points;
        const path =
            typeof edgeModel.getPath === "function"
                ? edgeModel.getPath(normalizedPoints)
                : normalizedPoints.map((point: BpmnPoint) => `${point.x},${point.y}`).join(" ");

        edgeModel.updateAttributes({
            pointsList: normalizedPoints,
            points: path
        });
    }
}

/**
 * 自动布局：顶层简单网格排列，子流程内部按容器网格递归排版
 */
function autoLayout(nodes: ImportedNode[]): void {
    const COLUMNS = 4;
    const COL_SPACING = 200;
    const ROW_SPACING = 120;
    const START_Y = 100;

    const hierarchy = buildImportedHierarchy(nodes);
    const measured = new Map<string, { width: number; height: number }>();
    for (const node of nodes) {
        if (node.type === NODE_TYPES.SUB_PROCESS) {
            measureSubProcess(node, hierarchy, measured);
        }
    }

    // 仅对顶层节点进行排列，子节点由容器内部布局处理
    const topLevelNodes = nodes.filter(node => !hierarchy.parentByChild.has(node.id));

    // 开始事件放最上面
    const startNodes = topLevelNodes.filter(n => n.type === "bpmn:startEvent");
    const endNodes = topLevelNodes.filter(n => n.type === "bpmn:endEvent");
    const otherNodes = topLevelNodes.filter(n => n.type !== "bpmn:startEvent" && n.type !== "bpmn:endEvent");

    let currentY = START_Y;

    // 开始事件单独一行，居中
    if (startNodes.length > 0) {
        const totalWidth = (startNodes.length - 1) * COL_SPACING;
        const startX = 400 - totalWidth / 2;
        startNodes.forEach((node, i) => {
            node.x = startX + i * COL_SPACING;
            node.y = currentY;
        });
        currentY += ROW_SPACING;
    }

    // 其他节点网格排列
    otherNodes.forEach((node, i) => {
        const col = i % COLUMNS;
        const row = Math.floor(i / COLUMNS);
        node.x = 200 + col * COL_SPACING;
        node.y = currentY + row * ROW_SPACING;
    });

    if (otherNodes.length > 0) {
        currentY += Math.ceil(otherNodes.length / COLUMNS) * ROW_SPACING;
    }

    // 结束事件单独一行，居中
    if (endNodes.length > 0) {
        const totalWidth = (endNodes.length - 1) * COL_SPACING;
        const startX = 400 - totalWidth / 2;
        endNodes.forEach((node, i) => {
            node.x = startX + i * COL_SPACING;
            node.y = currentY;
        });
    }

    // 子流程容器内部排版
    for (const node of topLevelNodes) {
        if (node.type === NODE_TYPES.SUB_PROCESS) {
            placeChildrenInSubProcess(node, hierarchy);
        }
    }
}
