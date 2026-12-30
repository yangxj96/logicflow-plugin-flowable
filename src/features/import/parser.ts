import type LogicFlow from "@logicflow/core";
import { getSchemaByType } from "../schema";
import { type Property } from "../schema/types";
import { XML_TAG_TO_TYPE, VALID_FLOW_ELEMENTS, type ImportResult } from "./types";
import { getProcessContext } from "../context/process";
import { BpmnIdGenerator } from "../../helper/id-generator";
import { type BpmnProperties, type FormModel } from "../../core/domain-types";
import { NODE_TYPES } from "../../core/constants";
import { getNodeDisplayName } from "../activity";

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
    if (!definitions || definitions.localName !== "definitions") {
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
    const isExecutable = processEl.getAttribute("isExecutable") !== "false";
    const rawNamespace = (definitions.getAttribute("targetNamespace") ?? "").trim();
    const processCategory = rawNamespace === DEFAULT_TARGET_NAMESPACE ? "" : rawNamespace;
    const processDocumentation = findChildElement(processEl, "documentation")?.textContent ?? "";

    // 5. 收集所有流程元素
    const nodes: ImportedNode[] = [];
    const edges: ImportedEdge[] = [];
    const usedIds = new Set<string>();

    for (const el of processEl.children) {
        // 使用 localName 去除命名空间前缀（e.g. bpmn:startEvent → startEvent）
        const tagName = el.localName || el.tagName;
        if (!VALID_FLOW_ELEMENTS.has(tagName)) continue;

        if (tagName === "sequenceFlow") {
            const edge = parseSequenceFlow(el, usedIds);
            if (edge) edges.push(edge);
        } else {
            const node = parseFlowNode(el, tagName, usedIds);
            if (node) nodes.push(node);
        }
    }

    if (nodes.length === 0) {
        return { success: false, message: "流程中没有任何节点元素" };
    }

    // 边界事件回填宿主显示名称，属性面板可直接显示节点名称而不是原始 id
    for (const node of nodes) {
        if (node.type !== NODE_TYPES.BOUNDARY_EVENT) continue;
        const form = (node.properties as BpmnProperties | undefined)?.form;
        if (!form) continue;
        const attachedToRef = form.attachedToRef;
        if (typeof attachedToRef !== "string" || !attachedToRef) continue;
        const host = nodes.find(item => item.id === attachedToRef);
        if (host) {
            form.attachedToRefLabel = getNodeDisplayName(host);
        }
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
        if (xml[i] !== "<") {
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
                const c = xml[j];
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
        if (xml[i + 1] === "/") {
            const endIndex = xml.indexOf(">", i + 2);
            const end = endIndex === -1 ? len : endIndex + 1;
            out += xml.slice(i, end);
            i = end;
            continue;
        }

        // 解析真实开始标签
        let j = i + 1;
        while (j < len && !/[\s/>]/.test(xml[j])) j++;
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
            while (cursor < len && /\s/.test(xml[cursor])) cursor++;
            if (cursor >= len) break;
            if (xml[cursor] === ">") {
                cursor++;
                closed = true;
                break;
            }
            if (xml[cursor] === "/" && xml[cursor + 1] === ">") {
                cursor += 2;
                closed = true;
                selfClosing = true;
                break;
            }

            const nameStart = cursor;
            while (cursor < len && !/[\s=/>]/.test(xml[cursor])) cursor++;
            const name = xml.slice(nameStart, cursor);
            if (!name) {
                malformed = true;
                break;
            }
            while (cursor < len && /\s/.test(xml[cursor])) cursor++;
            if (xml[cursor] !== "=") {
                malformed = true;
                break;
            }
            cursor++;
            while (cursor < len && /\s/.test(xml[cursor])) cursor++;
            const quote = xml[cursor];
            if (quote !== '"' && quote !== "'") {
                malformed = true;
                break;
            }
            cursor++;
            const valueStart = cursor;
            while (cursor < len && xml[cursor] !== quote) cursor++;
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
        if (child.localName === "process") {
            return child;
        }
    }
    return null;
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
    const form: FormModel = {};
    for (const schema of schemas) {
        form[schema.field] = schema.default;
    }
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
                // 布尔型子元素只表示开关状态，与面板/schema 默认值一致存为字符串 "true"/"false"
                form[schema.field] = schema.component === "boolean" ? "true" : child.textContent || "";
            }
        }
    }
}

/**
 * 查找子元素（支持带或不带命名空间）
 */
function findChildElement(parent: Element, localName: string): Element | null {
    for (const child of parent.children) {
        if (child.localName === localName) {
            return child;
        }
    }
    return null;
}

/**
 * 解析 sequenceFlow
 */
function parseSequenceFlow(el: Element, usedIds: Set<string>): ImportedEdge | null {
    const sourceRef = el.getAttribute("sourceRef");
    const targetRef = el.getAttribute("targetRef");

    if (!sourceRef || !targetRef) return null;

    let id = el.getAttribute("id");
    if (!id || usedIds.has(id)) {
        id = BpmnIdGenerator.generate("edge");
    }
    usedIds.add(id);

    const name = el.getAttribute("name") || "";
    const schemas = getSchemaByType("bpmn:sequenceFlow");
    const form: FormModel = {};
    for (const schema of schemas) {
        form[schema.field] = schema.default;
    }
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

    const diagram = findChildElement(definitions, "BPMNDiagram");
    if (!diagram) return { shapes, edges };

    const plane = findChildElement(diagram, "BPMNPlane");
    if (!plane) return { shapes, edges };

    for (const child of plane.children) {
        if (child.localName === "BPMNShape") {
            const bpmnElement = child.getAttribute("bpmnElement");
            if (!bpmnElement) continue;

            const bounds = findChildElement(child, "Bounds");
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

        if (child.localName !== "BPMNEdge") continue;

        const bpmnElement = child.getAttribute("bpmnElement");
        if (!bpmnElement) continue;

        const waypoints = Array.from(child.children)
            .filter(waypoint => waypoint.localName === "waypoint")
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

/**
 * 将 DI 位置应用到节点上
 */
function applyPositions(
    nodes: ImportedNode[],
    di: { shapes: Map<string, { x: number; y: number; width: number; height: number }> }
): void {
    for (const node of nodes) {
        const pos = di.shapes.get(node.id);
        if (pos) {
            // BPMN Bounds 使用左上角坐标，LogicFlow 节点使用中心点坐标。
            node.x = pos.x + pos.width / 2;
            node.y = pos.y + pos.height / 2;
        }
    }
    // 没有 DI 位置的节点使用简单偏移
    let offsetY = 100;
    for (const node of nodes) {
        if (node.x == null) {
            node.x = 300;
            node.y = offsetY;
            offsetY += 120;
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
 * 自动布局：简单网格排列
 */
function autoLayout(nodes: ImportedNode[]): void {
    const COLUMNS = 4;
    const COL_SPACING = 200;
    const ROW_SPACING = 120;
    const START_Y = 100;

    // 开始事件放最上面
    const startNodes = nodes.filter(n => n.type === "bpmn:startEvent");
    const endNodes = nodes.filter(n => n.type === "bpmn:endEvent");
    const otherNodes = nodes.filter(n => n.type !== "bpmn:startEvent" && n.type !== "bpmn:endEvent");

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
}
