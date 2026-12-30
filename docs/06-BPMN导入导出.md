# BPMN 导入导出

> 对应源码：`src/features/import/parser.ts`、`src/features/import/types.ts`、`src/features/export/builder.ts`、`src/features/export/types.ts` 和 `src/features/activity/index.ts`。回归用例见 `tests/bpmn-export-import.test.ts` 与 `tests/subprocess.test.ts`。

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
- 同一事件启用多个事件定义。
- 顺序流引用了不存在的节点。
- 网关 `default` 指向不存在或不是当前网关出线的边。
- 非嵌入式子流程节点包含子节点、子流程引用不存在的子节点、同一节点属于多个子流程或子流程循环嵌套。
- 顺序流两端位于不同容器（跨越子流程边界）。
- 边界事件与其宿主活动不在同一流程或同一子流程内。

`fromBpmnXml()` 在 `lf.render()` 抛错时返回 `success: false` 和错误消息，不修改原流程上下文。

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

1. 预处理 XML：引号感知地去除真实开始标签中的重复属性（跳过注释、CDATA、处理指令和 DOCTYPE），保留第一次出现的值。
2. 使用 `DOMParser` 解析 XML，检查 `parsererror`。
3. 校验根元素为 BPMN 命名空间或无命名空间的 `definitions`；查找第一个 BPMN 命名空间的 `process` 元素，没有节点时返回失败。
4. 读取 process 的 `id`、`name`、`isExecutable`（兼容 `false`/`0`、忽略大小写与空白）、`definitions.targetNamespace` 与 `<documentation>`，此时仅暂存，渲染成功后再提交流程上下文并发出 `process:change`。
5. 跳过外来命名空间元素；递归解析 `process` 直接节点和 `subProcess` 内部流程元素，先解析全部节点并建立原始 ID → 最终 ID 映射（缺失/重复 ID 会生成新 ID），子流程的直接子节点 ID 写入节点 `properties.children`；再解析顺序流并按映射修正 `sourceRef`/`targetRef`。
6. 重映射节点上的 `attachedToRef`、网关 `default`；对边界事件校验宿主（必填、存在、为活动节点）并输出 `console.warn` 告警，合法宿主回填 `attachedToRefLabel`。
7. 过滤引用未导入节点的悬空连线（输出 `console.warn`）；读取 BPMN DI 的 `BPMNShape` 和 `BPMNEdge`。
8. 有节点坐标时恢复位置，子流程同时恢复 DI 尺寸；没有任何 DI shape 时执行基础网格布局，子流程内部节点按容器网格递归排版。恢复连线 `pointsList` 并将首尾点对齐到 LogicFlow 实际锚点。
9. 调用 `lf.render({ nodes, edges })`（异常时返回失败结果），成功后提交流程上下文并返回结果。

导入会递归进入 `<subProcess>` 读取内部节点与顺序流，并把直接子节点 ID 写入父节点的 `properties.children`，渲染后由 DynamicGroup 建立容器归属关系。嵌套子流程（多级 `subProcess`）同样支持递归导入导出；但单个 `<definitions>` 仍只读取第一个 `<process>`，且不支持 Pool、Lane、Message Flow 等非当前元素。

## XML 标签兼容映射

| XML 标签                 | 画布类型                      | 说明                                     |
| ------------------------ | ----------------------------- | ---------------------------------------- |
| `startEvent`             | `bpmn:startEvent`             | 原生支持                                 |
| `endEvent`               | `bpmn:endEvent`               | 原生支持                                 |
| `intermediateCatchEvent` | `bpmn:intermediateCatchEvent` | 原生支持                                 |
| `intermediateThrowEvent` | `bpmn:intermediateThrowEvent` | 原生支持                                 |
| `boundaryEvent`          | `bpmn:boundaryEvent`          | 原生支持                                 |
| `subProcess`             | `bpmn:subProcess`             | 原生支持                                 |
| `expandedSubProcess`     | `bpmn:subProcess`             | 兼容旧/非标准类型                        |
| `callActivity`           | `bpmn:callActivity`           | 原生支持                                 |
| `userTask`               | `bpmn:userTask`               | 原生支持                                 |
| `serviceTask`            | `bpmn:serviceTask`            | 原生支持                                 |
| `scriptTask`             | `bpmn:scriptTask`             | 原生支持                                 |
| `receiveTask`            | `bpmn:receiveTask`            | 原生支持                                 |
| `manualTask`             | `bpmn:userTask`               | 导入兼容映射，重新导出会成为 userTask    |
| `businessRuleTask`       | `bpmn:serviceTask`            | 导入兼容映射，重新导出会成为 serviceTask |
| `exclusiveGateway`       | `bpmn:exclusiveGateway`       | 原生支持                                 |
| `parallelGateway`        | `bpmn:parallelGateway`        | 原生支持                                 |
| `inclusiveGateway`       | `bpmn:inclusiveGateway`       | 原生支持                                 |
| `sequenceFlow`           | `bpmn:sequenceFlow`           | 原生支持                                 |

