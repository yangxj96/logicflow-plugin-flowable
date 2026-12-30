import type { LogicFlow } from "@logicflow/core";
import { type ProcessModel } from "../../features/context/types";
import { type PickerType, type Property } from "../../features/schema/types";
import { type App, type ComputedRef, type Ref, type VNode } from "vue";
import { type FormInstance } from "element-plus";
import { type PickerRequestGuard } from "./picker-request";
import { type FormSyncController } from "./form-sync";

/**
 * 初始化数据
 */
export interface PropertyPanelOptions {
    lf: LogicFlow;
    container: HTMLElement;
    pickers?: PickerType[];
}

/**
 * 属性面板state
 */
export interface PropertyPanelState {
    /**
     * LogicFlow实例
     */
    lf: LogicFlow;
    /**
     * 当前模式
     */
    mode: Ref<"node" | "edge" | "process">;
    /**
     * 流程属性
     */
    process: Ref<ProcessModel>;
    /**
     * 表单实例
     */
    formRef: Ref<FormInstance | undefined>;
    /**
     * 图数据版本号，节点增删改时递增
     */
    graphVersion: Ref<number>;
    /**
     * 当前选中节点
     */
    currentNode: Ref<LogicFlow.NodeData | undefined>;
    /**
     * 当前选中线
     */
    currentEdge: Ref<LogicFlow.EdgeData | undefined>;
    /**
     * 表单唯一 key，切换选中元素时变化以强制重建表单
     */
    formKey: ComputedRef<string>;
    /**
     * 使用方已实现的选择器类型
     */
    pickers: PickerType[];
    /**
     * 面板是否已销毁
     */
    disposed: Ref<boolean>;
    /**
     * Picker 请求守卫
     */
    pickerGuard: PickerRequestGuard;
}

/**
 * 属性面板控制器
 */
export interface PropertyPanelControl {
    /**
     * 立即写入待处理表单
     */
    flush: () => void;

    /**
     * 释放事件、Picker 和定时器
     */
    dispose: () => void;
}

/**
 * 属性事件配置
 */
export interface PropertyEventOptions {
    lf: LogicFlow;
    app: App;
    state: PropertyPanelState;
    syncForm: FormSyncController;
}

/**
 * 属性渲染上下文
 */
export type PropertyRendererContext = {
    /**
     * 属性
     */
    property: Property;
    /**
     * 值
     */
    value: unknown;
};

/**
 * 属性渲染器
 */
export type PropertyRenderer = (ctx: PropertyRendererContext) => () => VNode;
