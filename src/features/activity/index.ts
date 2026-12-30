import type LogicFlow from "@logicflow/core";
import { NODE_TYPES } from "../../core/constants";
import { getTextValue } from "../../core/domain-types";
import { type PickerOption } from "../schema/types";

/**
 * 可作为边界事件宿主的活动节点类型
 */
const ACTIVITY_NODE_TYPES = new Set<string>([
    NODE_TYPES.USER_TASK,
    NODE_TYPES.SERVICE_TASK,
    NODE_TYPES.SCRIPT_TASK,
    NODE_TYPES.RECEIVE_TASK,
    NODE_TYPES.SUB_PROCESS,
    NODE_TYPES.CALL_ACTIVITY
]);

/**
 * 节点最小结构，兼容 LogicFlow 节点数据与导入解析结果
 */
export interface ActivityHostCandidate {
    id: string;
    type: string;
    text?: unknown;
    properties?: unknown;
}

/**
 * 判断节点类型是否为可挂载边界事件的活动节点
 */
export function isActivityNodeType(type: string): boolean {
    return ACTIVITY_NODE_TYPES.has(type);
}

/**
 * 获取节点显示名称（优先表单 name，其次节点文本，最后回退 id）
 */
export function getNodeDisplayName(node: ActivityHostCandidate): string {
    const properties = node.properties as { form?: Record<string, unknown> } | undefined;
    const formName = properties?.form?.name;
    const text = getTextValue(node.text as LogicFlow.TextConfig | string | undefined);
    const hasText = text !== undefined && text !== null && String(text) !== "";
    const name = hasText ? text : formName;
    return name == null || name === "" ? node.id : String(name);
}

/**
 * 从节点集合中提取可作为边界事件宿主的候选项
 */
export function getActivityHostOptions(nodes: readonly ActivityHostCandidate[], excludeId?: string): PickerOption[] {
    return nodes
        .filter(node => node.id !== excludeId && isActivityNodeType(node.type))
        .map(node => ({
            value: node.id,
            label: getNodeDisplayName(node)
        }));
}
