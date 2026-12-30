import type LogicFlow from "@logicflow/core";
import { BPMN_PREFIX, NODE_TYPES } from "../../core/constants";

/**
 * 历史版本的导入标签别名
 */
const LEGACY_TAG_ALIASES: Record<string, string> = {
    expandedSubProcess: NODE_TYPES.SUB_PROCESS,
    manualTask: NODE_TYPES.USER_TASK,
    businessRuleTask: NODE_TYPES.SERVICE_TASK
};

/**
 * BPMN XML 标签名 → LogicFlow 节点类型（反向映射）
 */
export const XML_TAG_TO_TYPE: Record<string, string> = {
    ...Object.fromEntries(
        Object.values(NODE_TYPES)
            .filter(type => type !== NODE_TYPES.PROCESS)
            .map(type => [type.slice(`${BPMN_PREFIX}:`.length), type])
    ),
    ...LEGACY_TAG_ALIASES
};

/** 合法的 BPMN 流程元素标签名集合 */
export const VALID_FLOW_ELEMENTS = new Set(Object.keys(XML_TAG_TO_TYPE));

/** 导入结果 */
export interface ImportResult {
    success: boolean;
    message: string;
    processName?: string;
    nodes?: LogicFlow.NodeConfig[];
    edges?: LogicFlow.EdgeConfig[];
}
