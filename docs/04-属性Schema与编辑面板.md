# 属性 Schema 与编辑面板

> 对应源码：`src/features/schema/`、`src/panel/property/`、`src/features/activity/` 和 `src/core/domain-types.ts`。

## Schema 模型

每个属性由 `Property` 描述：

| 字段                            | 说明                                                                                         |
| ------------------------------- | -------------------------------------------------------------------------------------------- |
| `field`                         | LogicFlow form 字段名，也是导出时的 BPMN 属性或子元素名                                      |
| `label`                         | 面板展示名称                                                                                 |
| `default`                       | 新节点或缺失字段的默认值，当前以字符串保存                                                   |
| `type`                          | `inline` 输出为 BPMN 属性，`children` 输出为 XML 子元素                                      |
| `component`                     | `string`、`textarea`、`number`、`boolean`、`select`、`expression` 或 `picker`                |
| `rules`                         | 必填、长度、正则和提示定义，面板映射为 Element Plus 表单规则                                 |
| `options`                       | `select` 的选项                                                                              |
| `cdata`                         | 脚本和表达式等内容是否使用 CDATA                                                             |
| `pickerType` / `pickerMultiple` | Picker 类型及单多选设置                                                                      |
| `readonly`                      | 只读展示字段（输入框禁用且不可清空），用于 `id`、`sourceRef`、`targetRef` 等由模型决定的字段 |

Schema 注册表 `getSchemaByType(type)` 通过 BPMN 类型返回属性数组。元素初始化、属性面板、XML 导入导出都使用同一份 Schema；表单默认值统一由 `src/features/schema/form.ts` 的 `createDefaultForm()` 和 `fillMissingFormFields()` 构建，避免面板字段和 XML 字段分叉。

`rules` 支持 `required`、`minLength`、`maxLength`、`pattern` 和统一的 `message`，由 `src/panel/property/property.rules.ts` 转换为 Element Plus 表单规则；未提供 `message` 时按字段类型生成中文提示。

## 基础和流程属性

所有节点和边都继承 `BaseSchema`：`id`、`name`。流程级 `ProcessSchema` 另外提供：

| 字段            | XML 形态                      | 控件                    |
| --------------- | ----------------------------- | ----------------------- |
| `id`            | `<process id>`                | 文本，必填              |
| `name`          | `<process name>`              | 文本，必填              |
| `category`      | `definitions.targetNamespace` | 文本                    |
| `documentation` | `<documentation>`             | 多行文本                |
| `isExecutable`  | `isExecutable`                | 布尔开关，默认 `"true"` |

流程属性保存在插件的流程上下文中，不放在某个节点的 `properties.form`。

## 节点属性清单

| 元素              | 主要字段                                                                                                                                                                                                              |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 开始事件          | `flowable:initiator`、`flowable:formKey`、`document`                                                                                                                                                                  |
| 结束事件          | `terminateAll`、`document`                                                                                                                                                                                            |
| 中间捕获/抛出事件 | 中间捕获支持定时/消息/信号事件定义；中间抛出仅支持消息/信号事件定义；`document`                                                                                                                                       |
| 边界事件          | `attachedToRef`（`activity` Picker，必填）、`cancelActivity`（默认 `"true"`）、定时/消息/信号/错误事件定义、`document`                                                                                                |
| 用户任务          | `flowable:assignee`、`flowable:candidateUsers`、`flowable:candidateGroups`、`flowable:formKey`、`flowable:dueDate`、`flowable:priority`、`flowable:category`、`flowable:async`、`flowable:skipExpression`、`document` |
| 服务任务          | `flowable:class`、`flowable:delegateExpression`、`flowable:expression`、`flowable:resultVariable`、`flowable:async`、`flowable:skipExpression`、`document`                                                            |
| 脚本任务          | `scriptFormat`、`script`、`flowable:resultVariable`、`flowable:async`、`document`                                                                                                                                     |
| 接收任务          | `flowable:messageRef`、`flowable:async`、`document`                                                                                                                                                                   |
| 排他网关          | `default`、`document`                                                                                                                                                                                                 |
| 包容网关          | `default`、`document`                                                                                                                                                                                                 |
| 并行网关          | `document`                                                                                                                                                                                                            |
| 嵌入式子流程      | `flowable:async`、`flowable:exclusive`（默认 `"true"`，与 Flowable 默认一致）、`flowable:multiInstanceType`、`document`                                                                                               |
| 调用活动          | `calledElement`、`flowable:calledElementType`、`flowable:async`、`document`                                                                                                                                           |
| 顺序流            | `sourceRef`、`targetRef`（只读展示）、`conditionExpression`、`flowable:skipExpression`、`document`                                                                                                                    |

其中 `flowable:*` 字段输出到 Flowable 命名空间；`document` 在导入导出时映射为 `documentation`。`children` 类型的布尔字段（如 `terminateAll` 和各 `*EventDefinition`）用字符串 `"true"` / `"false"` 表示开关。

## 面板状态和事件

属性面板 `usePropertyPanel()` 维护：

