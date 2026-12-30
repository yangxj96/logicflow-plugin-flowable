<script setup lang="ts">
import { ElButton, ElDialog, ElInput, ElMessage } from "element-plus";

const visible = defineModel<boolean>({ default: false });
const props = defineProps<{
    xml: string;
    filename: string;
}>();

async function copyXml() {
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(props.xml);
        } else {
            throw new Error("clipboard unavailable");
        }
        ElMessage.success("XML 已复制");
    } catch {
        try {
            const textarea = document.createElement("textarea");
            textarea.value = props.xml;
            textarea.style.position = "fixed";
            textarea.style.opacity = "0";
            document.body.appendChild(textarea);
            textarea.focus();
            textarea.select();
            textarea.setSelectionRange(0, textarea.value.length);
            const copied = document.execCommand("copy");
            document.body.removeChild(textarea);
            if (!copied) throw new Error("copy failed");
            ElMessage.success("XML 已复制");
        } catch {
            const textarea = document.querySelector<HTMLTextAreaElement>(".export-xml-output textarea");
            textarea?.focus();
            textarea?.select();
            ElMessage.error("复制失败，已选中文本，请按 Ctrl+C 复制");
        }
    }
}

function downloadXml() {
    const blob = new Blob([props.xml], { type: "application/xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = props.filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    ElMessage.success(`已下载 ${props.filename}`);
}
</script>

<template>
    <ElDialog v-model="visible" title="导出 BPMN XML" width="min(760px, 92vw)" top="5vh" append-to-body>
        <ElInput :model-value="props.xml" type="textarea" :rows="20" readonly class="export-xml-output" />
        <template #footer>
            <ElButton @click="copyXml">复制 XML</ElButton>
            <ElButton type="primary" @click="downloadXml">下载 {{ props.filename }}</ElButton>
        </template>
    </ElDialog>
</template>

<style scoped>
.export-xml-output :deep(textarea) {
    font-family: Consolas, "Courier New", monospace;
    font-size: 12px;
    line-height: 1.5;
}
</style>
