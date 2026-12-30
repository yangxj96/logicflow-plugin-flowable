import { type GraphModel } from "@logicflow/core";
import type LogicFlow from "@logicflow/core";
import { CircleNodeModel } from "@logicflow/core";
import { NODE_TYPES } from "../../../../core/constants";
import { type Property, type PropertyMethod } from "../../../../features/schema/types";
import { StartEventSchema } from "../../../../features/schema/nodes/event/start-event";
import { createConnectRules, getNodeBehavior } from "../../../../features/behaviors";
import { initBpmnNodeData } from "../../node-init";

/**
 * 开始事件节点模型
 *
 * BPMN 规则：
 * - 不允许任何入线
 * - 必须且只能有一条出线
 */
export class StartEventModel extends CircleNodeModel implements PropertyMethod {
    static readonly type = NODE_TYPES.START_EVENT;

    getSchemas(): Property[] {
        return StartEventSchema;
    }

    constructor(data: LogicFlow.NodeConfig, graphModel: GraphModel) {
        super(data, graphModel);
        this.r = 26;
        this.resizable = false;

        // 开始事件：只出不进
        this.isAllowIncoming = false;
        this.isAllowOutgoing = true;

        // 直接在实例上设置连接规则（避免 LogicFlow 缓存绕过）
        this.applyConnectRules();
    }

    initNodeData(data: LogicFlow.NodeConfig) {
        super.initNodeData(data);
        initBpmnNodeData(this, data);
    }

    getNodeStyle() {
        return {
            stroke: "#333",
            strokeWidth: 1,
            fill: "#fff"
        };
    }

    /**
     * 应用 BPMN 行为规则到实例的 sourceRules / targetRules
     */
    private applyConnectRules(): void {
        const behavior = getNodeBehavior(this.type);
        if (!behavior) return;

        const { sourceRules, targetRules } = createConnectRules(behavior);
        this.sourceRules = sourceRules;
        this.targetRules = targetRules;
    }
}