命名空间前缀不影响标签识别，解析使用 `localName` 并结合 `namespaceURI` 校验：BPMN 流程元素、BPMN DI 元素和 DC/DI 子元素分别匹配对应命名空间，同时兼容无命名空间 XML；外来命名空间中的同名元素会被跳过。未知标签会被忽略，不会自动保留为自定义元素。

## 属性导入

导入器先根据目标类型 Schema 填充默认值，再读取 XML 覆盖：

- `inline` 字段从 XML 属性读取。
- `flowable:*` 字段优先通过 Flowable 命名空间读取，兼容直接带前缀的属性读取。
- `children` 字段读取对应子元素；`document` 映射到 `documentation`，`terminateAll` 映射到 `terminateEventDefinition`。
- 布尔型 `children` 字段（事件定义等）按“子元素是否存在”转换为字符串 `"true"` / `"false"`；含属性或嵌套内容的子元素原样保存在 `form.__rawChildren`（仅用于导出还原，不作为 BPMN 属性输出），避免定时时长、消息/信号引用等信息在往返中丢失。
- 顺序流复用同一套 Schema 读取逻辑，支持 `sourceRef`、`targetRef`、`conditionExpression`、`flowable:skipExpression`（兼容旧导出无前缀 `skipExpression`）和 `documentation`。
- 边界事件根据 `attachedToRef` 回填 `attachedToRefLabel`，避免面板显示原始 id；缺失/非法宿主导入时发出 `console.warn`。
- 节点和边的 `id`、`name` 最终以 XML 元素属性和生成的合法 ID 为准；无 `name` 的节点文本保持为空，不写入标签名占位。

缺失 ID 或重复 ID 时，使用 `BpmnIdGenerator` 生成 `node-` 或 `edge-` 前缀 ID，并按映射同步修正连线端点、边界宿主和网关默认流引用；连线只在 `sourceRef` 和 `targetRef` 都存在时导入。

## DI 坐标和自动布局

### 有 DI 坐标

`BPMNShape` 的 `dc:Bounds` 使用左上角坐标，LogicFlow 节点使用中心点坐标，因此导入时转换为：

```text
logicflow.x = bounds.x + bounds.width / 2
logicflow.y = bounds.y + bounds.height / 2
```

`BPMNEdge` 下至少有两个 `di:waypoint` 时恢复到 `edge.pointsList`；随后首尾点会替换为 LogicFlow 计算的真实锚点，避免箭头落入节点内部。部分节点缺少 shape 时，未定位节点按 `x = 300`、`y` 从 `100` 开始每次递增 `120` 兜底。

### 导出连线路径点

`BPMNEdge` 导出的 `di:waypoint` 按以下优先级生成：

1. 边模型的 `pointsList`（保留导入/编辑后的多段折线路径）；
2. 边数据的 `startPoint` / `endPoint`；
3. 兜底：源节点右侧中点 `(source.x + width / 2, source.y)` 到目标节点左侧中点 `(target.x - width / 2, target.y)`。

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
2. 直接读取 `lf.graphModel.nodes` / `edges` 的最新 `model.getData()` 数据，并收集边模型 `pointsList`。
3. 根据节点 `children`（兼容 `properties.children`）建立子流程容器层级，校验子节点存在、单一归属、循环嵌套，并把子节点 ID 随节点 ID 规范化一起映射。
4. 获取流程上下文并规范化流程 ID。
5. 规范化节点和边 ID（保证唯一、符合 XML NCName），建立旧节点 ID → 导出 ID、旧边 ID → 导出 ID 的映射。
6. 修正顺序流的 `sourceRef` / `targetRef` 引用，校验端点存在且两端位于同一容器；跨子流程边界的顺序流直接抛错。
7. 写出 BPMN、Flowable、BPMN DI、DI、DC 和 XSI 命名空间。
8. 使用 `ProcessSchema` 写出 process 属性和文档。
9. 按容器递归写出元素：顶层节点和连线写在 `process` 下，子流程子节点与内部连线写在其父 `<subProcess>` 内；边界事件校验宿主与 `attachedToRef` 容器一致性；网关 `default` 映射到规范化边 ID 并校验出线关系；校验同一事件最多一个事件定义。
10. 写出带 `sourceRef` / `targetRef` 的顺序流，并校验两端节点存在。
11. 写出 `BPMNDiagram`、`BPMNPlane`、`BPMNShape`、`Bounds` 和 `BPMNEdge`（包含嵌套子流程内部节点的 DI）。

