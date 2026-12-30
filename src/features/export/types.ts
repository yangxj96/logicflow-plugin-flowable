import { BPMN_PREFIX, NODE_TYPES } from "../../core/constants";

/**
 * BPMN XML 导出相关类型
 */

/**
 * BPMN 元素标签名映射
 * NODE_TYPES 中的 bpmn:xxx → BPMN XML 元素名（去掉 bpmn: 前缀）
 */
export const BPMN_ELEMENT_TAGS: Record<string, string> = Object.fromEntries(
    Object.values(NODE_TYPES)
        .filter(type => type !== NODE_TYPES.PROCESS)
        .map(type => [type, type.slice(`${BPMN_PREFIX}:`.length)])
);