- `mode`：`process`、`node`、`edge`。
- `process`：流程上下文的响应式快照。
- `currentNode` / `currentEdge`：当前选中元素。
- `formKey`：切换对象时强制重建 Element Plus 表单。
- `pickers`：宿主声明的 Picker 类型。

事件处理规则：

| LogicFlow 事件                | 面板动作                              |
| ----------------------------- | ------------------------------------- |
| `node:click`                  | 切换到节点模式，补全 Schema 默认 form |
| `edge:click`                  | 切换到连线模式，补全 Schema 默认 form |
| `blank:click`                 | 切换到流程模式                        |
| `node:add` / `node:dnd-add`   | 选中新节点并初始化属性                |
| `edge:add`                    | 选中新连线并初始化属性                |
| `node:delete` / `edge:delete` | 删除当前对象时重置到流程模式          |
| `process:change`              | 从真实流程上下文刷新流程表单快照      |

首次选中元素时，`ensureAndSyncForm()` 从 Schema 建立默认值，并调用 `lf.setProperties()` 持久化到真实 Model；已初始化且字段未变化的节点/连线再次点击时只读同步，不重复写入，避免触发 `node:properties-change` 和面板重算。编辑节点或边时使用 200ms 防抖再次写回 `properties.form`；流程字段则直接同步到流程上下文。节点/连线切换、新增、删除和面板销毁时会使未决 Picker 请求失效。

## 控件行为

- `string`：可清空单行文本；`readonly: true` 字段渲染为禁用输入框。
- `textarea`：三行多行输入。
- `number`：Element Plus 数字输入。
- `boolean`：Element Plus 开关。节点/边表单写入字符串 `"true"` / `"false"`；流程级字段写回真实 `ProcessModel` 时归一化为 boolean；读取时 `toBoolean()` 将 `true`、`"true"`、`"1"` 视为开启。
- `select`：根据 `options` 渲染下拉选项。
- `expression`：单行文本，提示支持表达式。
- `picker`：
    - `activity`：见下方“activity 内置与覆盖”；内置选项与已选标签由 `graphVersion` 驱动，在节点增删、属性或文本更新后刷新。
    - 其他类型：在 `pickers` 中声明时显示选择器，否则降级为普通输入框。

### activity 内置与覆盖

`BoundaryEventSchema.attachedToRef` 使用 `component: "picker"`、`pickerType: "activity"` 和 `rules.required = true`。

- 未在 `pickers` 中声明 `activity`：属性面板使用内置 `ElSelect`，选项来自当前画布 `lf.graphModel.nodes`，只保留 `isActivityNodeType()` 为真的节点并排除当前边界事件自身；支持清空和搜索。
- 在 `pickers` 中声明 `activity`：走 `property:picker` 事件交给宿主，载荷中的 `options` 附带与服务端一致的候选活动列表。
- 选择结果：`value` 写入 `attachedToRef`，`label` 写入 `attachedToRefLabel`；导入 XML 时插件会根据宿主节点 id 回填 `attachedToRefLabel`。
- 可选值为空时表示尚未选择宿主；导出时 `toBpmnXml()` 会报错，由宿主捕获并提示。

## Picker 事件协议

```typescript
type PickerType = "form" | "user" | "group" | "javaClass" | "process" | "activity";

interface PickerOption {
    value: string;
    label: string;
}

interface PickerRequestPayload {
    pickerType: PickerType;
    field: string;
    currentValue: string;
    multiple: boolean;
    nodeId?: string;
    nodeType?: string;
    /** 插件计算的候选项（activity 等自带候选数据的类型） */
    options?: PickerOption[];
    requestId: number;
    resolve: (value: string, label?: string) => void;
    cancel: () => void;
}
```

面板点击选择时通过 `lf.emit("property:picker", payload)` 委托给宿主。宿主回调 `resolve(value, label)` 后：

- `value` 写入真实 BPMN 字段。
- `label` 写入 `${field}Label`，仅用于展示，不在 Schema 中，不会导出为 BPMN 属性。
- 多选使用逗号分隔的 value 和 label，并支持逐项移除或全部清空。

宿主关闭弹框或切换目标时调用 `cancel()`。插件同时按面板实例、目标 ID/类型和请求序号校验，切换节点、删除目标或销毁面板后的迟到 `resolve` 不会写入新对象。

## 增加属性的要求

1. 在对应 `src/features/schema/` 文件加入字段和默认值。
2. 判断字段是 `inline` 还是 `children`，需要特殊 XML 标签时同步导入导出逻辑。
3. 布尔字段明确默认值以及 `false` 是否需要显式输出（默认 `true` 的属性必须输出 `false`）；事件定义子元素互斥，并在导入后保留原始 XML 供往返。
4. 如果是表达式、脚本或 XML 特殊字符内容，设置 `cdata` 并验证转义（含 `]]>` 拆分）。
5. 如果需要业务选择，新增 `PickerType`（或复用内置类型）、宿主接入和回填标签处理。
6. 在 `tests/` 补充导出、导入往返和边界条件用例。
7. 更新本页属性矩阵、插件 README 和宿主流程文档。
