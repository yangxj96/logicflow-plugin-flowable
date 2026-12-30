# BPMN 导入导出

> 对应源码：`src/features/import/parser.ts`、`src/features/import/types.ts`、`src/features/export/builder.ts`、`src/features/export/types.ts` 和 `src/features/activity/index.ts`。回归用例见 `tests/bpmn-export-import.test.ts`。

## 公共 API

```typescript
let xml: string;
try {
  xml = Flowable.toBpmnXml(lf);
} catch (error) {
  // 边界事件宿主校验失败等错误会抛出中文消息
  console.error(error instanceof Error ? error.message : error);
}

const result = Flowable.fromBpmnXml(xml, lf);
```

`toBpmnXml()` 返回 XML 字符串，在以下情况会抛出错误而不是输出非法 BPMN：

- 边界事件缺少 `attachedToRef`。
- `attachedToRef` 指向的节点不存在。
- `attachedToRef` 指向的节点不是活动节点（任务、嵌入式子流程或调用活动）。

`fromBpmnXml()` 会直接把解析结果渲染到传入的 LogicFlow 实例，并返回：

```typescript
interface ImportResult {
  success: boolean;
  message: string;
  processName?: string;
  nodes?: LogicFlow.NodeConfig[];
  edges?: LogicFlow.EdgeConfig[];
}
```

导入接口使用浏览器 `DOMParser`，应在浏览器环境调用；它不是服务端 XML 校验器，也不会替代 Flowable 部署校验。

## 导入处理流程

`fromBpmnXml()` 按以下顺序处理：

1. 预处理 XML 开始标签，去除重复属性并保留第一次出现的值。
2. 使用 `DOMParser` 解析 XML，检查 `parsererror`。
3. 检查根元素的 localName 是否为 `definitions`。
4. 查找第一个 `process` 元素；没有 process 或没有任何节点时返回失败。
5. 读取 process 的 `id`、`name` 和 `isExecutable`（`isExecutable !== "false"`），写入流程上下文并发出 `process:change`。
6. 遍历 process 的直接子元素，按 XML 标签解析节点或顺序流。
7. 为边界事件按宿主节点 id 回填 `attachedToRefLabel`（宿主显示名称）。
8. 读取 BPMN DI 的 `BPMNShape` 和 `BPMNEdge`。
9. 有节点坐标时恢复位置，没有任何 DI shape 时执行基础网格布局。
10. 恢复连线 `pointsList`，再将首尾点对齐到 LogicFlow 实际锚点。
11. 调用 `lf.render({ nodes, edges })`，返回成功结果。

导入只遍历 process 的直接子元素；复杂嵌套子流程中的内部 BPMN 元素不会被递归转换为独立画布节点，使用前需确认业务 XML 结构。

## XML 标签兼容映射

| XML 标签 | 画布类型 | 说明 |
|---|---|---|
| `startEvent` | `bpmn:startEvent` | 原生支持 |
| `endEvent` | `bpmn:endEvent` | 原生支持 |
| `intermediateCatchEvent` | `bpmn:intermediateCatchEvent` | 原生支持 |
| `intermediateThrowEvent` | `bpmn:intermediateThrowEvent` | 原生支持 |
| `boundaryEvent` | `bpmn:boundaryEvent` | 原生支持 |
| `subProcess` | `bpmn:subProcess` | 原生支持 |
| `expandedSubProcess` | `bpmn:subProcess` | 兼容旧/非标准类型 |
| `callActivity` | `bpmn:callActivity` | 原生支持 |
| `userTask` | `bpmn:userTask` | 原生支持 |
| `serviceTask` | `bpmn:serviceTask` | 原生支持 |
| `scriptTask` | `bpmn:scriptTask` | 原生支持 |
| `receiveTask` | `bpmn:receiveTask` | 原生支持 |
| `manualTask` | `bpmn:userTask` | 导入兼容映射，重新导出会成为 userTask |
| `businessRuleTask` | `bpmn:serviceTask` | 导入兼容映射，重新导出会成为 serviceTask |
| `exclusiveGateway` | `bpmn:exclusiveGateway` | 原生支持 |
| `parallelGateway` | `bpmn:parallelGateway` | 原生支持 |
| `inclusiveGateway` | `bpmn:inclusiveGateway` | 原生支持 |
| `sequenceFlow` | `bpmn:sequenceFlow` | 原生支持 |

命名空间前缀不影响标签识别，解析使用 `localName`。未知标签会被忽略，不会自动保留为自定义元素。

## 属性导入

导入器先根据目标类型 Schema 填充默认值，再读取 XML 覆盖：

- `inline` 字段从 XML 属性读取。
- `flowable:*` 字段优先通过 Flowable 命名空间读取，兼容直接带前缀的属性读取。
- `children` 字段读取对应子元素；`document` 映射到 `documentation`，`terminateAll` 映射到 `terminateEventDefinition`。
- 布尔型 `children` 字段（事件定义等）按“子元素是否存在”转换为字符串 `"true"` / `"false"`；非布尔字段保存子元素的 `textContent`。
- 顺序流额外读取 `sourceRef`、`targetRef` 和 `conditionExpression`。
- 边界事件根据 `attachedToRef` 回填 `attachedToRefLabel`，避免面板显示原始 id。
- 节点和边的 `id`、`name` 最终以 XML 元素属性和生成的合法 ID 为准。

缺失 ID 或重复 ID 时，使用 `BpmnIdGenerator` 生成 `node-` 或 `edge-` 前缀 ID；连线只在 `sourceRef` 和 `targetRef` 都存在时导入。