## 属性导出规则

导出器会先按 Schema 创建完整默认 form，再用 `properties.form` 的非空用户值覆盖；`id` / `name` 最终以 LogicFlow 数据为准，保证旧画布或缺少部分字段的画布仍能导出。

`inline` 字段：

- 空值（`null` / `undefined` / `""`）跳过。
- `id` 和 `name` 是必要字段，非空时输出。
- `flowable:*` 字段输出为 `flowable:` 命名空间属性。
- 布尔属性的 `false` / `"false"` 默认跳过；但如果 Schema 中 `component === "boolean"` 且 `default === "true"`（如 `isExecutable`、`cancelActivity`、`flowable:exclusive`），必须显式输出 `"false"`，否则省略会被 BPMN 默认语义解释为 `true`。非布尔字段的字符串 `"false"` 正常输出。
- 流程 `isExecutable` 在缺失时按 `true` 处理，并兼容 boolean 与字符串形式。

`children` 字段：

- 空值、`false` 和布尔字段的 `"false"` 跳过；一个事件启用多个事件定义时抛错，中间抛出事件不提供定时事件定义。
- 导入时保存在 `form.__rawChildren` 的事件定义优先原样输出（保留定时时长、消息/信号引用等配置）；新创建的定义输出为空子元素，如 `<timerEventDefinition />`。
- `terminateAll` 输出为 `<terminateEventDefinition />`。
- `documentation` > 其他子元素：`document` 统一映射并优先输出为 `<documentation>`，位于脚本、表达式和事件定义之前，符合 BPMN BaseElement 顺序。
- `conditionExpression` 输出 `xsi:type="tFormalExpression"`。
- `script`、条件表达式和配置为 `cdata` 的内容使用 CDATA 包裹，内容中的 `]]>` 会拆分为 `]]]]><![CDATA[>`；非 CDATA 子元素执行 XML 转义。
- 所有属性值执行 XML 转义，避免 `&`、`<`、`>`、引号破坏结构。

## DI 导出注意点与已知限制

- 节点 Bounds 使用真实节点尺寸并转换为左上角坐标，与导入逻辑互逆；往返后节点中心不变。
- 子流程导入时保留 DI 中的 `width` / `height` 并写入 `properties.width/height`；没有 DI 尺寸的子流程会按子节点数量和尺寸自动扩展容器。
- 顺序流优先使用边模型 `pointsList` 导出多段 `di:waypoint`，其次使用 `startPoint/endPoint`，最后按源/目标节点左右中点兜底，不再固定输出右下角两点。
- 嵌套子流程的语义节点和顺序流嵌套写在父 `<subProcess>` 内，BPMN DI 仍在 `BPMNPlane` 下以扁平 `BPMNShape` / `BPMNEdge` 引用各元素 ID。
- 插件当前不导出泳道、池边界和 Message Flow；但嵌入式子流程（包括多级嵌套）内部的节点和顺序流已支持导入导出。

## 往返验证建议

对新增或修改的 Schema/元素，至少验证：

1. 新建画布 → 编辑属性 → 导出 XML。
2. 导出 XML → 导入新 LogicFlow 实例。
3. 比较流程 ID、名称、节点/边数量、sourceRef/targetRef、attachedToRef 和关键 Flowable 属性。
4. 检查 `isExecutable`、`cancelActivity`、`flowable:exclusive` 等默认 `true` 的布尔属性在设为 `false` 后仍正确输出。
5. 检查事件定义等 `children` 布尔字段的开关状态、内部 XML 配置与互斥约束。
6. 检查脚本、条件、文档中的 XML 特殊字符与 `]]>`。
7. 检查流程级 `category`/`documentation`、顺序流 `flowable:skipExpression`/文档、无名节点、网关 `default` 与边 ID 规范化。
8. 检查旧 ID、重复/缺失 ID 映射、重复属性与命名空间过滤、缺失 DI、悬空边、实际节点尺寸和兼容映射场景。
9. 检查嵌套子流程的容器成员、内部节点/连线导出位置、子流程 DI 尺寸恢复、自动布局、跨容器连线与循环嵌套报错。
9. 执行 `pnpm test` 运行回归测试，最后交给 Flowable 后端执行真实部署校验。
