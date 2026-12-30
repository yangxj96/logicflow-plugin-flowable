# BPMN 元素与节点模型

> 当前实际注册清单来自 `src/core/constants.ts`、`src/elements/index.ts` 和 `src/panel/dnd/index.ts`。导入兼容标签另见 [06-BPMN导入导出](./06-BPMN导入导出.md)。

## 实际注册矩阵

| 分类   | 中文名称     | LogicFlow 类型                | 基类与特点                                                                    |
| ------ | ------------ | ----------------------------- | ----------------------------------------------------------------------------- |
| 事件   | 开始事件     | `bpmn:startEvent`             | `CircleNodeModel`，只出不进，`r = 26`（52×52）                                |
| 事件   | 结束事件     | `bpmn:endEvent`               | `CircleNodeModel`，只进不出，`r = 26`（52×52）                                |
| 事件   | 中间捕获事件 | `bpmn:intermediateCatchEvent` | `CircleNodeModel`，可进可出，`r = 26`                                         |
| 事件   | 中间抛出事件 | `bpmn:intermediateThrowEvent` | `CircleNodeModel`，可进可出，`r = 26`                                         |
| 事件   | 边界事件     | `bpmn:boundaryEvent`          | `CircleNodeModel`，只出不进，`r = 22`（44×44），通过 `attachedToRef` 归属活动 |
| 任务   | 接收任务     | `bpmn:receiveTask`            | `TaskBaseModel`，120×70                                                       |
| 任务   | 脚本任务     | `bpmn:scriptTask`             | `TaskBaseModel`，120×70                                                       |
| 任务   | 服务任务     | `bpmn:serviceTask`            | `TaskBaseModel`，120×70                                                       |
| 任务   | 用户任务     | `bpmn:userTask`               | `TaskBaseModel`，120×70                                                       |
| 网关   | 排他网关     | `bpmn:exclusiveGateway`       | `GatewayBaseModel`，菱形 + X，`properties.rx/ry = 24`                         |
| 网关   | 包容网关     | `bpmn:inclusiveGateway`       | `GatewayBaseModel`，菱形 + 圆                                                 |
| 网关   | 并行网关     | `bpmn:parallelGateway`        | `GatewayBaseModel`，菱形 + 加号                                               |
| 子流程 | 嵌入式子流程 | `bpmn:subProcess`             | `DynamicGroupNodeModel`，200×160，可缩放容器                                  |
| 子流程 | 调用活动     | `bpmn:callActivity`           | 矩形调用节点，120×70，圆角 8                                                  |
| 连线   | 顺序流       | `bpmn:sequenceFlow`           | 默认边类型                                                                    |

总计为 5 个事件、4 个任务、3 个网关、2 个子流程/调用活动和 1 个顺序流。当前没有原生注册手工任务、业务规则任务、事件网关、Pool、Lane 或 Message Flow。

## 任务节点

`TaskBaseModel` 统一设置宽 120、高 70、圆角 8、不可缩放，并从 `NODE_BEHAVIORS` 应用入线/出线规则。`TaskBaseView` 将任务节点绘制为带类型头部的卡片：

- 头部显示节点类型文本和节点图标。
- 正文优先显示 `properties.form.name`，其次显示 `properties.name`，最后使用 LogicFlow `text.value`。
- 修改属性面板的 `name` 会立即调用 `lf.updateText()`，因此画布标题和 XML 名称保持同步。

## 网关节点

`GatewayBaseModel` 继承 `DiamondNodeModel`，关闭缩放，并在 `initNodeData` 中设置 `properties.rx = 24`、`properties.ry = 24`；`GatewayBaseView` 按选中状态绘制蓝色菱形和子类内部符号，并保留默认节点文本显示（网关名称可见）。网关的条件和默认路径字段属于 Schema/导出层，而不是单独的网关运行时引擎。

## 子流程容器

`SubProcessModel` 继承 `DynamicGroupNodeModel`，默认宽 200、高 160，可缩放并允许容纳子节点；构造时会同步 `width/height`、`expandWidth/expandHeight` 与 `properties.width/height`，折叠/展开后尺寸保持一致。插件初始化 `DynamicGroup` 扩展时将 `cascadeDeleteChildren` 设为 `false`，并由子流程模型恢复缩放手柄和锚点样式。

子流程容器支持以下使用方式：

- 将任务、事件、网关等节点拖入容器内部后自动成为其子节点；拖动容器时子节点一起移动，缩小时不会小于子节点占用范围。
- 折叠容器时隐藏内部节点和内部连线，并自动生成折叠态虚拟边；展开后恢复。
- 删除容器时保留子节点并解除归属（由 `cascadeDeleteChildren = false` 保证）。
- 支持嵌套子流程（子流程内再放入子流程），导入导出按容器层级递归处理；同一节点只能属于一个容器，且不允许循环嵌套。
- 子流程内部节点的顺序流必须连接同一容器内的节点，边界事件必须与宿主活动位于同一流程或同一子流程内，导出时会校验并报错。

`SubProcessView` 在折叠状态隐藏缩放控件。`expandedSubProcess` 不是独立模型，导入时映射为 `bpmn:subProcess`。

## DND 面板分组

`DND_ITEMS` 的用户可拖拽清单为：

| 分组   | 条目                                 |
| ------ | ------------------------------------ |
| 事件   | 开始、结束、中间捕获、中间抛出、边界 |
| 任务   | 接收、脚本、服务、用户               |
| 网关   | 排他、包容、并行                     |
| 子流程 | 嵌入式子流程、调用活动               |

拖拽时文本作为 LogicFlow 节点文本初始值，元素 Model 初始化时根据 Schema 建立 `properties.form` 与 `properties.schemas`；节点加入画布后属性面板也会调用 `ensureAndSyncForm()` 补齐缺失字段。

## 事件节点与边界事件

- 开始事件允许出线、禁止入线；结束事件允许入线、禁止出线。
- 中间捕获/抛出事件允许入线和出线。
- 边界事件允许出线、禁止入线；它不通过连线挂到宿主，而是通过属性 `attachedToRef` 指向宿主活动。
- 可挂载边界事件的活动类型由 `src/features/activity/index.ts` 统一维护：任务（接收、脚本、服务、用户）、嵌入式子流程和调用活动。开始/结束事件、网关和其他边界事件不能作为宿主。
- 边界事件导出的 DI 尺寸为 44×44，结束事件为 52×52；尺寸来自 LogicFlow 的 `properties.width/height`，不会再回退为任务的 120×70。

## ID 和显示名称

默认 ID 使用 `process-`、`node-` 和 `edge-` 前缀加 UUID，保证符合 XML NCName 且不会以数字开头。宿主也可以提供 LogicFlow `idGenerator`（Spectra 使用 `crypto.randomUUID()`：顺序流前缀为 `edge`，其他节点前缀为 `node`）。

导出时会再次规范化旧画布 ID 并保证同一文档内唯一，同时同步修正以下节点引用：

- 顺序流的 `sourceRef` / `targetRef`。
- 边界事件的 `attachedToRef`。

不要把显示名称当成稳定 ID；流程 Key、用户 ID、表单编码等业务引用应存入对应 BPMN 属性字段。
