<script setup lang="ts">
import LogicFlow from "@logicflow/core";
import { Control, SelectionSelect } from "@logicflow/extension";
import "@logicflow/extension/dist/index.css";
import { onBeforeUnmount, onMounted, ref, useTemplateRef } from "vue";
import Flowable, { type PickerRequestPayload } from "@yangxj96/logicflow-plugin-flowable";
import { ElButton, ElMessage, ElMessageBox, ElOption, ElSelect } from "element-plus";
import ExportXmlDialog from "./components/ExportXmlDialog.vue";
import MockPickerDialog from "./components/MockPickerDialog.vue";
import { syncMockPickerLabels } from "./mock-pickers";
import { SAMPLE_FLOWS } from "./samples";

const dndPanel = useTemplateRef<HTMLDivElement>("dndPanel");
const canvas = useTemplateRef<HTMLDivElement>("canvas");
const propertyPanel = useTemplateRef<HTMLDivElement>("propertyPanel");
const fileInput = useTemplateRef<HTMLInputElement>("fileInput");

const sampleKey = ref("");
const exportVisible = ref(false);
const exportXml = ref("");
const exportFilename = ref("process.bpmn20.xml");
const pickerVisible = ref(false);
const pickerPayload = ref<PickerRequestPayload | null>(null);
const nodeCount = ref(0);
const edgeCount = ref(0);

let lf: LogicFlow | undefined;

onBeforeUnmount(() => {
    lf?.destroy();
    lf = undefined;
});

function refreshStats() {
    if (!lf) return;
    nodeCount.value = lf.graphModel.nodes.length;
    edgeCount.value = lf.graphModel.edges.length;
}

function fitCanvas() {
    window.requestAnimationFrame(() => lf?.fitView());
}

function showExportError(message: string) {
    ElMessageBox.alert(message, "导出错误", {
        confirmButtonText: "确定",
        type: "error"
    });
}

function importXml(xml: string, showSuccessMessage = true): boolean {
    if (!lf) return false;

    try {
        const result = Flowable.fromBpmnXml(xml, lf);
        if (!result.success) {
            ElMessageBox.alert(result.message || "导入失败", "导入错误", {
                confirmButtonText: "确定",
                type: "error"
            });
            return false;
        }
        syncMockPickerLabels(lf);
        if (showSuccessMessage) {
            ElMessage.success(result.message || "导入成功");
        }
        fitCanvas();
        refreshStats();
        return true;
    } catch (error) {
        ElMessageBox.alert(error instanceof Error ? error.message : "导入失败", "导入错误", {
            confirmButtonText: "确定",
            type: "error"
        });
        return false;
    }
}

function handleLoadSample(key: string) {
    const sample = SAMPLE_FLOWS.find(item => item.key === key);
    sampleKey.value = "";
    if (!sample) return;
    importXml(sample.xml);
}

function handleImportClick() {
    fileInput.value?.click();
}

async function handleFileChange(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;

    try {
        const xml = await file.text();
        importXml(xml);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        ElMessageBox.alert(`读取文件失败: ${message}`, "文件错误", {
            confirmButtonText: "确定",
            type: "error"
        });
    }
}

function handleExport() {
    if (!lf) return;
    try {
        const xml = Flowable.toBpmnXml(lf);
        const processId = xml.match(/<process[^>]*\bid="([^"]+)"/)?.[1];
        exportXml.value = xml;
        exportFilename.value = `${processId || "process"}.bpmn20.xml`;
        exportVisible.value = true;
    } catch (error) {
        showExportError(error instanceof Error ? error.message : "导出失败");
    }
}

function handleFitView() {
    fitCanvas();
}

function handleClear() {
    if (!lf) return;
    lf.render({});
    refreshStats();
    ElMessage.success("画布已清空");
}

onMounted(() => {
    const instance = new LogicFlow({
        container: canvas.value!,
        grid: true,
        history: true,
        plugins: [Control, SelectionSelect, Flowable.Plugin],
        pluginsOptions: {
            selectionSelect: {
                exclusiveMode: false
            },
            flowable: {
                panel: {
                    dnd: dndPanel.value,
                    property: propertyPanel.value
                },
                pickers: ["form", "user", "group", "javaClass", "process"]
            }
        }
    });
    lf = instance;

    for (const event of [
        "node:add",
        "node:dnd-add",
        "node:delete",
        "edge:add",
        "edge:delete",
        "graph:rendered"
    ] as const) {
        instance.on(event, refreshStats);
    }

    instance.on("property:picker", (payload: PickerRequestPayload) => {
        pickerPayload.value = payload;
        pickerVisible.value = true;
    });

    instance.render({});

    const initialSample = SAMPLE_FLOWS[0];
    if (initialSample) {
        importXml(initialSample.xml, false);
    }
});
</script>

<template>
    <div class="flowable-example">
        <aside ref="dndPanel" class="dnd-panel" />
        <main class="canvas-panel">
            <div class="demo-toolbar">
                <ElSelect
                    v-model="sampleKey"
                    placeholder="加载示例流程"
                    size="small"
                    style="width: 170px"
                    @change="handleLoadSample">
                    <ElOption
                        v-for="sample in SAMPLE_FLOWS"
                        :key="sample.key"
                        :label="sample.label"
                        :value="sample.key" />
                </ElSelect>
                <ElButton size="small" @click="handleImportClick">导入 XML</ElButton>
                <ElButton size="small" @click="handleExport">导出 XML</ElButton>
                <ElButton size="small" @click="handleFitView">适应画布</ElButton>
                <ElButton size="small" @click="handleClear">清空画布</ElButton>
                <span class="demo-status">节点 {{ nodeCount }} / 连线 {{ edgeCount }}</span>
            </div>
            <div ref="canvas" class="canvas-graph" />
        </main>
        <aside ref="propertyPanel" class="property-panel" />
        <input ref="fileInput" hidden type="file" accept=".xml,.bpmn,.bpmn20.xml" @change="handleFileChange" />
        <ExportXmlDialog v-model="exportVisible" :xml="exportXml" :filename="exportFilename" />
        <MockPickerDialog v-model="pickerVisible" :payload="pickerPayload" />
    </div>
</template>

<style>
html,
body,
#app {
    height: 100%;
    margin: 0;
}

.flowable-example {
    display: grid;
    grid-template-columns: clamp(220px, 16vw, 280px) minmax(0, 1fr) clamp(280px, 22vw, 340px);
    width: 100%;
    height: 100%;
    min-height: 0;
    overflow: hidden;
}

.flowable-example > * {
    min-width: 0;
    min-height: 0;
    overflow: hidden;
}

.canvas-panel {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    background: #fff;
}

.demo-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    border-bottom: 1px solid #e4e7ed;
    background: #fff;
}

.demo-status {
    margin-left: auto;
    color: #909399;
    font-size: 12px;
    white-space: nowrap;
}

.canvas-graph {
    position: relative;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
}

@media (max-width: 900px) {
    .flowable-example {
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: minmax(0, 1fr) 150px 220px;
        grid-template-areas:
            "canvas"
            "dnd"
            "property";
    }

    .canvas-panel {
        grid-area: canvas;
    }

    .dnd-panel {
        grid-area: dnd;
    }

    .property-panel {
        grid-area: property;
    }

    .demo-status {
        display: none;
    }
}
</style>
