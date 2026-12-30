<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ElButton, ElDialog, ElOption, ElSelect, ElTag } from "element-plus";
import type { PickerRequestPayload } from "@yangxj96/logicflow-plugin-flowable";
import { MOCK_PICKER_OPTIONS, PICKER_LABELS } from "../mock-pickers";

const visible = defineModel<boolean>({ default: false });
const props = defineProps<{ payload: PickerRequestPayload | null }>();

const selected = ref<string[]>([]);
let settled = false;

const title = computed(() => {
    const type = props.payload?.pickerType;
    return type ? `选择${PICKER_LABELS[type]}` : "选择";
});

const multiple = computed(() => Boolean(props.payload?.multiple));

const options = computed(() => {
    const type = props.payload?.pickerType;
    const base = type ? MOCK_PICKER_OPTIONS[type] : [];
    const extra = selected.value
        .filter(value => value && !base.some(option => option.value === value))
        .map(value => ({ value, label: value }));
    return [...base, ...extra];
});

const selectValue = computed<string | string[]>({
    get: () => (multiple.value ? selected.value : (selected.value[0] ?? "")),
    set: value => {
        selected.value = Array.isArray(value) ? value : value ? [value] : [];
    }
});

watch(
    () => props.payload,
    (payload, previous) => {
        if (!settled && previous) previous.cancel();
        settled = false;
        selected.value = payload
            ? payload.currentValue
                  .split(",")
                  .map(value => value.trim())
                  .filter(Boolean)
            : [];
    },
    { immediate: true }
);

function cancelPending() {
    if (!settled && props.payload) {
        settled = true;
        props.payload.cancel();
    }
}

watch(visible, value => {
    if (!value) cancelPending();
});

function handleCancel() {
    cancelPending();
    visible.value = false;
}

function handleConfirm() {
    const payload = props.payload;
    if (!payload || settled) return;

    const values = selected.value.filter(Boolean);
    const labelMap = new Map(options.value.map(option => [option.value, option.label]));
    const labels = values.map(value => labelMap.get(value) ?? value);

    settled = true;
    payload.resolve(values.join(","), labels.join(","));
    visible.value = false;
}
</script>

<template>
    <ElDialog v-model="visible" :title="title" width="min(460px, 92vw)" append-to-body>
        <div v-if="props.payload" class="mock-picker-meta">
            <ElTag size="small">{{ props.payload.pickerType }}</ElTag>
            <span>字段：{{ props.payload.field }}</span>
            <span v-if="multiple">多选</span>
        </div>
        <ElSelect
            v-model="selectValue"
            :multiple="multiple"
            filterable
            clearable
            placeholder="请选择示例数据"
            style="width: 100%">
            <ElOption v-for="option in options" :key="option.value" :label="option.label" :value="option.value" />
        </ElSelect>
        <template #footer>
            <ElButton @click="handleCancel">取消</ElButton>
            <ElButton type="primary" @click="handleConfirm">确定</ElButton>
        </template>
    </ElDialog>
</template>

<style scoped>
.mock-picker-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-bottom: 12px;
    color: #606266;
    font-size: 12px;
}
</style>
