import type LogicFlow from "@logicflow/core";
import type { PickerOption, PickerType } from "@yangxj96/logicflow-plugin-flowable";

export const PICKER_LABELS: Record<PickerType, string> = {
    form: "表单",
    user: "用户",
    group: "用户组",
    javaClass: "Java 类",
    process: "调用流程",
    activity: "宿主活动"
};

export const MOCK_PICKER_OPTIONS: Record<PickerType, PickerOption[]> = {
    form: [
        { value: "leave-form", label: "请假申请表" },
        { value: "expense-form", label: "报销申请单" },
        { value: "purchase-form", label: "采购申请单" }
    ],
    user: [
        { value: "zhangsan", label: "张三" },
        { value: "lisi", label: "李四" },
        { value: "wangwu", label: "王五" },
        { value: "zhaoliu", label: "赵六" }
    ],
    group: [
        { value: "dept-manager", label: "部门经理" },
        { value: "finance", label: "财务组" },
        { value: "hr", label: "人事组" },
        { value: "rd", label: "研发组" }
    ],
    javaClass: [
        { value: "com.example.LeaveDelegate", label: "LeaveDelegate" },
        { value: "com.example.ExpenseDelegate", label: "ExpenseDelegate" },
        { value: "com.example.AuditDelegate", label: "AuditDelegate" }
    ],
    process: [
        { value: "process-leave-demo", label: "请假流程演示" },
        { value: "process-purchase", label: "采购流程" },
        { value: "process-expense", label: "报销流程" }
    ],
    activity: []
};

interface PickerFieldSchema {
    field: string;
    component?: string;
    pickerType?: PickerType;
}

/**
 * 根据 Mock 选项回填图形中 Picker 字段的展示名称。
 *
 * BPMN XML 只保存编码值，导入后通过 `${field}Label` 让属性面板默认显示业务名称。
 */
export function syncMockPickerLabels(lf: LogicFlow): void {
    const elements = [...lf.graphModel.nodes, ...lf.graphModel.edges];

    for (const element of elements) {
        const data = element.getData();
        const properties = data.properties as
            { form?: Record<string, unknown>; schemas?: PickerFieldSchema[] } | undefined;
        const form = properties?.form;
        const schemas = properties?.schemas;
        if (!form || !schemas) continue;

        const nextForm: Record<string, unknown> = { ...form };
        let changed = false;

        for (const schema of schemas) {
            if (schema.component !== "picker" || !schema.pickerType || schema.pickerType === "activity") continue;

            const options = MOCK_PICKER_OPTIONS[schema.pickerType];
            const values = String(form[schema.field] ?? "")
                .split(",")
                .map(value => value.trim())
                .filter(Boolean);
            const labels = values.map(value => options.find(option => option.value === value)?.label ?? value);
            const labelField = `${schema.field}Label`;
            const nextLabel = labels.join(",");

            if (String(form[labelField] ?? "") !== nextLabel) {
                nextForm[labelField] = nextLabel;
                changed = true;
            }
        }

        if (changed) {
            lf.setProperties(String(data.id), { form: nextForm });
        }
    }
}
