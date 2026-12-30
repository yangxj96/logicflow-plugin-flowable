import type LogicFlow from "@logicflow/core";
import { computed, ref } from "vue";
import { getProcessContext } from "../../features/context/process";
import { type ProcessModel } from "../../features/context/types";
import { type PickerType } from "../../features/schema/types";
import { type PropertyPanelState } from "./types";
import { createPickerRequestGuard, getPropertyTargetKey } from "./picker-request";
import type { FormInstance } from "element-plus";

/**
 * 初始化state
 * @param lf LogicFlow实例
 * @param pickers 使用方已实现的选择器类型
 */
export function usePropertyPanel(lf: LogicFlow, pickers: PickerType[]): PropertyPanelState {
    // 模式
    const mode = ref<"node" | "edge" | "process">("process");
    // 流程
    // 使用快照作为面板模型，导入 XML 后通过 process:change 事件刷新，
    // 避免直接修改 LogicFlow 上的原始上下文时无法触发 Vue 响应式更新。
    const process = ref<ProcessModel>({ ...getProcessContext(lf) });
    // 表单信息
    const formRef = ref<FormInstance>();
    // 图数据版本：节点增删改时递增，驱动依赖 graphModel 的派生选项刷新
    const graphVersion = ref(0);
    // 当前节点
    const currentNode = ref<LogicFlow.NodeData | undefined>(undefined);
    // 当前线
    const currentEdge = ref<LogicFlow.EdgeData | undefined>(undefined);
    // 面板是否已销毁
    const disposed = ref(false);

    const pickerGuard = createPickerRequestGuard({
        isDisposed: () => disposed.value,
        currentTargetKey: () => {
            const nodeId = mode.value === "node" ? currentNode.value?.id : undefined;
            const edgeId = mode.value === "edge" ? currentEdge.value?.id : undefined;
            return getPropertyTargetKey(mode.value, nodeId, edgeId).key;
        }
    });

    /**
     * 表单 key，用于在切换选中元素时强制重建表单
     */
    const formKey = computed(() => {
        if (mode.value === "process") return "form-process";
        if (mode.value === "node" && currentNode.value) {
            return `form-node-${currentNode.value.id}`;
        }
        if (mode.value === "edge" && currentEdge.value) {
            return `form-edge-${currentEdge.value.id}`;
        }
        return "form-empty";
    });

    return {
        lf,
        mode,
        process,
        formRef,
        graphVersion,
        currentNode,
        currentEdge,
        formKey,
        pickers,
        disposed,
        pickerGuard
    };
}