## DI 坐标和自动布局

### 有 DI 坐标

`BPMNShape` 的 `dc:Bounds` 使用左上角坐标，LogicFlow 节点使用中心点坐标，因此导入时转换为：

```text
logicflow.x = bounds.x + bounds.width / 2
logicflow.y = bounds.y + bounds.height / 2
```

`BPMNEdge` 下至少有两个 `di:waypoint` 时恢复到 `edge.pointsList`；随后首尾点会替换为 LogicFlow 计算的真实锚点，避免箭头落入节点内部。部分节点缺少 shape 时，未定位节点按 `x = 300`、`y` 从 `100` 开始每次递增 `120` 兜底。

### 没有 DI 坐标

基础布局把开始事件放在顶部、结束事件放在底部，其余节点按 4 列网格排列，列间距 200、行间距 120。它只用于让导入结果可见，不是流程拓扑布局算法。

### 导出坐标和尺寸

导出时为每个节点写出 `dc:Bounds`：

```text
width  = 节点实际宽度
height = 节点实际高度
bounds.x = round(node.x - width / 2)
bounds.y = round(node.y - height / 2)
```

尺寸通过 `getNodeSize()` 读取：优先 `properties.width` / `properties.height`（LogicFlow `getData()` 写入的真实尺寸），其次兼容顶层 `width` / `height`，最后回退 `120 × 70`。因此结束事件导出为 52×52、边界事件导出为 44×44、任务导出为 120×70，不再全部回退成 120×70。

## 导出处理流程

`toBpmnXml()` 的处理顺序：

1. 调用插件 `flush()`，同步属性面板的防抖编辑。
2. 直接读取 `lf.graphModel.nodes` / `edges` 的最新 `model.getData()` 数据。
3. 获取流程上下文并规范化流程 ID。
4. 规范化节点和边 ID（保证唯一、符合 XML NCName），建立旧节点 ID 到导出 ID 的映射。
5. 修正顺序流的 `sourceRef` / `targetRef` 引用。
6. 写出 BPMN、Flowable、BPMN DI、DI、DC 和 XSI 命名空间。
7. 使用 `ProcessSchema` 写出 process 属性和文档。
8. 按元素类型找到 XML 标签和 Schema，写出节点；边界事件在此阶段同步并校验 `attachedToRef`。
9. 写出带 `sourceRef` / `targetRef` 的顺序流。
10. 写出 `BPMNDiagram`、`BPMNPlane`、`BPMNShape`、`Bounds` 和 `BPMNEdge`。

## 属性导出规则

导出器会先按 Schema 创建完整默认 form，再用 `properties.form` 的非空用户值覆盖；`id` / `name` 最终以 LogicFlow 数据为准，保证旧画布或缺少部分字段的画布仍能导出。

`inline` 字段：

- 空值（`null` / `undefined` / `""`）跳过。
- `id` 和 `name` 是必要字段，非空时输出。
- `flowable:*` 字段输出为 `flowable:` 命名空间属性。
- 布尔属性的 `false` / `"false"` 默认跳过；但如果 Schema 中 `component === "boolean"` 且 `default === "true"`（如 `isExecutable`、`cancelActivity`），必须显式输出 `"false"`，否则省略会被 BPMN 默认语义解释为 `true`。
- 流程 `isExecutable` 在缺失时按 `true` 处理，并兼容 boolean 与字符串形式。

`children` 字段：

- 空值、`false` 和布尔字段的 `"false"` 跳过。
- 定时、消息、信号和错误事件定义输出为空子元素，如 `<timerEventDefinition />`。
- `terminateAll` 输出为 `<terminateEventDefinition />`。
- `conditionExpression` 输出 `xsi:type="tFormalExpression"`。
- `script`、条件表达式和配置为 `cdata` 的内容使用 CDATA 包裹；非 CDATA 子元素执行 XML 转义。
- `document` 映射并输出为 `<documentation>`；字符串内容为 `"false"` 的非布尔字段照常输出。
- 所有属性值执行 XML 转义，避免 `&`、`<`、`>`、引号破坏结构。

## DI 导出注意点与已知限制

- 节点 Bounds 使用真实节点尺寸并转换为左上角坐标，与导入逻辑互逆；往返后节点中心不变。
- 顺序流 BPMN DI 目前只写两个 `di:waypoint`，坐标按源/目标节点 `x + width / 2`、`y + height / 2` 计算（右下角点），不生成多段折线。导入时首尾点会被 LogicFlow 实际锚点覆盖，因此往返位置正常；在第三方 BPMN 工具查看导出连线路径时可能偏向节点右下角，属于当前已知限制。
- 插件当前不导出泳道、池边界或复杂折线布局。

## 往返验证建议

对新增或修改的 Schema/元素，至少验证：

1. 新建画布 → 编辑属性 → 导出 XML。
2. 导出 XML → 导入新 LogicFlow 实例。
3. 比较流程 ID、名称、节点/边数量、sourceRef/targetRef、attachedToRef 和关键 Flowable 属性。
4. 检查 `isExecutable`、`cancelActivity` 等默认 `true` 的布尔属性在设为 `false` 后仍正确输出。
5. 检查事件定义等 `children` 布尔字段的开关状态导入导出往返。
6. 检查脚本、条件、文档中的 XML 特殊字符。
7. 检查旧 ID、节点 id 规范化、重复属性、缺失 DI、实际节点尺寸和兼容映射场景。
8. 执行 `pnpm test` 运行回归测试，最后交给 Flowable 后端执行真实部署校验。
